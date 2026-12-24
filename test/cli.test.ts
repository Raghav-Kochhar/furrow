import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runCli } from "../src/cli/cli.ts"
import { Ui } from "../src/cli/ui.ts"
import { addComment } from "../src/core/actions/comments.ts"
import { maintainCycles } from "../src/core/actions/cycles.ts"
import { archiveIssues, createIssue, relateIssues } from "../src/core/actions/issues.ts"
import { addLink, createTeam, createWorkspace } from "../src/core/actions/organize.ts"
import { createMilestone, createProject } from "../src/core/actions/projects.ts"
import { currentCycle, findIssue, firstStatus, statusOf } from "../src/core/model.ts"
import { TABLE_NAMES, type Issue } from "../src/core/schema.ts"
import { toDate } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"

const LONG = "Keep the compass steady while the boat turns hard to port in 世界 heavy weather"

let ws: Workspace
let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "furrow-cli-"))
  ws = new Workspace(":memory:")
  createWorkspace(ws, { name: "Harbor", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  const teamId = ws.all("teams")[0]!.id
  const make = (title: string, input: Partial<Issue> = {}) => createIssue(ws, { teamId, title, ...input })
  maintainCycles(ws, Date.now())
  const cycleId = currentCycle(ws, teamId, toDate(Date.now()))!.id
  const project = createProject(ws, { name: "Night mode", teamIds: [teamId], leadId: ws.me.id })
  createMilestone(ws, project.id, { name: "First light", targetDate: "2027-03-01" })
  const bug = ws.all("labels").find((label) => label.name === "Bug")!.id
  make(LONG, {
    priority: 1,
    assigneeId: ws.me.id,
    labelIds: [bug],
    cycleId,
    projectId: project.id,
    dueDate: "2026-01-05",
    description: `First paragraph. ${LONG}.\n\n- one\n- two`,
  })
  make("Draw the anchor \x1b[31mred\x1b[0m", { priority: 3, parentId: findIssue(ws, "NAV-1")!.id, cycleId })
  make("Old chart", { statusId: firstStatus(ws, teamId, "completed")!.id, cycleId })
})

afterEach(() => {
  ws.close()
  rmSync(folder, { recursive: true, force: true })
})

async function run(args: string[], options: { color?: boolean; width?: number; input?: string; on?: Workspace } = {}) {
  let out = ""
  let err = ""
  const { color = false, width = 100 } = options
  const code = await runCli(args, {
    ui: new Ui((text) => (out += text), width, color),
    errors: new Ui((text) => (err += text), width, color),
    readInput: async () => options.input ?? "",
    openWorkspace: () => options.on ?? ws,
  })
  return { code, out, err }
}

const keys = async (...args: string[]) =>
  JSON.parse((await run(["issue", "list", "--json", ...args])).out).map((issue: { key: string }) => issue.key)
const issue = (key: string) => findIssue(ws, key)!

describe("issue list", () => {
  test("lists open issues unless a status is given", async () => {
    expect(await keys()).toEqual(["NAV-1", "NAV-2"])
    expect(await keys("--status", "completed")).toEqual(["NAV-3"])
    expect(await keys("--status", "Done")).toEqual(["NAV-3"])
  })

  test("filters by every condition", async () => {
    expect(await keys("--assignee", "me")).toEqual(["NAV-1"])
    expect(await keys("--assignee", "none")).toEqual(["NAV-2"])
    expect(await keys("--priority", "medium")).toEqual(["NAV-2"])
    expect(await keys("--priority", "medium", "--priority", "urgent")).toEqual(["NAV-1", "NAV-2"])
    expect(await keys("--label", "bug", "--project", "night", "--cycle", "current", "--team", "nav")).toEqual(["NAV-1"])
    expect(await keys("--search", "anchor")).toEqual(["NAV-2"])
  })

  test("sorts, and says when the limit hides issues", async () => {
    ws.transact("Touch", () => ws.update("issues", issue("NAV-2").id, { updatedAt: Date.now() + 1000 }))
    const { out, err, code } = await run(["issue", "list", "--sort", "updated", "--limit", "1", "--json"])
    expect(JSON.parse(out).map((entry: { key: string }) => entry.key)).toEqual(["NAV-2"])
    expect(err).toContain("1 of 2")
    expect(code).toBe(0)
  })
})

