import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { maintainCycles } from "../src/core/actions/cycles.ts"
import { createIssue } from "../src/core/actions/issues.ts"
import { createTeam, createWorkspace, inbox } from "../src/core/actions/organize.ts"
import { findIssue, statusOf } from "../src/core/model.ts"
import { DAY, addDays, toDate } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"
import { createMcpServer } from "../src/mcp/server.ts"

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

function workspace(path = ":memory:"): Workspace {
  const ws = new Workspace(path)
  createWorkspace(ws, { name: "Test", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  cleanups.push(() => ws.close())
  return ws
}

type Result = { isError?: boolean; text: string; data: any }

function caller(client: Client) {
  return async (name: string, args: Record<string, unknown> = {}): Promise<Result> => {
    const result = await client.callTool({ name, arguments: args })
    const content = result.content as { type: string; text: string }[]
    return { isError: result.isError === true, text: content[0]!.text, data: result.structuredContent }
  }
}

async function connect(ws: Workspace) {
  const client = new Client({ name: "helper-cli", title: "Helper Bot", version: "1.0.0" })
  const [near, far] = InMemoryTransport.createLinkedPair()
  await createMcpServer(ws).connect(far)
  await client.connect(near)
  cleanups.push(() => client.close())
  // Listing the tools lets the client check every structured result against the output schema of its tool.
  const { tools } = await client.listTools()
  return { client, tools, call: caller(client) }
}

const agentOf = (ws: Workspace) => ws.all("users").find((user) => user.kind === "agent")!

describe("introduction", () => {
  test("offers the tools, fully described, and none that deletes", async () => {
    const { client, tools } = await connect(workspace())
    expect(tools.map((tool) => tool.name).toSorted()).toEqual([
      "add_comment",
      "add_link",
      "create_issue",
      "create_project",
      "get_document",
      "get_issue",
      "get_project",
      "get_workspace",
      "list_documents",
      "list_issues",
      "list_projects",
      "post_project_update",
      "relate_issues",
      "save_document",
      "search",
      "update_issues",
    ])
    for (const tool of tools) {
      expect(tool.outputSchema).toBeDefined()
      expect(tool.annotations?.readOnlyHint).toBe(/^(get|list|search)/.test(tool.name))
      for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {}))
        expect([tool.name, field, (schema as { description?: string }).description]).not.toContain(undefined)
    }
    const instructions = client.getInstructions()!
    expect(instructions).toContain("Deleting is left to the user")
    expect(instructions.split(/\s+/).length).toBeLessThanOrEqual(120)
  })

  test("get_workspace tells the user, the agent and the team vocabulary apart", async () => {
    const ws = workspace()
    maintainCycles(ws, Date.now())
    const { call } = await connect(ws)
    const { data, text } = await call("get_workspace")
    expect(data.me).toEqual({ handle: "robin", name: "Robin Vale" })
    expect(data.you).toEqual({ handle: "helper-bot", name: "Helper Bot" })
    expect(data.members).toHaveLength(2)
    expect(data.teams[0]).toMatchObject({ key: "NAV", currentCycle: { name: "Cycle 1" } })
    expect(data.teams[0].labels).toEqual(["Bug", "Feature", "Improvement"])
    expect(data.teams[0].statuses).toContainEqual({ name: "In review", type: "started" })
    expect(text).toContain("- name: In review, type: started")
    expect(text).toContain("labels: Bug, Feature, Improvement")
  })
})

