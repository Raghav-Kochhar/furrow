import { afterEach, describe, expect, test } from "bun:test"
import { maintainCycles } from "../src/core/actions/cycles.ts"
import { createIssue, updateIssues } from "../src/core/actions/issues.ts"
import {
  createLabel,
  createTeam,
  createWorkspace,
  linkPullRequest,
  removeLink,
  updateStatus,
} from "../src/core/actions/organize.ts"
import { createMilestone, createProject } from "../src/core/actions/projects.ts"
import { InputError, toIssueFilter, toIssuePatch, updateIssuesFromFields } from "../src/core/external.ts"
import { currentCycle, firstStatus, statusOf } from "../src/core/model.ts"
import { DEFAULT_DISPLAY, queryIssues } from "../src/core/query.ts"
import { DAY, dateMs, toDate } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"

const open: Workspace[] = []
afterEach(() => open.splice(0).forEach((ws) => ws.close()))

function setup() {
  const ws = new Workspace(":memory:")
  open.push(ws)
  createWorkspace(ws, { name: "Test", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  const nav = ws.all("teams")[0]!
  const apps = createTeam(ws, { key: "APP", name: "Apps" })
  const make = (title: string, teamId = nav.id) => createIssue(ws, { teamId, title })
  return { ws, nav, apps, make }
}

describe("filters from names", () => {
  test("several statuses mean any of them, across teams, and mix names with types", () => {
    const { ws, nav, apps, make } = setup()
    const move = (title: string, teamId: string, category: "started" | "completed" | "backlog") => {
      const { id } = make(title, teamId)
      updateIssues(ws, [id], { statusId: firstStatus(ws, teamId, category)!.id })
    }
    move("Started", nav.id, "started")
    move("Finished", apps.id, "completed")
    move("Later", apps.id, "backlog")
    const titles = (status: string[]) =>
      queryIssues(ws, {
        base: () => true,
        filter: toIssueFilter(ws, { status }),
        display: { ...DEFAULT_DISPLAY, orderBy: "title", groupBy: "none" },
        now: Date.now(),
      }).issues.map((issue) => issue.title)
    expect(titles(["started", "Done"])).toEqual(["Finished", "Started"])
    expect(titles(["open", "completed"])).toEqual(["Finished", "Later", "Started"])
    expect(titles(["open"])).toEqual(["Later", "Started"])
    expect(titles(["review"])).toEqual([])
    expect(() => titles(["Done", "Bogus"])).toThrow('There is no status "Bogus". Choose from: Triage, Backlog')
  })

  test("a label name covers the labels of that name in every team", () => {
    const { ws, nav, apps } = setup()
    const ids = [nav, apps].map((team) => createLabel(ws, { name: "Drift", teamId: team.id }).id)
    expect(toIssueFilter(ws, { label: ["drift"] }).rules).toEqual([{ field: "label", op: "is", values: ids }])
    expect(toIssueFilter(ws, { label: ["drift"], team: "APP" }).rules[1]!.values).toEqual([ids[1]!])
  })
})

describe("changes from names", () => {
  test("a milestone name stays inside the project of each issue", () => {
    const { ws, nav, make } = setup()
    const [first, second] = ["Harbor", "Night"].map((name) => createProject(ws, { name, teamIds: [nav.id] }))
    const [firstBeta, secondBeta] = [first!, second!].map((project) =>
      createMilestone(ws, project.id, { name: "Beta" }),
    )
    const [a, b, loose] = [make("A"), make("B"), make("Loose")]
    updateIssues(ws, [a.id], { projectId: first!.id })
    updateIssues(ws, [b.id], { projectId: second!.id })
    updateIssuesFromFields(ws, [ws.get("issues", a.id)!, ws.get("issues", b.id)!], { milestone: "beta" })
    expect(ws.get("issues", a.id)).toMatchObject({ projectId: first!.id, milestoneId: firstBeta!.id })
    expect(ws.get("issues", b.id)).toMatchObject({ projectId: second!.id, milestoneId: secondBeta!.id })
    expect(() => updateIssuesFromFields(ws, [loose], { milestone: "beta" })).toThrow("Beta (Harbor), Beta (Night)")
  })

  test("a part of a random id is not a name", () => {
    const { ws, nav } = setup()
    ws.transact("Added labels", () => {
      const label = ws.all("labels")[0]!
      ws.insert("labels", { ...label, id: "lbl_00qzx0000000", name: "Rigging", group: null })
    })
    expect(() => toIssuePatch(ws, nav.id, { labels: ["qzx"] })).toThrow('There is no label "qzx"')
    expect(toIssuePatch(ws, nav.id, { labels: ["lbl_00qzx0000000"] }).labelIds).toEqual(["lbl_00qzx0000000"])
  })

  test("numbers only match exactly, and two labels of one group are refused", () => {
    const { ws, nav } = setup()
    createLabel(ws, { name: "Small", group: "Size" })
    createLabel(ws, { name: "Large", group: "Size" })
    expect(() => toIssuePatch(ws, nav.id, { estimate: 1.3 })).toThrow(InputError)
    expect(toIssuePatch(ws, nav.id, { estimate: 13 })).toEqual({ estimate: 13 })
    expect(toIssuePatch(ws, nav.id, { labels: ["small", "Small"] }).labelIds).toHaveLength(1)
    expect(() => toIssuePatch(ws, nav.id, { labels: ["small", "large"] })).toThrow('only have one "Size" label')
  })

  test("moving to another team keeps the cycle and labels chosen in the same change", () => {
    const { ws, nav, apps, make } = setup()
    const now = Date.now()
    maintainCycles(ws, now)
    const [local, target, shared] = [
      createLabel(ws, { name: "Solver", teamId: nav.id }),
      createLabel(ws, { name: "Offline", teamId: apps.id }),
      ws.all("labels").find((label) => label.name === "Bug")!,
    ]
    const { id } = make("Move me")
    updateIssues(ws, [id], { labelIds: [local.id] })
    updateIssuesFromFields(ws, [ws.get("issues", id)!], { team: "APP", cycle: "current", labels: ["offline", "bug"] })
    expect(ws.get("issues", id)).toMatchObject({
      teamId: apps.id,
      cycleId: currentCycle(ws, apps.id, toDate(now))!.id,
      labelIds: [target.id, shared.id],
    })
  })
})

describe("rules that hold for every caller", () => {
  test("a pull request that the user unlinked stays unlinked, until undo", () => {
    const { ws, make } = setup()
    const { id } = make("Fix drift")
    const pr = {
      url: "https://example.test/7",
      title: "Fix",
      repo: "o/r",
      number: 7,
      branch: "x",
      checks: null,
      review: null,
    }
    linkPullRequest(ws, id, { ...pr, state: "open" })
    removeLink(ws, ws.where("links", "issueId", id)[0]!.id)
    linkPullRequest(ws, id, { ...pr, state: "merged" })
    expect(ws.where("links", "issueId", id)).toHaveLength(0)
    expect(statusOf(ws, ws.get("issues", id)!).category).toBe("started")
    ws.undo()
    linkPullRequest(ws, id, { ...pr, state: "merged" })
    expect(statusOf(ws, ws.get("issues", id)!).category).toBe("completed")
  })

  test("the last status of a type cannot change its type", () => {
    const { ws, nav } = setup()
    const done = firstStatus(ws, nav.id, "completed")!
    expect(() => updateStatus(ws, done.id, { category: "started" })).toThrow("only status of its type")
    updateStatus(ws, done.id, { name: "Shipped" })
    expect(ws.get("statuses", done.id)!.name).toBe("Shipped")
  })

  test("work that rolls over joins the new cycle on its first day, however late the app is opened", () => {
    const { ws, nav, make } = setup()
    const start = dateMs("2026-03-04")
    maintainCycles(ws, start)
    const { id } = make("Unfinished")
    ws.transact("Place it in the past", () =>
      ws.update("issues", id, { createdAt: start, cycleId: currentCycle(ws, nav.id, "2026-03-04")!.id }),
    )
    maintainCycles(ws, start + 16 * DAY)
    const joined = ws.where("activities", "subjectId", id).find((event) => event.field === "cycleId")!
    expect(toDate(joined.createdAt)).toBe("2026-03-16")
  })
})