describe("changing issues", () => {
  test("creates an issue from names and standard input", async () => {
    const args = [
      "issue",
      "create",
      "Fix the bell",
      "--status",
      "in progress",
      "--priority",
      "high",
      "--assignee",
      "me",
    ]
    args.push("--label", "bug", "--label", "feature", "--milestone", "first light", "--cycle", "current")
    args.push("--estimate", "5", "--due", "2027-02-03", "--parent", "nav-1", "--description", "-")
    const { code, out } = await run(args, { input: "It rings\ntwice\n" })
    expect({ code, out }).toEqual({ code: 0, out: "Created NAV-4  Fix the bell\n" })
    const created = JSON.parse((await run(["issue", "view", "NAV-4", "--json"])).out)
    expect(created).toMatchObject({
      status: "In progress",
      priority: "High",
      assignee: "robin",
      labels: ["Bug", "Feature"],
      project: "Night mode",
      milestone: "First light",
      cycle: "Cycle 1",
      estimate: 5,
      due: "2027-02-03",
      parent: "NAV-1",
      description: "It rings\ntwice",
    })
  })

  test("a repeating issue comes back when it is done", async () => {
    await run(["issue", "update", "NAV-1", "--repeat", "every 2 weeks", "--due", "2027-01-05"])
    expect((await run(["issue", "view", "NAV-1"])).out).toMatch(/Repeats +every 2 weeks/)
    expect((await run(["issue", "done", "NAV-1"])).err).toContain("NAV-4 is next, due Jan 19")
    const next = JSON.parse((await run(["issue", "view", "NAV-4", "--json"])).out)
    expect([next.title, next.due, next.repeat]).toEqual([issue("NAV-1").title, "2027-01-19", "every 2 weeks"])
    const { code, err } = await run(["issue", "update", "NAV-4", "--repeat", "sometimes"])
    expect([code, err]).toEqual([1, expect.stringContaining('"sometimes" is not an interval')])
  })

  test("needs a team once there are several", async () => {
    createTeam(ws, { key: "APP", name: "App" })
    const { code, err } = await run(["issue", "create", "Where to"])
    expect(code).toBe(2)
    expect(err).toContain("--team NAV or --team APP")
    expect((await run(["issue", "create", "Here", "--team", "app"])).out).toBe("Created APP-1  Here\n")
  })

  test("updates several issues of different teams as one step", async () => {
    createTeam(ws, { key: "APP", name: "App" })
    await run(["issue", "create", "Here", "--team", "app"])
    const before = [issue("NAV-1"), issue("APP-1")]
    const { code } = await run(["issue", "update", "NAV-1", "APP-1", "--status", "In review", "--label", "none"])
    expect(code).toBe(0)
    for (const key of ["NAV-1", "APP-1"]) {
      expect(statusOf(ws, issue(key))).toMatchObject({ name: "In review", teamId: issue(key).teamId })
      expect(issue(key).labelIds).toEqual([])
    }
    ws.undo()
    expect([issue("NAV-1"), issue("APP-1")]).toEqual(before)
  })

  test("a wrong name changes nothing and lists what would work", async () => {
    const before = issue("NAV-1")
    const { code, out, err } = await run(["issue", "update", "NAV-1", "--title", "New", "--status", "Shipped"])
    expect({ code, out }).toEqual({ code: 1, out: "" })
    expect(err).toStartWith('error: There is no status "Shipped". Choose from: Triage, Backlog, Ready')
    expect(issue("NAV-1")).toBe(before)
  })

  test("done and start move issues, but not ones that are already there", async () => {
    await run(["issue", "update", "NAV-1", "--status", "In review"])
    const { out, err } = await run(["issue", "start", "NAV-1", "NAV-2"])
    expect(out).toBe("Started NAV-2  Draw the anchor red\n")
    expect(err).toBe("NAV-1 is already in review\n")
    expect(statusOf(ws, issue("NAV-1")).name).toBe("In review")
    await run(["issue", "done", "NAV-1", "NAV-2"])
    expect(await keys()).toEqual([])
  })

  test("comments, and refuses an empty comment", async () => {
    await run(["issue", "comment", "NAV-1", "-"], { input: "From a pipe\n" })
    await run(["issue", "comment", "NAV-1", "Looks", "good"])
    const { comments } = JSON.parse((await run(["issue", "view", "NAV-1", "--json"])).out)
    expect(comments.map((comment: { body: string }) => comment.body)).toEqual(["From a pipe", "Looks good"])
    expect((await run(["issue", "comment", "NAV-1", " "])).code).toBe(1)
  })

  test("adds a link, and refuses what is not a web address", async () => {
    expect((await run(["issue", "link", "NAV-1", "https://example.com/a", "--title", "The chart"])).code).toBe(0)
    const { links } = JSON.parse((await run(["issue", "view", "NAV-1", "--json"])).out)
    expect(links).toMatchObject([{ url: "https://example.com/a", title: "The chart" }])
    const { code, err } = await run(["issue", "link", "NAV-1", "example"])
    expect([code, err]).toEqual([1, expect.stringContaining("starts with http")])
  })

  test("prints only the branch name", async () => {
    expect((await run(["issue", "branch", "nav-3"])).out).toBe("robin/nav-3-old-chart\n")
  })
})