describe("issues", () => {
  test("creates, updates, comments and reads, all as the agent", async () => {
    const ws = workspace()
    const { call } = await connect(ws)
    const created = await call("create_issue", {
      title: "Compass drifts",
      priority: "high",
      assignee: "me",
      labels: ["bug"],
    })
    expect(created.text).toBe("Created NAV-1 [Ready] High, @robin: Compass drifts")

    const updated = await call("update_issues", { keys: ["nav-1"], status: "in progress", assignee: "none" })
    expect(updated.data.issues[0]).toMatchObject({ status: "In progress", assignee: null, priority: "High" })

    const first = await call("add_comment", { key: "NAV-1", body: "Found it, @robin" })
    await call("add_comment", { key: "NAV-1", body: "Line one\nLine two", replyTo: first.data.id })

    const { data, text } = await call("get_issue", { key: "NAV-1" })
    expect(data).toMatchObject({ creator: "helper-bot", labels: ["Bug"], branch: "robin/nav-1-compass-drifts" })
    expect(data.comments).toMatchObject([
      { author: "helper-bot", body: "Found it, @robin", replyTo: null },
      { author: "helper-bot", replyTo: first.data.id },
    ])
    expect(text).toContain("Found it, @robin")
    expect(text).toContain("Line two")

    const issue = findIssue(ws, "NAV-1")!
    const agent = agentOf(ws)
    expect(issue.creatorId).toBe(agent.id)
    const history = ws.where("activities", "subjectId", issue.id)
    expect(history.map((event) => event.field)).toContain("statusId")
    expect(history.every((event) => event.actorId === agent.id)).toBe(true)
    // The user hears about it, because someone else made the change.
    expect(inbox(ws, Date.now()).map((item) => item.kind)).toContain("assigned")
  })

  test("changes issues of several teams in one undoable step", async () => {
    const ws = workspace()
    createTeam(ws, { key: "OPS", name: "Operations" })
    const { call } = await connect(ws)
    const unclear = await call("create_issue", { title: "Where?" })
    expect(unclear.isError).toBe(true)
    expect(unclear.text).toBe("Say which team: NAV, OPS")
    await call("create_issue", { team: "NAV", title: "One" })
    await call("create_issue", { team: "operations", title: "Two" })
    const { data } = await call("update_issues", { keys: ["OPS-1", "NAV-1"], status: "Done" })
    expect(data.issues.map((issue: any) => [issue.key, issue.status])).toEqual([
      ["OPS-1", "Done"],
      ["NAV-1", "Done"],
    ])
    ws.undo()
    expect(["NAV-1", "OPS-1"].map((key) => statusOf(ws, findIssue(ws, key)!).name)).toEqual(["Ready", "Ready"])
  })

  test("finishing a repeating issue names the next one", async () => {
    const { call } = await connect(workspace())
    await call("create_issue", { title: "Test the backup", repeat: "weekly", due: "2099-01-05" })
    const { data, text } = await call("update_issues", { keys: ["NAV-1"], status: "Done" })
    expect(data.next).toMatchObject([{ key: "NAV-2", due: "2099-01-12", status: "Ready" }])
    expect(text).toContain("Next in the series\nNAV-2")
  })

  test("a wrong name says what would work and changes nothing", async () => {
    const ws = workspace()
    const { call } = await connect(ws)
    await call("create_issue", { title: "One" })
    const before = findIssue(ws, "NAV-1")
    const wrong = await call("update_issues", { keys: ["NAV-1"], title: "Renamed", status: "Shipped" })
    expect(wrong.isError).toBe(true)
    expect(wrong.text).toStartWith('There is no status "Shipped". Choose from: Triage, Backlog, Ready')
    const missing = await call("update_issues", { keys: ["NAV-1", "NAV-9"], status: "Done" })
    expect(missing).toMatchObject({ isError: true, text: 'There is no issue "NAV-9"' })
    const other = await call("add_comment", { key: "NAV-1", body: "Hi", replyTo: "cmt_nope" })
    expect(other.isError).toBe(true)
    expect(findIssue(ws, "NAV-1")).toEqual(before!)
  })

  test("rejects input that does not fit the schema", async () => {
    const ws = workspace()
    const { call } = await connect(ws)
    await call("create_issue", { title: "One" })
    const cases: [string, Record<string, unknown>, string][] = [
      ["create_issue", {}, "title"],
      ["create_issue", { title: "  " }, "title"],
      ["update_issues", { keys: [], status: "Done" }, "keys"],
      ["update_issues", { keys: ["NAV-1"], state: "Done" }, "state"],
      ["update_issues", { keys: ["NAV-1"] }, "at least one field"],
      ["list_issues", { limit: 0 }, "limit"],
      ["relate_issues", { key: "NAV-1", relation: "hates", other: "NAV-1" }, "relation"],
    ]
    for (const [name, args, hint] of cases) {
      const result = await call(name, args)
      expect(result.isError).toBe(true)
      expect(result.text).toContain(hint)
    }
    expect(ws.all("issues")).toHaveLength(1)
  })

  test("a list cut by its limit reports the total", async () => {
    const ws = workspace()
    const { call } = await connect(ws)
    const teamId = ws.all("teams")[0]!.id
    for (let i = 1; i <= 35; i++) createIssue(ws, { teamId, title: `Issue ${i}` })
    const cut = await call("list_issues", { status: ["open"] })
    expect(cut.data.total).toBe(35)
    expect(cut.data.issues).toHaveLength(30)
    expect(cut.text).toStartWith("Showing 30 of 35 issues.")
    const all = await call("list_issues", { limit: 200 })
    expect(all.data.issues).toHaveLength(35)
    expect(all.text).toStartWith("35 issues\n")
  })

  test("filters and orders the list, with old finished issues included", async () => {
    const ws = workspace()
    const { call } = await connect(ws)
    await call("create_issue", { title: "Low one", priority: "low" })
    await call("create_issue", { title: "Urgent one", priority: "urgent" })
    await call("create_issue", { title: "Finished", status: "Done" })
    // Two months later, the app would hide the finished issue.
    ws.now = () => Date.now() + 60 * DAY
    const titles = async (args: object) =>
      (await call("list_issues", { order: "priority", ...args })).data.issues.map((issue: any) => issue.title)
    expect(await titles({})).toEqual(["Urgent one", "Low one", "Finished"])
    expect(await titles({ status: ["open"] })).toEqual(["Urgent one", "Low one"])
    expect(await titles({ status: ["completed"] })).toEqual(["Finished"])
    expect(await titles({ priority: ["low", "none"] })).toEqual(["Low one", "Finished"])
  })

  test("relates issues in the direction given", async () => {
    const { call } = await connect(workspace())
    for (const title of ["One", "Two", "Three"]) await call("create_issue", { title })
    await call("relate_issues", { key: "NAV-1", relation: "blocked_by", other: "NAV-2" })
    const duplicate = await call("relate_issues", { key: "NAV-3", relation: "duplicates", other: "NAV-1" })
    expect(duplicate.data.issue).toMatchObject({ key: "NAV-3", status: "Duplicate" })
    const { data } = await call("get_issue", { key: "NAV-1" })
    expect(data.relations.map((relation: any) => [relation.type, relation.key])).toEqual([
      ["blocked_by", "NAV-2"],
      ["duplicated_by", "NAV-3"],
    ])
  })
})

