import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addComment, deleteComment } from "../src/core/actions/comments.ts"
import { maintainCycles, updateCycle } from "../src/core/actions/cycles.ts"
import {
  archiveIssues,
  createIssue,
  deleteIssues,
  relateIssues,
  removeRelation,
  reorderIssue,
  toggleLabel,
  updateIssues,
} from "../src/core/actions/issues.ts"
import {
  createDocument,
  createLabel,
  createStatus,
  createTeam,
  createUser,
  createWorkspace,
  deleteLabel,
  deleteStatus,
  deleteTemplate,
  ensureAgent,
  inbox,
  linkPullRequest,
  saveTemplate,
  updateLabel,
} from "../src/core/actions/organize.ts"
import { createInitiative, createMilestone, createProject, deleteInitiative } from "../src/core/actions/projects.ts"
import {
  currentCycle,
  everyRow,
  findIssue,
  firstStatus,
  isBlocked,
  issueKey,
  mentionedIssues,
  statusOf,
  subIssues,
  teamCycles,
} from "../src/core/model.ts"
import { DEFAULT_DISPLAY, NO_FILTER, describeRule, filterOptions, queryIssues } from "../src/core/query.ts"
import type { Display, Filter, Issue } from "../src/core/schema.ts"
import { search } from "../src/core/search.ts"
import { DAY, dateMs, formatAge, formatDue, fuzzy, parseDate, slugify, toDate } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