describe("wrong usage", () => {
  test.each([
    [["issue", "list", "--stauts", "open"], 'There is no option --stauts. Did you mean "--status"?', "issue list"],
    [["issue", "list", "--team"], "--team needs a value", "issue list"],
    [["issue", "list", "--json=yes"], "--json does not take a value", "issue list"],
    [["issue", "list", "--sort", "size"], "--sort takes one of priority", "issue list"],
    [["issue", "list", "--limit", "0"], "--limit takes a whole number", "issue list"],
    [["issue", "create", "-5 degrees"], "There is no option -5. Put -- in front of a text", "issue create"],
    [
      ["issue", "create", "Cold", "--description", "- ice"],
      "--description needs a value. If it starts",
      "issue create",
    ],
    [["issue", "NAV-1"], 'There is no command "issue NAV-1"', "issue"],
    [["issue", "view", "NAV-1", "NAV-2"], '"NAV-2" is one argument too many', "issue view"],
    [["issue", "update", "NAV-1"], "Say what to change", "issue update"],
    [["issue", "create"], "Give the issue a title", "issue create"],
    [["project", "update", "Night mode", "Fine"], "Add --health with one of", "project update"],
    [["issue"], '"furrow issue" needs one of list, view', "issue"],
  ])("%j", async (args, message, topic) => {
    const { code, out, err } = await run(args)
    expect({ code, out }).toEqual({ code: 2, out: "" })
    expect(err).toStartWith(`error: ${message}`)
    expect(err).toEndWith(`Run "furrow help ${topic}" to see how it works\n`)
  })

  test("suggests the closest command", async () => {
    expect((await run(["isue", "list"])).err).toContain('Did you mean "issue"?')
    expect((await run(["issue", "craete"])).err).toContain('Did you mean "create"?')
    expect((await run(["xylophone"])).err).not.toContain("Did you mean")
  })
})