test("projects, documents and search", async () => {
  const ws = workspace()
  const { call } = await connect(ws)
  const target = addDays(toDate(Date.now()), 14)
  const project = await call("create_project", {
    name: "New charts",
    status: "In progress",
    lead: "me",
    target: "2w",
  })
  expect(project.data).toMatchObject({ status: "In progress", lead: "robin", target, teams: ["NAV"], health: null })
  await call("create_issue", { title: "Draw the coast", project: "new charts", estimate: 3 })
  await call("post_project_update", { project: "New charts", health: "at_risk", body: "Ink is late" })
  const detail = await call("get_project", { project: "New charts" })
  expect(detail.data).toMatchObject({ health: "at_risk", progress: { totalIssuePoints: 3 } })
  expect(detail.data.updates).toMatchObject([{ author: "helper-bot", body: "Ink is late" }])
  expect((await call("list_projects")).text).toContain("New charts: In progress, at_risk, @robin")

  const saved = await call("save_document", { title: "Field notes", body: "Bring a lantern", project: "New charts" })
  await call("save_document", { document: "field notes", body: "Bring two lanterns" })
  expect(ws.all("documents")).toHaveLength(1)
  expect((await call("get_document", { document: saved.data.id })).data).toMatchObject({
    title: "Field notes",
    project: "New charts",
    body: "Bring two lanterns",
    updatedBy: "helper-bot",
  })
  await call("save_document", { document: saved.data.id, project: "none" })
  expect((await call("list_documents", { project: "New charts" })).data.documents).toEqual([])
  expect((await call("list_documents")).data.documents).toHaveLength(1)
  expect((await call("save_document", { body: "No title" })).isError).toBe(true)
  expect((await call("get_document", { document: "Nope" })).text).toStartWith('There is no document "Nope"')

  expect((await call("search", { query: "lanterns" })).data.hits).toMatchObject([
    { kind: "document", ref: saved.data.id, title: "Field notes", passage: "Bring two lanterns" },
  ])
  expect((await call("search", { query: "coast" })).data.hits).toMatchObject([{ kind: "issue", ref: "NAV-1" }])
})

describe("other processes", () => {
  function temporaryFile() {
    const folder = mkdtempSync(join(tmpdir(), "furrow-mcp-"))
    cleanups.push(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
    return join(folder, "test.db")
  }

  test("sees what the user did just before a call", async () => {
    const path = temporaryFile()
    const app = workspace(path)
    const ws = new Workspace(path)
    cleanups.push(() => ws.close())
    const { call } = await connect(ws)
    createIssue(app, { teamId: app.all("teams")[0]!.id, title: "From the app" })
    expect((await call("get_issue", { key: "NAV-1" })).data).toMatchObject({ title: "From the app", creator: "robin" })
  })

  test("serves over standard input and output until the client leaves", async () => {
    const path = temporaryFile()
    const app = workspace(path)
    const root = join(import.meta.dir, "..")
    const script = `
      const { Workspace } = await import(${JSON.stringify(join(root, "src/core/workspace.ts"))})
      const { serveMcp } = await import(${JSON.stringify(join(root, "src/mcp/server.ts"))})
      const ws = new Workspace(${JSON.stringify(path)})
      await serveMcp(ws)
      ws.close()
      console.error("left cleanly")`
    const transport = new StdioClientTransport({ command: process.execPath, args: ["-e", script], stderr: "pipe" })
    let errors = ""
    transport.stderr!.on("data", (chunk) => (errors += chunk))
    const client = new Client({ name: "helper-cli", version: "1.0.0" })
    const noise: Error[] = []
    client.onerror = (error) => noise.push(error)
    await client.connect(transport)
    const created = await caller(client)("create_issue", { title: "From the agent" })
    expect(created.isError).toBe(false)
    expect(findIssue(app, "NAV-1")).toBeUndefined()
    expect(app.sync()).toBe(true)
    const issue = findIssue(app, "NAV-1")!
    expect(issue.title).toBe("From the agent")
    expect(app.get("users", issue.creatorId)).toMatchObject({ name: "helper-cli", kind: "agent" })
    await client.close()
    expect(errors.trim()).toBe("left cleanly")
    // Anything but protocol messages on standard output would show up here.
    expect(noise).toEqual([])
  }, 20_000)
})
