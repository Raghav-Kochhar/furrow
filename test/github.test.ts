import { ManualClock } from "@opentui/core/testing"
import { afterEach, describe, expect, test } from "bun:test"
import { createIssue, deleteIssues } from "../src/core/actions/issues.ts"
import { createTeam, createWorkspace, removeLink, updateTeam } from "../src/core/actions/organize.ts"
import { categoryOf } from "../src/core/model.ts"
import type { Issue } from "../src/core/schema.ts"
import { Workspace } from "../src/core/workspace.ts"
import { browserCommand, runCommand } from "../src/github/command.ts"
import { GitHubError, openInBrowser, syncTeam } from "../src/github/sync.ts"
import { startPullRequestSync } from "../src/tui/pull-requests.ts"
import { UiStore } from "../src/tui/state.ts"

const REPO = "fernhill/harbor"

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

/** A workspace whose team has the issues NAV-1 to NAV-4, all in the backlog. */
function workspace(): { ws: Workspace; teamId: string; issues: Issue[] } {
  const ws = new Workspace(":memory:")
  cleanups.push(() => ws.close())
  createWorkspace(ws, { name: "Test", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  const team = ws.all("teams")[0]!
  updateTeam(ws, team.id, { repo: REPO })
  const backlog = ws.where("statuses", "teamId", team.id).find((status) => status.category === "backlog")!
  const issues = ["Tide tables", "Chart zoom", "Buoy names", "Night colors"].map((title) =>
    createIssue(ws, { teamId: team.id, title, statusId: backlog.id }),
  )
  return { ws, teamId: team.id, issues }
}

const checkRun = (conclusion: string) => ({
  __typename: "CheckRun",
  completedAt: conclusion ? "2026-12-18T05:33:44Z" : "0001-01-01T00:00:00Z",
  conclusion,
  detailsUrl: `https://github.com/${REPO}/actions/runs/4100/job/7200`,
  name: "Format Check",
  startedAt: "2026-12-18T05:33:29Z",
  status: conclusion ? "COMPLETED" : "IN_PROGRESS",
  workflowName: "Format and Lint",
})

const commitStatus = (state: string) => ({
  __typename: "StatusContext",
  context: "ci/soundings",
  startedAt: "2026-12-18T05:33:29Z",
  state,
  targetUrl: "https://ci.example.com/builds/88",
})

const pull = (fields: object = {}) => ({
  body: "",
  headRefName: "tidy-up",
  isDraft: false,
  number: 41,
  reviewDecision: "",
  state: "OPEN",
  statusCheckRollup: [] as object[] | null,
  title: "Tidy up the chart code",
  url: `https://github.com/${REPO}/pull/41`,
  ...fields,
})

const answer =
  (...pulls: object[]) =>
  async () =>
    JSON.stringify(pulls)

const linkedTo = (ws: Workspace, issue: Issue) => ws.where("links", "issueId", issue.id).map((link) => link.number)
const category = (ws: Workspace, issue: Issue) => categoryOf(ws, ws.get("issues", issue.id)!)

describe("finding issues", () => {
  test("a key in the branch links the pull request, with every field, and starts the issue as GitHub", async () => {
    const { ws, teamId, issues } = workspace()
    const me = ws.actorId
    let args: string[] = []
    const result = await syncTeam(ws, teamId, async (given) => {
      args = given
      return JSON.stringify([
        pull({
          headRefName: "robin/nav-1-tide-tables",
          title: "Show tides",
          reviewDecision: "REVIEW_REQUIRED",
          statusCheckRollup: [checkRun("SUCCESS"), checkRun("SKIPPED")],
        }),
      ])
    })
    expect(result).toEqual({ repo: REPO, checked: 1, linked: 1, changed: 0 })
    expect(args.slice(0, 8)).toEqual(["pr", "list", "--state", "all", "--limit", "100", "--repo", REPO])
    expect(ws.where("links", "issueId", issues[0]!.id)[0]).toMatchObject({
      kind: "pr",
      url: `https://github.com/${REPO}/pull/41`,
      title: "Show tides",
      repo: REPO,
      number: 41,
      branch: "robin/nav-1-tide-tables",
      state: "open",
      checks: "passing",
      review: "required",
    })
    expect(category(ws, issues[0]!)).toBe("started")
    expect(ws.actorId).toBe(me)
    const github = ws.all("users").find((user) => user.name === "GitHub")!
    expect(github.kind).toBe("agent")
    const history = ws.where("activities", "subjectId", issues[0]!.id).filter((entry) => entry.actorId === github.id)
    expect(history.map((entry) => entry.field)).toContain("link")
    expect(ws.where("notifications", "issueId", issues[0]!.id).every((item) => item.actorId === github.id)).toBe(true)
  })

  test("a key in the body needs a linking word", async () => {
    const { ws, teamId, issues } = workspace()
    const body = "This looks like NAV-2, but is not the same.\r\n\r\nPart of NAV-1. It also prefixes NAV-4 with a zero."
    await syncTeam(ws, teamId, answer(pull({ body })))
    expect(issues.map((issue) => linkedTo(ws, issue))).toEqual([[41], [], [], []])
  })

  test.each([
    ["Closes NAV-1, NAV-2 and NAV-3"],
    ["fixes: nav-1\nResolves NAV-2\nrefs NAV-3"],
    ["Closed NAV-1, and NAV-2. Refs NAV-3, see NAV-4"],
  ])("links every issue named in %j", async (body) => {
    const { ws, teamId, issues } = workspace()
    const result = await syncTeam(ws, teamId, answer(pull({ body })))
    expect(result.linked).toBe(3)
    expect(issues.map((issue) => linkedTo(ws, issue))).toEqual([[41], [41], [41], []])
  })

  test("one pull request links the issue in its branch and the one in its title", async () => {
    const { ws, teamId, issues } = workspace()
    await syncTeam(ws, teamId, answer(pull({ headRefName: "nav-1", title: "NAV-2: zoom with the wheel" })))
    expect(issues.map((issue) => linkedTo(ws, issue))).toEqual([[41], [41], [], []])
  })

  test("a deleted issue is left alone", async () => {
    const { ws, teamId, issues } = workspace()
    deleteIssues(ws, [issues[0]!.id])
    expect((await syncTeam(ws, teamId, answer(pull({ headRefName: "nav-1" })))).linked).toBe(0)
  })
})

describe("refreshing", () => {
  test("a merge completes the issue even when the pull request no longer names it", async () => {
    const { ws, teamId, issues } = workspace()
    await syncTeam(ws, teamId, answer(pull({ title: "NAV-1 tides", isDraft: true })))
    expect(ws.all("links")[0]!.state).toBe("draft")
    const result = await syncTeam(ws, teamId, answer(pull({ title: "Tides", state: "MERGED" })))
    expect(result).toEqual({ repo: REPO, checked: 1, linked: 0, changed: 1 })
    expect(ws.all("links").map((link) => [link.title, link.state])).toEqual([["Tides", "merged"]])
    expect(category(ws, issues[0]!)).toBe("completed")
  })

  test("with automation off, links change and issues stay where they are", async () => {
    const { ws, teamId, issues } = workspace()
    updateTeam(ws, teamId, { repoAutomation: false })
    await syncTeam(ws, teamId, answer(pull({ headRefName: "nav-1", state: "MERGED" })))
    expect(linkedTo(ws, issues[0]!)).toEqual([41])
    expect(category(ws, issues[0]!)).toBe("backlog")
  })

  test("a second sync with the same answer changes nothing", async () => {
    const { ws, teamId } = workspace()
    const run = answer(pull({ headRefName: "nav-1", body: "Closes NAV-2", statusCheckRollup: [checkRun("")] }))
    await syncTeam(ws, teamId, run)
    const { version } = ws
    expect(await syncTeam(ws, teamId, run)).toEqual({ repo: REPO, checked: 1, linked: 0, changed: 0 })
    expect(ws.version).toBe(version)
  })

  test("a pull request that the user unlinked does not count as linked", async () => {
    const { ws, teamId } = workspace()
    const run = answer(pull({ headRefName: "nav-1" }))
    await syncTeam(ws, teamId, run)
    removeLink(ws, ws.all("links")[0]!.id)
    expect(await syncTeam(ws, teamId, run)).toEqual({ repo: REPO, checked: 1, linked: 0, changed: 0 })
  })

  test("a sync that matches nothing writes nothing", async () => {
    const { ws, teamId } = workspace()
    const { version } = ws
    expect(await syncTeam(ws, teamId, answer(pull()))).toEqual({ repo: REPO, checked: 1, linked: 0, changed: 0 })
    expect(ws.version).toBe(version)
  })
})

test.each([
  [null, null],
  [[], null],
  [[checkRun("SUCCESS"), checkRun("NEUTRAL"), commitStatus("SUCCESS")], "passing"],
  [[checkRun("SUCCESS"), checkRun("")], "pending"],
  [[checkRun("SUCCESS"), commitStatus("PENDING")], "pending"],
  [[checkRun("FAILURE"), checkRun("")], "failing"],
  [[checkRun("SUCCESS"), commitStatus("ERROR")], "failing"],
])("checks %#", async (statusCheckRollup, expected) => {
  const { ws, teamId } = workspace()
  await syncTeam(ws, teamId, answer(pull({ headRefName: "nav-1", statusCheckRollup })))
  expect(ws.all("links")[0]!.checks).toBe(expected as null)
})

test.each([
  [{ state: "CLOSED", isDraft: true, reviewDecision: "CHANGES_REQUESTED" }, "closed", "changes"],
  [{ state: "MERGED", reviewDecision: "APPROVED" }, "merged", "approved"],
  [{ state: "OPEN", isDraft: true }, "draft", null],
])("state and review of %j", async (fields, state, review) => {
  const { ws, teamId } = workspace()
  await syncTeam(ws, teamId, answer(pull({ headRefName: "nav-1", ...fields })))
  expect(ws.all("links")[0]).toMatchObject({ state, review })
})

describe("linked pull requests that are older than the newest 100", () => {
  const newest = Array.from({ length: 100 }, (_, i) => pull({ number: 200 + i }))

  test("are read one by one while they are open", async () => {
    const { ws, teamId, issues } = workspace()
    const old = [41, 42].map((number) => pull({ number, headRefName: `nav-${number - 40}` }))
    await syncTeam(ws, teamId, answer(...old, pull({ number: 43, headRefName: "nav-3", state: "MERGED" })))
    const viewed: string[] = []
    const result = await syncTeam(ws, teamId, async ([, action, number]) => {
      if (action === "list") return JSON.stringify(newest)
      viewed.push(number!)
      return JSON.stringify({ ...old[Number(number) - 41], state: number === "41" ? "MERGED" : "OPEN" })
    })
    expect(viewed).toEqual(["41", "42"])
    expect(result).toEqual({ repo: REPO, checked: 102, linked: 0, changed: 1 })
    expect(category(ws, issues[0]!)).toBe("completed")
  })
})

describe("problems", () => {
  const failures: [string, Error, RegExp][] = [
    ["gh is missing", Object.assign(new Error("not found"), { code: "ENOENT" }), /Install it from https:\/\/cli/],
    ["not signed in", new Error("To get started with GitHub CLI, please run:  gh auth login"), /Run "gh auth login"/],
    ["an expired token", new Error("HTTP 401: Bad credentials (https://api.github.com/graphql)"), /not signed in/],
    [
      "an unknown repository",
      new Error(`GraphQL: Could not resolve to a Repository with the name '${REPO}'. (repository)`),
      /fernhill\/harbor does not exist or you have no access/,
    ],
    [
      "no network",
      new Error("error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com"),
      /Check your internet connection/,
    ],
    [
      "a refused connection",
      new Error('Post "https://api.github.com/graphql": dial tcp 127.0.0.1:9: connectex: No connection could be made'),
      /Check your internet connection/,
    ],
    ["a timeout", new DOMException("too slow", "TimeoutError"), /did not answer within 20 seconds/],
    ["anything else", new Error("HTTP 502: Bad gateway\nmore"), /^GitHub could not be read: HTTP 502: Bad gateway$/],
  ]
  test.each(failures)("%s is explained", async (_, failure, message) => {
    const { ws, teamId } = workspace()
    const { actorId, version } = ws
    const error = await syncTeam(ws, teamId, () => Promise.reject(failure)).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(GitHubError)
    expect((error as Error).message).toMatch(message)
    expect([ws.actorId, ws.version]).toEqual([actorId, version])
  })

  test.each(["", "<html>", '{"number":1}', JSON.stringify([{ ...pull(), state: "LOCKED" }])])(
    "the unexpected output %j is refused",
    async (output) => {
      const { ws, teamId } = workspace()
      const error = await syncTeam(ws, teamId, async () => output).catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(GitHubError)
      expect((error as Error).message).toContain("Update gh")
    },
  )

  test("a write that fails halfway gives the workspace back its user and changes nothing", async () => {
    const { ws, teamId, issues } = workspace()
    const { actorId } = ws
    // Without a completed status, moving the issue of the merged pull request fails.
    ws.transact("Broke the team", () => {
      for (const status of ws.where("statuses", "teamId", teamId))
        if (status.category === "completed") ws.remove("statuses", status.id)
    })
    const pulls = [pull({ number: 40, headRefName: "nav-2" }), pull({ headRefName: "nav-1", state: "MERGED" })]
    await expect(syncTeam(ws, teamId, answer(...pulls))).rejects.toThrow()
    expect(ws.actorId).toBe(actorId)
    expect(ws.all("links")).toEqual([])
    expect(category(ws, issues[1]!)).toBe("backlog")
  })

  test.each([null, "harbor", "--web/x", "a/b/c", "a/b c"])("the repository %j never reaches gh", async (repo) => {
    const { ws, teamId } = workspace()
    ws.transact("Set a repository", () => ws.update("teams", teamId, { repo }))
    let ran = false
    const run = async () => {
      ran = true
      return "[]"
    }
    await expect(syncTeam(ws, teamId, run)).rejects.toThrow("owner/name")
    expect(ran).toBe(false)
  })
})

test("a repository without access does not keep the other teams from syncing", async () => {
  const { ws, teamId, issues } = workspace()
  updateTeam(ws, teamId, { repo: "fernhill/gone" })
  createTeam(ws, { key: "APP", name: "Apps", repo: REPO })
  const clock = new ManualClock()
  const ui = new UiStore(ws, clock, { name: "inbox" })
  const stop = startPullRequestSync(ws, ui, clock, async (args) => {
    if (args.includes("fernhill/gone")) throw new Error("HTTP 404: Not Found")
    return JSON.stringify([pull({ headRefName: "nav-1" })])
  })
  cleanups.push(stop)
  await Bun.sleep(0)
  expect(ui.get().toasts.map((toast) => toast.text)).toEqual([expect.stringContaining("fernhill/gone does not exist")])
  expect(linkedTo(ws, issues[0]!)).toEqual([41])
})

describe("running programs", () => {
  const bun = (code: string, timeoutMs = 10_000) => runCommand([process.execPath, "-e", code], timeoutMs)

  test("returns the output, and fails with the program's own error text", async () => {
    expect(await bun("console.log('fine')")).toBe("fine\n")
    await expect(bun("console.error('no luck'); process.exit(4)")).rejects.toThrow(/^no luck$/)
  })

  test("stops a program that takes too long", async () => {
    const start = performance.now()
    await expect(bun("setTimeout(() => {}, 30000)", 300)).rejects.toMatchObject({ name: "TimeoutError" })
    expect(performance.now() - start).toBeLessThan(5000)
  })

  test("a missing program is reported as such", async () => {
    await expect(runCommand(["furrow-no-such-program"], 1000)).rejects.toMatchObject({ code: "ENOENT" })
  })

  test("only web addresses open in the browser", async () => {
    for (const address of ["file:///etc/passwd", "javascript:alert(1)", "C:\\Windows\\notepad.exe", "--help", ""])
      await expect(openInBrowser(address)).rejects.toThrow("not a web address")
    const address = 'https://example.com/a?b=1&c="x y"'
    const safe = "https://example.com/a?b=1&c=%22x%20y%22"
    expect(browserCommand(address, "win32")).toEqual(["rundll32.exe", "url.dll,FileProtocolHandler", safe])
    expect(browserCommand(address, "darwin")).toEqual(["open", safe])
    expect(browserCommand(address, "linux")).toEqual(["xdg-open", safe])
  })
})