describe("output", () => {
  const pages = [
    ["issue", "list", "--status", "open"],
    ["issue", "list", "--status", "completed"],
    ["issue", "view", "NAV-1"],
    ["issue", "update", "NAV-1", "--priority", "urgent"],
    ["search", "compass"],
    ["search", "steady hand"],
    ["project", "list"],
    ["project", "view", "Night mode"],
    ["cycle"],
    ["team", "list"],
    ["user", "list"],
    ["label", "list"],
    ["help"],
    ["help", "issue"],
    ["issue", "create", "--help"],
    ["help", "import"],
  ]

  beforeEach(async () => {
    const [first, third] = [issue("NAV-1").id, issue("NAV-3").id]
    relateIssues(ws, first, "blocked_by", third)
    addLink(ws, first, "https://example.com/a", LONG)
    const parent = addComment(ws, { subject: "issue", subjectId: first, body: `A steady hand helps. ${LONG}` })
    addComment(ws, { subject: "issue", subjectId: first, body: "A \x1b[5mreply", parentId: parent.id })
    expect((await run(["project", "update", "night", "--health", "at_risk", LONG])).code).toBe(0)
  })

  test.each(pages.map((page) => [page]))("%j fits 60 cells and has no escape codes without color", async (args) => {
    const { code, out } = await run(args, { width: 60 })
    expect(code).toBe(0)
    expect(out.trim()).not.toBe("")
    expect(out).not.toContain("\x1b")
    expect(out.split("\n").filter((line) => Bun.stringWidth(line) > 60)).toEqual([])
  })

  test("color adds escape codes and nothing else, and stored codes never pass through", async () => {
    for (const args of pages) {
      const plain = await run(args, { width: 60 })
      const colored = await run(args, { width: 60, color: true })
      expect(Bun.stripANSI(colored.out)).toBe(plain.out)
    }
    const { out } = await run(["issue", "view", "NAV-1"], { color: true })
    expect(out).toContain("\x1b[36mNAV-1")
    expect(out).not.toContain("\x1b[5m")
  })

  test("a long title is cut and the columns after it stay", async () => {
    const row = (await run(["issue", "list"], { width: 60 })).out.split("\n").find((line) => line.includes("NAV-1"))
    expect(row).toMatch(/^▢ {2}NAV-1 {2}Keep the compass .*… {2}.*Urgent/)
  })

  test("without a width, as in a pipe, nothing is cut", async () => {
    const row = (await run(["issue", "list"], { width: Infinity })).out
      .split("\n")
      .find((line) => line.includes("NAV-1"))
    expect(row).toContain(LONG)
    expect(row).toContain("Night mode")
    expect((await run(["issue", "view", "NAV-1"], { width: Infinity })).out).toContain(`First paragraph. ${LONG}.\n`)
  })

  test("an issue page shows its parts", async () => {
    const { out } = await run(["issue", "view", "NAV-1"])
    for (const text of ["▢ Ready", "Bug", "Night mode", "- two", "Draw the anchor red", "Blocked by", "A reply"])
      expect(out).toContain(text)
  })

  test("every list prints JSON", async () => {
    const lists = [
      "project list",
      "project view night",
      "cycle",
      "team list",
      "user list",
      "label list",
      "search anchor",
    ]
    for (const words of lists) {
      const { out, err } = await run([...words.split(" "), "--json"])
      expect(Object.keys(JSON.parse(out)).length).toBeGreaterThan(0)
      expect(err).toBe("")
    }
  })

  test("JSON says when an issue is archived", async () => {
    const archivedAt = async () => JSON.parse((await run(["issue", "view", "NAV-2", "--json"])).out).archivedAt
    expect(await archivedAt()).toBeNull()
    archiveIssues(ws, [issue("NAV-2").id])
    expect(Date.parse(await archivedAt())).toBe(issue("NAV-2").archivedAt!)
  })

  test("the current cycle has its open issues and progress", async () => {
    const [cycle] = JSON.parse((await run(["cycle", "--json"])).out)
    expect(cycle.openIssues.map((entry: { key: string }) => entry.key)).toEqual(["NAV-1", "NAV-2"])
    expect(cycle.progress).toEqual({ doneIssuePoints: 1, totalIssuePoints: 3, issues: 3 })
    expect((await run(["cycle"])).out).toContain("1 of 3 points done")
  })

  test("the last day of a cycle counts, as it does in the app", async () => {
    const today = toDate(Date.now())
    const { id } = currentCycle(ws, ws.all("teams")[0]!.id, today)!
    ws.transact("Shortened the cycle", () => ws.update("cycles", id, { endDate: today }))
    expect((await run(["cycle"])).out).toContain("1 day left")
  })

  test("help and version do not open the workspace", async () => {
    const ui = new Ui(() => {}, 80, false)
    const io = { ui, errors: ui, readInput: async () => "" }
    const openWorkspace = () => {
      throw new Error("opened")
    }
    for (const args of [["help"], ["--help"], ["issue", "list", "-h"], ["mcp", "-h"], ["version"]]) {
      expect(await runCli(args, { ...io, openWorkspace })).toBe(0)
    }
  })
})