function workspace(path = ":memory:"): Workspace {
  const ws = new Workspace(path)
  createWorkspace(ws, { name: "Test", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  cleanups.push(() => ws.close())
  return ws
}

const team = (ws: Workspace) => ws.all("teams")[0]!
const make = (ws: Workspace, title: string, input: Partial<Issue> = {}) =>
  createIssue(ws, { teamId: team(ws).id, title, ...input })
const to = (ws: Workspace, category: "backlog" | "unstarted" | "started" | "completed" | "canceled") =>
  firstStatus(ws, team(ws).id, category)!.id

describe("transactions", () => {
  test("a failed change leaves memory and disk as they were", () => {
    const ws = workspace()
    const issue = make(ws, "Keep me")
    expect(() =>
      ws.transact("Broken", () => {
        ws.update("issues", issue.id, { title: "Changed" })
        throw new Error("stop")
      }),
    ).toThrow("stop")
    expect(ws.get("issues", issue.id)!.title).toBe("Keep me")
    expect(ws.db.query("SELECT title FROM issues WHERE id = ?").get(issue.id)).toEqual({ title: "Keep me" })
  })

  test("undo and redo restore issues together with their history", () => {
    const ws = workspace()
    const issue = make(ws, "Ship it")
    const events = () => ws.where("activities", "subjectId", issue.id).length
    updateIssues(ws, [issue.id], { statusId: to(ws, "completed") })
    expect(ws.get("issues", issue.id)!.completedAt).not.toBeNull()
    expect(events()).toBe(2)
    expect(ws.undo()!.label).toBe("Moved NAV-1 to Done")
    expect(ws.get("issues", issue.id)).toEqual(issue)
    expect(events()).toBe(1)
    ws.redo()
    expect(statusOf(ws, ws.get("issues", issue.id)!).name).toBe("Done")
    expect(events()).toBe(2)
  })

  test("undo keeps later edits to other fields", () => {
    const ws = workspace()
    const issue = make(ws, "Original")
    updateIssues(ws, [issue.id], { priority: 1 })
    ws.transact("Not undoable", () => ws.update("issues", issue.id, { title: "Renamed since" }), { undoable: false })
    ws.undo()
    expect(ws.get("issues", issue.id)).toMatchObject({ priority: 0, title: "Renamed since" })
  })
})

test("a workspace opens by a bare file name and in a folder that does not exist yet", () => {
  const folder = mkdtempSync(join(tmpdir(), "furrow-test-"))
  const before = process.cwd()
  try {
    process.chdir(folder)
    for (const path of ["bare.db", "new/folder/deep.db"]) {
      new Workspace(path).close()
      expect(existsSync(join(folder, path))).toBe(true)
    }
  } finally {
    process.chdir(before)
    rmSync(folder, { recursive: true, force: true })
  }
})

describe("two processes on one file", () => {
  function pair(): [Workspace, Workspace] {
    const dir = mkdtempSync(join(tmpdir(), "furrow-"))
    const path = join(dir, "test.db")
    const a = workspace(path)
    const b = new Workspace(path)
    cleanups.unshift(() => b.close())
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    return [a, b]
  }

  test("sync brings in the other side's changes, with who made them", () => {
    const [app, agent] = pair()
    agent.actorId = ensureAgent(agent, "Helper").id
    app.sync()
    const seen: string[] = []
    app.subscribe((commit) => seen.push(`${commit.origin}: ${app.get("users", commit.actorId)?.name} ${commit.label}`))
    const issue = make(agent, "From the agent")
    expect(app.get("issues", issue.id)).toBeUndefined()
    expect(app.sync()).toBe(true)
    expect(app.get("issues", issue.id)).toEqual(issue)
    expect(seen).toEqual(["external: Helper Created NAV-1"])
    expect(app.sync()).toBe(false)
  })

  test("both sides can create issues without reusing a number", () => {
    const [a, b] = pair()
    const keys = [make(a, "One"), make(b, "Two"), make(a, "Three")].map((issue) =>
      issueKey(a.get("issues", issue.id) ? a : b, issue),
    )
    expect(keys).toEqual(["NAV-1", "NAV-2", "NAV-3"])
  })

  test("agents notify the user, and the user does not notify themselves", () => {
    const [app, agent] = pair()
    agent.actorId = ensureAgent(agent, "Helper").id
    make(app, "Mine", { assigneeId: app.me.id })
    expect(inbox(app, Date.now())).toHaveLength(0)
    const issue = make(agent, "For you", { assigneeId: agent.me.id })
    addComment(agent, { subject: "issue", subjectId: issue.id, body: "Take a look @robin" })
    app.sync()
    expect(
      inbox(app, Date.now() + 1000)
        .map((item) => item.kind)
        .toSorted(),
    ).toEqual(["assigned", "mentioned"])
  })

  test("undo leaves newer changes of the other side alone, and says so", () => {
    const [app, agent] = pair()
    const { id } = make(app, "Shared")
    const [mine, theirs] = ["Mine", "Theirs"].map((name) => createLabel(app, { name }))
    updateIssues(app, [id], { priority: 1 })
    agent.sync()
    updateIssues(agent, [id], { priority: 2 })
    expect(() => app.undo()).toThrow('Cannot undo "Set NAV-1 to urgent"')
    expect(app.get("issues", id)!.priority).toBe(2)

    toggleLabel(app, [id], mine!.id)
    agent.sync()
    toggleLabel(agent, [id], theirs!.id)
    app.undo()
    expect(app.get("issues", id)!.labelIds).toEqual([theirs!.id])
  })

  test("undo and redo of a new issue never give its number to two issues", () => {
    const [a, b] = pair()
    make(a, "One")
    make(b, "Two")
    a.undo()
    expect(make(a, "Three").number).toBe(3)
    a.undo()
    make(b, "Four")
    expect(() => a.redo()).toThrow("Cannot redo")
    expect(a.all("issues").map((issue) => issue.number)).toEqual([2, 3])
  })

  test("undo does not take away what the other side uses, or bring back what it deleted", () => {
    const [a, b] = pair()
    const { id } = make(a, "Shared")
    const review = createStatus(a, team(a).id, "Check", "started", "sky")
    b.sync()
    updateIssues(b, [id], { statusId: review.id })
    expect(() => a.undo()).toThrow("something else uses it")
    expect(statusOf(a, a.get("issues", id)!).name).toBe("Check")

    updateIssues(a, [id], { statusId: to(a, "completed") })
    b.sync()
    deleteStatus(b, review.id)
    expect(() => a.undo()).toThrow("something else uses it")
    expect(statusOf(a, a.get("issues", id)!).name).toBe("Done")
  })

  test("when the other side replaces the workspace, undo ends and changes belong to the new user", () => {
    const [app, other] = pair()
    make(app, "Before")
    const fresh = new Workspace(":memory:")
    cleanups.push(() => fresh.close())
    createWorkspace(fresh, { name: "New", userName: "Ada Moss", teamName: "Boats", teamKey: "BOA" })
    other.replaceAll("Imported a workspace", everyRow(fresh))
    const seen: (true | undefined)[] = []
    app.subscribe((commit) => seen.push(commit.replaced))
    app.sync()
    expect(seen).toEqual([true])
    expect(app.canUndo).toBe(false)
    expect(app.me.name).toBe("Ada Moss")
    expect(make(app, "After").creatorId).toBe(app.me.id)
  })
})

describe("issues", () => {
  test("a status change records when work started and finished", () => {
    const ws = workspace()
    const { id } = make(ws, "Track me")
    updateIssues(ws, [id], { statusId: to(ws, "started") })
    const { startedAt } = ws.get("issues", id)!
    expect(startedAt).not.toBeNull()
    updateIssues(ws, [id], { statusId: to(ws, "completed") })
    expect(ws.get("issues", id)).toMatchObject({ startedAt, canceledAt: null })
    expect(ws.get("issues", id)!.completedAt).not.toBeNull()
    updateIssues(ws, [id], { statusId: to(ws, "unstarted") })
    expect(ws.get("issues", id)).toMatchObject({ startedAt: null, completedAt: null })
  })

  test("moving to another team gives a new number and the matching status", () => {
    const ws = workspace()
    const apps = createTeam(ws, { key: "APP", name: "Apps" })
    const local = createLabel(ws, { name: "Solver", teamId: team(ws).id })
    const shared = createLabel(ws, { name: "Regression" })
    const { id } = make(ws, "Wrong team", { statusId: to(ws, "started"), labelIds: [local.id, shared.id] })
    updateIssues(ws, [id], { teamId: apps.id })
    const moved = ws.get("issues", id)!
    expect(issueKey(ws, moved)).toBe("APP-1")
    expect(statusOf(ws, moved)).toMatchObject({ teamId: apps.id, name: "In progress" })
    expect(moved.labelIds).toEqual([shared.id])
  })

  test("labels in one group replace each other", () => {
    const ws = workspace()
    const small = createLabel(ws, { name: "Small", group: "Size" })
    const large = createLabel(ws, { name: "Large", group: "Size" })
    const { id } = make(ws, "Sized")
    toggleLabel(ws, [id], small.id)
    toggleLabel(ws, [id], large.id)
    expect(ws.get("issues", id)!.labelIds).toEqual([large.id])
    toggleLabel(ws, [id], large.id)
    expect(ws.get("issues", id)!.labelIds).toEqual([])
  })

  test("an issue cannot become a sub-issue of its own child", () => {
    const ws = workspace()
    const parent = make(ws, "Parent")
    const child = make(ws, "Child", { parentId: parent.id })
    expect(() => updateIssues(ws, [parent.id], { parentId: child.id })).toThrow("sub-issue of itself")
    expect(subIssues(ws, parent.id).map((issue) => issue.id)).toEqual([child.id])
  })

  test("finishing the last blocker unblocks an issue, and a duplicate is canceled", () => {
    const ws = workspace()
    const blocker = make(ws, "Blocker")
    const blocked = make(ws, "Blocked")
    relateIssues(ws, blocked.id, "blocked_by", blocker.id)
    expect(isBlocked(ws, ws.get("issues", blocked.id)!)).toBe(true)
    updateIssues(ws, [blocker.id], { statusId: to(ws, "completed") })
    expect(isBlocked(ws, ws.get("issues", blocked.id)!)).toBe(false)
    const copy = make(ws, "Blocked again")
    relateIssues(ws, copy.id, "duplicates", blocked.id)
    expect(statusOf(ws, ws.get("issues", copy.id)!).name).toBe("Duplicate")
  })

  test("a finished issue does not come back as unblocked, and history says when a relation ends", () => {
    const ws = workspace()
    const [blocker, blocked] = [make(ws, "Blocker"), make(ws, "Blocked", { statusId: to(ws, "completed") })]
    updateIssues(ws, [blocked.id], { assigneeId: ws.me.id })
    const relation = relateIssues(ws, blocker.id, "blocks", blocked.id)
    ws.actorId = ensureAgent(ws, "Helper").id
    updateIssues(ws, [blocker.id], { statusId: to(ws, "completed") })
    expect(inbox(ws, Date.now()).map((item) => item.kind)).toEqual(["status"])
    removeRelation(ws, relation.id)
    expect(ws.where("activities", "subjectId", blocked.id).at(-1)).toMatchObject({
      field: "unrelated",
      from: blocker.id,
    })
  })

  test("an issue that changes teams leaves its old cycle, also when the chosen cycle does not fit", () => {
    const ws = workspace()
    const apps = createTeam(ws, { key: "APP", name: "Apps" })
    maintainCycles(ws, Date.now())
    const cycle = currentCycle(ws, team(ws).id, toDate(Date.now()))!
    const { id } = make(ws, "Wrong team", { cycleId: cycle.id })
    updateIssues(ws, [id], { teamId: apps.id, cycleId: cycle.id })
    expect(ws.get("issues", id)!.cycleId).toBeNull()
  })

  test("an issue can always be moved between two others", () => {
    const ws = workspace()
    const [last, middle, first] = ["Last", "Middle", "First"].map((title) => make(ws, title))
    const order = () =>
      ws
        .all("issues")
        .toSorted((a, b) => a.sortOrder - b.sortOrder)
        .map((issue) => issue.title)
    let [near, moving] = [middle!, last!]
    for (let i = 0; i < 80; i++) {
      reorderIssue(ws, moving.id, first!.id, near.id)
      expect(order()).toEqual(["First", moving.title, near.title])
      ;[near, moving] = [moving, near]
    }
  })

  test("finishing a repeating issue creates the next one, and undo takes both back", () => {
    const ws = workspace()
    ws.now = () => dateMs("2026-12-24")
    const label = createLabel(ws, { name: "Chore" })
    const { id } = make(ws, "Test the backup", {
      dueDate: "2026-12-22",
      repeat: "1m",
      priority: 2,
      assigneeId: ws.me.id,
      labelIds: [label.id],
    })
    const open = () => ws.all("issues").filter((issue) => issue.completedAt === null)
    updateIssues(ws, [id], { statusId: to(ws, "canceled") })
    expect(ws.all("issues")).toHaveLength(1)

    updateIssues(ws, [id], { statusId: to(ws, "completed") })
    const [next] = open()
    expect(open()).toHaveLength(1)
    expect(next).toMatchObject({ title: "Test the backup", dueDate: "2027-01-22", repeat: "1m", priority: 2 })
    expect(next).toMatchObject({ assigneeId: ws.me.id, labelIds: [label.id], statusId: to(ws, "unstarted") })
    expect(ws.get("issues", id)!.repeat).toBeNull()

    // The series went on, so finishing the old one again changes nothing else.
    updateIssues(ws, [id], { statusId: to(ws, "started") })
    updateIssues(ws, [id], { statusId: to(ws, "completed") })
    expect(open()).toEqual([next!])

    for (let i = 0; i < 3; i++) ws.undo()
    expect(ws.all("issues")).toHaveLength(1)
    expect(ws.get("issues", id)!.repeat).toBe("1m")
  })

  test("the next issue of a series starts with its checklist open", () => {
    const ws = workspace()
    const { id } = make(ws, "Test the backup", {
      repeat: "1m",
      description: "- [x] Restore\n- [ ] Compare\n\nUse [x].",
    })
    updateIssues(ws, [id], { statusId: to(ws, "completed") })
    const next = ws.all("issues").find((issue) => issue.id !== id)!
    expect(next.description).toBe("- [ ] Restore\n- [ ] Compare\n\nUse [x].")
  })

  test("a repeating issue that is finished when it is created continues at once", () => {
    const ws = workspace()
    const first = make(ws, "Water the plants", { repeat: "1w", statusId: to(ws, "completed") })
    expect(first.repeat).toBeNull()
    expect(ws.all("issues").map((issue) => issue.repeat)).toEqual([null, "1w"])
    updateIssues(ws, [first.id], { priority: 1 })
    expect(ws.all("issues")).toHaveLength(2)
  })

  test("a milestone brings its project along, and leaving the project clears it", () => {
    const ws = workspace()
    const project = createProject(ws, { name: "Routing", teamIds: [team(ws).id] })
    const milestone = createMilestone(ws, project.id, { name: "Beta" })
    const { id } = make(ws, "Plan")
    updateIssues(ws, [id], { milestoneId: milestone.id })
    expect(ws.get("issues", id)!.projectId).toBe(project.id)
    updateIssues(ws, [id], { projectId: null })
    expect(ws.get("issues", id)!.milestoneId).toBeNull()
  })

  test("a merged pull request completes its issue once", () => {
    const ws = workspace()
    const { id } = make(ws, "Fix drift")
    const pr = {
      url: "https://example.test/1",
      title: "Fix drift",
      repo: "o/r",
      number: 1,
      branch: "x",
      checks: null,
      review: null,
    }
    linkPullRequest(ws, id, { ...pr, state: "open" })
    expect(statusOf(ws, ws.get("issues", id)!).category).toBe("started")
    linkPullRequest(ws, id, { ...pr, state: "merged" })
    expect(statusOf(ws, ws.get("issues", id)!).category).toBe("completed")
    updateIssues(ws, [id], { statusId: to(ws, "started") })
    linkPullRequest(ws, id, { ...pr, state: "merged" })
    expect(statusOf(ws, ws.get("issues", id)!).category).toBe("started")
    expect(ws.where("links", "issueId", id)).toHaveLength(1)
  })
})

describe("names", () => {
  test("are stored as one line, and an empty one is refused", () => {
    const ws = workspace()
    const issue = make(ws, "  Two\nlines\tand  spaces ")
    expect(issue.title).toBe("Two lines and spaces")
    updateIssues(ws, [issue.id], { title: "One\r\ntwo" })
    expect(ws.get("issues", issue.id)!.title).toBe("One two")
    expect(() => updateIssues(ws, [issue.id], { title: " \n " })).toThrow("needs a title")
  })

  test("of labels and statuses are used once where a team would see both", () => {
    const ws = workspace()
    const apps = createTeam(ws, { key: "APP", name: "Apps" })
    const label = createLabel(ws, { name: "Night mode", teamId: team(ws).id })
    expect(() => createLabel(ws, { name: "night mode", teamId: team(ws).id })).toThrow("already a label Night mode")
    expect(() => createLabel(ws, { name: "Night mode" })).toThrow("already")
    createLabel(ws, { name: "Night mode", teamId: apps.id })
    updateLabel(ws, label.id, { name: "NIGHT MODE" })
    expect(() => createStatus(ws, apps.id, "done", "completed", "moss")).toThrow("already a status Done")
  })
})

describe("deleting what is in use", () => {
  test("a comment takes its notifications along, and undo brings both back", () => {
    const ws = workspace()
    const issue = make(ws, "Discussed", { assigneeId: ws.me.id })
    ws.actorId = ensureAgent(ws, "Helper").id
    const comment = addComment(ws, { subject: "issue", subjectId: issue.id, body: "Look @robin" })
    expect(inbox(ws, Date.now())).toHaveLength(1)
    deleteComment(ws, comment.id)
    expect(inbox(ws, Date.now())).toHaveLength(0)
    ws.undo()
    expect(inbox(ws, Date.now())).toHaveLength(1)
  })

  test("the documents of an initiative stay without it", () => {
    const ws = workspace()
    const initiative = createInitiative(ws, { name: "Offshore" })
    const document = createDocument(ws, { title: "Plan", initiativeId: initiative.id })
    deleteInitiative(ws, initiative.id)
    expect(ws.get("documents", document.id)!.initiativeId).toBeNull()
  })

  test("a label that joins a group leaves one label of the group on each issue", () => {
    const ws = workspace()
    const [small, large] = [createLabel(ws, { name: "Small", group: "Size" }), createLabel(ws, { name: "Large" })]
    const { id } = make(ws, "Sized", { labelIds: [small.id, large.id] })
    updateLabel(ws, large.id, { group: "Size" })
    expect(ws.get("issues", id)!.labelIds).toEqual([large.id])
  })

  test("a filter names a label that is gone, and a new template goes last", () => {
    const ws = workspace()
    const label = createLabel(ws, { name: "Old" })
    deleteLabel(ws, label.id)
    const rule = { field: "label", op: "is", values: [label.id] } as const
    expect(describeRule(ws, { ...rule, values: [...rule.values] }, "2026-12-24").value).toBe("a deleted label")
    const fields = { title: "", description: "", priority: 0, labelIds: [], assigneeId: null } as const
    const save = (name: string) =>
      saveTemplate(ws, {
        teamId: team(ws).id,
        name,
        description: "",
        fields: { ...fields, labelIds: [], projectId: null, estimate: null },
      })
    const first = save("First")
    const second = save("Second")
    deleteTemplate(ws, first.id)
    expect(save("Third").position).toBeGreaterThan(second.position)
  })
})

describe("cycles", () => {
  test("an ended cycle closes and its open issues move on", () => {
    const ws = workspace()
    const start = dateMs("2026-03-04") + 12 * 3_600_000
    maintainCycles(ws, start)
    const first = currentCycle(ws, team(ws).id, toDate(start))!
    expect(first).toMatchObject({ number: 1, startDate: "2026-03-02", endDate: "2026-03-15" })
    const open = make(ws, "Open", { cycleId: first.id })
    const done = make(ws, "Done", { cycleId: first.id, statusId: to(ws, "completed") })
    const later = start + 14 * DAY
    maintainCycles(ws, later)
    const second = currentCycle(ws, team(ws).id, toDate(later))!
    expect(second.number).toBe(2)
    expect(ws.get("cycles", first.id)!.completedAt).toBe(later)
    expect(ws.get("issues", open.id)!.cycleId).toBe(second.id)
    expect(ws.get("issues", done.id)!.cycleId).toBe(first.id)
    const { version } = ws
    maintainCycles(ws, later)
    expect(ws.version).toBe(version)
  })

  test("in a break between two cycles, open issues wait in the next one", () => {
    const ws = workspace()
    maintainCycles(ws, dateMs("2026-03-04"))
    const [first, second] = teamCycles(ws, team(ws).id)
    const open = make(ws, "Open", { cycleId: first!.id })
    updateCycle(ws, second!.id, { startDate: "2026-03-23" })
    maintainCycles(ws, dateMs("2026-03-17"))
    expect(ws.get("issues", open.id)!.cycleId).toBe(second!.id)
  })

  test("a team that was away for months gets a cycle for this week", () => {
    const ws = workspace()
    maintainCycles(ws, dateMs("2026-01-07"))
    maintainCycles(ws, dateMs("2026-09-09"))
    expect(currentCycle(ws, team(ws).id, "2026-09-09")).toMatchObject({ startDate: "2026-09-07" })
    expect(teamCycles(ws, team(ws).id).filter((cycle) => cycle.completedAt === null)).toHaveLength(4)
  })
})

describe("queries", () => {
  const run = (ws: Workspace, filter: Filter = NO_FILTER, display: Partial<Display> = {}, now = Date.now()) =>
    queryIssues(ws, { base: () => true, filter, display: { ...DEFAULT_DISPLAY, ...display }, now })
  const titles = (issues: Issue[]) => issues.map((issue) => issue.title)

  test("groups by status in working order and sorts by priority", () => {
    const ws = workspace()
    make(ws, "Low", { priority: 4, statusId: to(ws, "started") })
    make(ws, "Urgent", { priority: 1, statusId: to(ws, "started") })
    make(ws, "None", { statusId: to(ws, "started") })
    make(ws, "Later", { statusId: to(ws, "backlog") })
    const { groups } = run(ws)
    expect(groups.map((group) => group.name)).toEqual(["In progress", "Backlog"])
    expect(titles(groups[0]!.issues)).toEqual(["Urgent", "Low", "None"])
  })

  test("filters combine, negate and understand me, none and relative dates", () => {
    const ws = workspace()
    const now = dateMs("2026-06-10")
    make(ws, "Mine", { assigneeId: ws.me.id, priority: 1, dueDate: "2026-06-12" })
    make(ws, "Nobody's", { priority: 1, dueDate: "2026-07-20" })
    make(ws, "No date")
    const rule = (field: Filter["rules"][number]["field"], op: Filter["rules"][number]["op"], ...values: string[]) => ({
      field,
      op,
      values,
    })
    const list = (match: Filter["match"], ...rules: Filter["rules"]) =>
      titles(run(ws, { match, rules }, { orderBy: "title" }, now).issues)
    expect(list("all", rule("priority", "is", "1"), rule("assignee", "is", "me"))).toEqual(["Mine"])
    expect(list("any", rule("assignee", "is", "me"), rule("due", "is", "none"))).toEqual(["Mine", "No date"])
    expect(list("all", rule("assignee", "not", "none"))).toEqual(["Mine"])
    expect(list("all", rule("due", "before", "+7d"))).toEqual(["Mine"])
    expect(list("all", rule("text", "is", "nobody"))).toEqual(["Nobody's"])
    expect(list("all", rule("status", "is"))).toHaveLength(3)
  })

  test("a reversed order keeps issues without a value at the end", () => {
    const ws = workspace()
    make(ws, "None")
    make(ws, "Soon", { dueDate: "2026-06-12", priority: 1 })
    make(ws, "Later", { dueDate: "2026-07-20", priority: 4 })
    for (const orderBy of ["due", "priority"] as const) {
      expect(titles(run(ws, NO_FILTER, { orderBy }).issues)).toEqual(["Soon", "Later", "None"])
      expect(titles(run(ws, NO_FILTER, { orderBy, descending: true }).issues)).toEqual(["Later", "Soon", "None"])
    }
  })

  test("a filter for this week moves along with the calendar", () => {
    const ws = workspace()
    make(ws, "Sunday", { dueDate: "2026-12-27" })
    make(ws, "Monday", { dueDate: "2026-12-28" })
    const filter: Filter = { match: "all", rules: [{ field: "due", op: "before", values: ["next-week"] }] }
    const titlesOn = (date: string) =>
      titles(queryIssues(ws, { base: () => true, filter, display: DEFAULT_DISPLAY, now: dateMs(date) }).issues)
    expect(titlesOn("2026-12-24")).toEqual(["Sunday"])
    expect(titlesOn("2026-12-28").toSorted()).toEqual(["Monday", "Sunday"])
  })

  test("only what is still there makes an issue a sub-issue or a blocker", () => {
    const ws = workspace()
    const parent = make(ws, "Parent")
    const child = make(ws, "Child", { parentId: parent.id })
    relateIssues(ws, child.id, "blocks", parent.id)
    const relation = (value: string): Filter => ({
      match: "all",
      rules: [{ field: "relation", op: "is", values: [value] }],
    })
    expect(titles(run(ws, NO_FILTER, { subIssues: false }).issues)).toEqual(["Parent"])
    expect(titles(run(ws, relation("blocking")).issues)).toEqual(["Child"])
    deleteIssues(ws, [parent.id])
    expect(titles(run(ws, NO_FILTER, { subIssues: false }).issues)).toEqual(["Child"])
    expect(titles(run(ws, relation("blocking")).issues)).toEqual([])
    expect(titles(run(ws, relation("sub")).issues)).toEqual([])
  })

  test("the estimate filter offers the scale of the team", () => {
    const ws = workspace()
    const shirts = createTeam(ws, { key: "APP", name: "Apps", estimates: "shirt" })
    const powers = createTeam(ws, { key: "OPS", name: "Operations", estimates: "exponential" })
    const names = (teamId: string) => filterOptions(ws, "estimate", teamId).map((option) => option.name)
    expect(names(shirts.id)).toEqual(["No estimate", "XS", "S", "M", "L", "XL"])
    expect(names(powers.id)).toEqual(["No estimate", "1 point", "2 points", "4 points", "8 points", "16 points"])
  })

  test("old finished issues and archived issues stay out of the list", () => {
    const ws = workspace()
    const old = make(ws, "Finished long ago", { statusId: to(ws, "completed") })
    ws.transact("Age it", () => ws.update("issues", old.id, { completedAt: Date.now() - 20 * DAY }))
    make(ws, "Finished today", { statusId: to(ws, "completed") })
    archiveIssues(ws, [make(ws, "Archived").id])
    expect(titles(run(ws).issues)).toEqual(["Finished today"])
    expect(titles(run(ws, NO_FILTER, { completed: "month", orderBy: "title" }).issues)).toEqual([
      "Finished long ago",
      "Finished today",
    ])
  })
})

describe("search", () => {
  test("finds issues by key, by word stem and by comment, and follows edits", () => {
    const ws = workspace()
    const route = make(ws, "Routing stalls near islands", { description: "The solver never returns." })
    const other = make(ws, "Dark theme")
    addComment(ws, { subject: "issue", subjectId: other.id, body: "Looks wrong on the chartplotter" })
    const ids = (text: string) => search(ws, text).map((hit) => hit.id)
    expect(ids("nav-1")).toEqual([route.id])
    expect(ids("stalled")).toEqual([route.id])
    expect(ids("chartplot")).toEqual([other.id])
    expect(search(ws, "island")[0]).toMatchObject({
      source: "title",
      passage: [{ text: "Routing stalls near " }, { text: "islands", hit: true }],
    })
    // A long title is not cut, and a match in it comes before one in the text.
    const title = "One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen whale"
    make(ws, title, { description: "A whale and another whale." })
    expect(
      search(ws, "whale")[0]!
        .passage.map((part) => part.text)
        .join(""),
    ).toBe(title)
    updateIssues(ws, [route.id], { title: "Something else" })
    expect(ids("islands")).toEqual([])
    expect(ids('"')).toEqual([])
  })

  test("a word is found at every letter while it is typed, and with accents typed in any way", () => {
    const ws = workspace()
    const { id } = make(ws, "Résumé of flipping positions")
    const typed = ["flipping", "positions"].flatMap((word) => [...word].map((_, i) => word.slice(0, i + 1)))
    for (const text of [...typed, "resume", "re\u0301sume\u0301"])
      expect([text, search(ws, text).map((hit) => hit.id)]).toEqual([text, [id]])
  })

  test("archived issues do not crowd out the others, and a pasted text does not block the app", () => {
    const ws = workspace()
    const old = Array.from({ length: 5 }, () => make(ws, "Buoy").id)
    const { id } = make(ws, "A longer title that mentions a buoy at the end")
    archiveIssues(ws, old)
    expect(search(ws, "buoy", 5).map((hit) => hit.id)).toEqual([id])
    make(ws, "Long", { description: "word ".repeat(2000) })
    const start = performance.now()
    search(ws, "word ".repeat(5000))
    expect(performance.now() - start).toBeLessThan(1000)
  })
})

describe("text helpers", () => {
  test("dates are read the way people type them", () => {
    const today = "2026-12-24" // a Thursday
    const cases: Record<string, string | null> = {
      today: "2026-12-24",
      tomorrow: "2026-12-25",
      fri: "2026-12-25",
      thursday: "2026-12-31",
      "3d": "2026-12-27",
      "in 2 weeks": "2027-01-07",
      "1 month": "2027-01-24",
      "jan 12": "2027-01-12",
      "12 jan": "2027-01-12",
      "dec 30": "2026-12-30",
      eom: "2026-12-31",
      "2027-02-29": null,
      "feb 29": "2028-02-29",
      "feb 31": null,
      "marble 3": null,
      soon: null,
    }
    for (const [text, expected] of Object.entries(cases))
      expect([text, parseDate(text, today)]).toEqual([text, expected])
  })

  test("ages, due dates, slugs and fuzzy matches read well", () => {
    expect(
      ["2026-12-24", "2026-12-25", "2026-12-28", "2026-12-20", "2027-02-01"].map((date) =>
        formatDue(date, "2026-12-24"),
      ),
    ).toEqual(["Today", "Tomorrow", "Mon", "4d ago", "Feb 1"])
    expect(formatAge(0, 90 * 60_000)).toBe("1h")
    expect(slugify("Crème brûlée: fix the (very) long title that goes on and on", 24)).toBe("creme-brulee-fix-the")
    expect(fuzzy("gsi", "Go to status inbox")).not.toBeNull()
    expect(fuzzy("zz", "Go to inbox")).toBeNull()
    expect(fuzzy("inb", "Go to inbox")!.score).toBeGreaterThan(fuzzy("inb", "Win back users")!.score)
  })

  test("an issue that is moved in the manual order never shares a place with another one", () => {
    const ws = workspace()
    const issues = ["A", "B", "C", "D"].map((title) => make(ws, title))
    const [a, , c, d] = issues.map((issue) => issue.id) as [string, string, string, string]
    // New issues go to the top, so D comes first. The list hides B, which lies between C and A.
    reorderIssue(ws, d, c, a)
    const places = ws.all("issues").toSorted((x, y) => x.sortOrder - y.sortOrder)
    expect(places.map(({ title }) => title)).toEqual(["C", "D", "B", "A"])
    expect(new Set(places.map(({ sortOrder }) => sortOrder)).size).toBe(4)
  })

  test("an issue blocks others only until one of the two is finished", () => {
    const ws = workspace()
    const [first, second] = [make(ws, "First"), make(ws, "Second")]
    relateIssues(ws, first.id, "blocks", second.id)
    const rules = [{ field: "relation" as const, op: "is" as const, values: ["blocking"] }]
    const blocking = () => {
      const display = { ...DEFAULT_DISPLAY, completed: "all" } as const
      const query = { base: () => true, filter: { match: "all" as const, rules }, display, now: ws.now() }
      return queryIssues(ws, query).issues.map((issue) => issue.title)
    }
    expect(blocking()).toEqual(["First"])
    updateIssues(ws, [second.id], { statusId: to(ws, "completed") })
    expect(blocking()).toEqual([])
    updateIssues(ws, [second.id], { statusId: to(ws, "started") })
    updateIssues(ws, [first.id], { statusId: to(ws, "completed") })
    expect(blocking()).toEqual([])
  })

  test("a cycle takes only the issues of its team, and the message counts only those", () => {
    const ws = workspace()
    ws.transact("Turned cycles on", () => ws.update("teams", team(ws).id, { cycles: true }))
    maintainCycles(ws, ws.now())
    const cycle = teamCycles(ws, team(ws).id)[0]!
    const other = createTeam(ws, { name: "Apps", key: "APP" })
    const [mine, theirs] = [make(ws, "Mine"), createIssue(ws, { teamId: other.id, title: "Theirs" })]
    updateIssues(ws, [mine.id, theirs.id], { cycleId: cycle.id })
    expect([mine, theirs].map(({ id }) => ws.get("issues", id)!.cycleId)).toEqual([cycle.id, null])
    expect(ws.undo()!.label).toStartWith("Added NAV-1 to ")
    expect(() => updateIssues(ws, [theirs.id], { cycleId: cycle.id })).toThrow("only for issues of Navigation")
  })

  test("issue keys are found inside branch names and titles", () => {
    const ws = workspace()
    const issue = make(ws, "One")
    for (const text of ["robin/nav-1-fix", "NAV-1: fix", "fixes nav-1"])
      expect(mentionedIssues(ws, text)).toEqual([issue])
    for (const text of ["nav-12", "xnav-1", "NAV1"]) expect(mentionedIssues(ws, text)).toEqual([])
    expect(findIssue(ws, "nav-1")).toEqual(issue)
    expect(createUser(ws, { name: "Ines Okafor" }).handle).toBe("ines")
  })
})