describe("export and import", () => {
  const rows = (from: Workspace) => Object.fromEntries(TABLE_NAMES.map((table) => [table, from.all(table)]))
  let other: Workspace

  beforeEach(() => {
    other = new Workspace(":memory:")
    createWorkspace(other, { name: "Other", userName: "Kim Dale", teamName: "Deck", teamKey: "DCK" })
  })
  afterEach(() => other.close())

  test("an export, imported elsewhere, gives equal rows", async () => {
    const file = join(folder, "all.json")
    expect((await run(["export", file])).code).toBe(0)
    expect(JSON.parse((await run(["export"])).out).tables).toEqual(JSON.parse(readFileSync(file, "utf8")).tables)
    expect((await run(["import", file, "--yes"], { on: other })).code).toBe(0)
    expect(rows(other)).toEqual(rows(ws))
    expect(other.me.name).toBe("Robin Vale")
  })

  test("without --yes it explains and changes nothing", async () => {
    const file = join(folder, "all.json")
    await run(["export", file])
    const before = rows(other)
    const { code, out, err } = await run(["import", file], { on: other })
    expect({ code, out }).toEqual({ code: 1, out: "" })
    expect(err).toContain('"Other" with 0 issues')
    expect(err).toContain("3 issues")
    expect(rows(other)).toEqual(before)
  })

  test("reads the export of a version that did not know a column yet", async () => {
    const file = join(folder, "earlier.json")
    const content = JSON.parse((await run(["export"])).out)
    for (const issue of content.tables.issues) delete issue.repeat
    writeFileSync(file, JSON.stringify(content))
    expect((await run(["import", file, "--yes"], { on: other })).code).toBe(0)
    expect(other.all("issues").map((issue) => issue.repeat)).toEqual([null, null, null])
  })

  test("refuses damaged files", async () => {
    const before = rows(other)
    const file = join(folder, "bad.json")
    const good = (await run(["export"])).out
    const broken = JSON.parse(good)
    broken.tables.issues[1].labelIds = null
    const lost = JSON.parse(good)
    lost.tables.issues[0].statusId = "sts_gone"
    const cases = [
      ["not json", "is not a JSON file"],
      ["null", "is not a Furrow export"],
      [JSON.stringify(broken), "row 2 of issues has no valid labelIds"],
      [JSON.stringify(lost), "has no team or no status"],
    ] as const
    for (const [content, message] of cases) {
      writeFileSync(file, content)
      const { code, err } = await run(["import", file, "--yes"], { on: other })
      expect(code).toBe(1)
      expect(err).toContain(message)
    }
    expect((await run(["import", join(folder, "none.json"), "--yes"], { on: other })).err).toContain("There is no file")
    expect(rows(other)).toEqual(before)
  })
})
