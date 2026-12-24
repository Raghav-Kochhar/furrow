import { afterEach, describe, expect, test } from "bun:test"
import { maintainCycles } from "../src/core/actions/cycles.ts"
import { favorites, unreadCount } from "../src/core/actions/organize.ts"
import { cyclePhase, healthOf, issueKey, liveIssues, statusOf, teamCycles } from "../src/core/model.ts"
import { velocity } from "../src/core/insights.ts"
import { queryIssues } from "../src/core/query.ts"
import { TABLE_NAMES, type TableName } from "../src/core/schema.ts"
import { DAY, addDays, dateMs, toDate } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"
import { buildSample } from "../src/sample/build.ts"
import type { IssueSeed } from "../src/sample/types.ts"
import { PROJECTS } from "../src/sample/world.ts"

const MOMENTS = {
  "a Monday just after midnight": new Date(2026, 5, 1, 0, 5),
  "a Sunday evening": new Date(2027, 1, 14, 22, 40),
  "the last day of a year": new Date(2026, 11, 31, 23, 50),
  "an ordinary Thursday": new Date(2026, 11, 24, 9, 30),
  "the end of a month": new Date(2027, 3, 30, 14, 0),
}

/** Columns that hold ids, and the table each one points at. */
const REFERENCES: { [T in TableName]?: Record<string, TableName> } = {
  statuses: { teamId: "teams" },
  labels: { teamId: "teams" },
  issues: {
    teamId: "teams",
    statusId: "statuses",
    assigneeId: "users",
    creatorId: "users",
    cycleId: "cycles",
    projectId: "projects",
    milestoneId: "milestones",
    parentId: "issues",
    labelIds: "labels",
    subscriberIds: "users",
  },
  relations: { issueId: "issues", otherId: "issues" },
  comments: { subjectId: "issues", parentId: "comments", authorId: "users" },
  activities: { actorId: "users" },
  projects: { leadId: "users", memberIds: "users", teamIds: "teams" },
  milestones: { projectId: "projects" },
  updates: { authorId: "users" },
  initiatives: { ownerId: "users", projectIds: "projects" },
  cycles: { teamId: "teams" },
  documents: {
    projectId: "projects",
    initiativeId: "initiatives",
    teamId: "teams",
    creatorId: "users",
    updatedById: "users",
  },
  views: { teamId: "teams", ownerId: "users" },
  notifications: { actorId: "users", issueId: "issues", projectId: "projects", commentId: "comments" },
  templates: { teamId: "teams" },
  links: { issueId: "issues" },
  drafts: { teamId: "teams" },
}
const ACTIVITY_REFERENCES: Record<string, TableName> = {
  statusId: "statuses",
  assigneeId: "users",
  leadId: "users",
  cycleId: "cycles",
  label: "labels",
}

const open: Workspace[] = []
afterEach(() => open.splice(0).forEach((ws) => ws.close()))

function load(now: number): Workspace {
  const ws = new Workspace(":memory:")
  open.push(ws)
  ws.replaceAll("Loaded the sample workspace", buildSample(now))
  return ws
}

describe.each(Object.entries(MOMENTS))("the sample on %s", (_, date) => {
  const now = date.getTime()
  const today = toDate(now)

  test("points only at rows that exist", () => {
    const ws = load(now)
    const broken: string[] = []
    const check = (from: string, table: TableName, id: unknown) => {
      if (id !== null && !ws.get(table, id as string)) broken.push(`${from} -> ${table} ${id}`)
    }
    for (const [table, columns] of Object.entries(REFERENCES)) {
      for (const row of ws.all(table as TableName)) {
        for (const [column, target] of Object.entries(columns)) {
          const value = (row as unknown as Record<string, unknown>)[column]
          for (const id of [value].flat()) check(`${table}.${column}`, target, id)
        }
      }
    }
    for (const { subject, subjectId, field, from, to } of ws.all("activities")) {
      check("activities.subjectId", subject === "issue" ? "issues" : "projects", subjectId)
      const target = field === "relation" ? null : ACTIVITY_REFERENCES[field]
      if (target) for (const id of [from, to]) check(`activities.${field}`, target, id)
      if (field === "relation") check("activities.relation", "issues", to)
    }
    for (const row of ws.all("updates")) check("updates", `${row.subject}s`, row.subjectId)
    for (const row of [...ws.all("comments"), ...ws.all("updates")])
      for (const id of Object.values(row.reactions).flat()) check("reactions", "users", id)
    expect(broken).toEqual([])
    expect(favorites(ws)).toHaveLength(5)
  })

  test("keeps every event in order and in the past", () => {
    const ws = load(now)
    const wrong: string[] = []
    for (const table of TABLE_NAMES) {
      for (const row of ws.all(table) as readonly { id: string; createdAt?: number; updatedAt?: number }[]) {
        if ((row.createdAt ?? 0) > now || (row.updatedAt ?? 0) > now) wrong.push(`${table} ${row.id} is in the future`)
      }
    }
    expect(ws.all("issues").filter((issue) => issue.archivedAt || issue.deletedAt)).toHaveLength(6)
    for (const issue of ws.all("issues")) {
      if ((issue.archivedAt ?? issue.deletedAt ?? 0) > now) wrong.push(`${issue.title} was put away in the future`)
      const finishedAt = issue.completedAt ?? issue.canceledAt
      const times = [issue.createdAt, issue.startedAt, finishedAt, issue.updatedAt].filter((time) => time !== null)
      if (times.some((time, i) => i > 0 && time < times[i - 1]!)) wrong.push(`${issue.title}: ${times}`)
      if (issue.createdAt >= (issue.startedAt ?? finishedAt ?? now)) wrong.push(`${issue.title} began too early`)

      const { category } = statusOf(ws, issue)
      if ((category === "completed") !== (issue.completedAt !== null)) wrong.push(`${issue.title}: completedAt`)
      if ((category === "canceled") !== (issue.canceledAt !== null)) wrong.push(`${issue.title}: canceledAt`)
      if (category === "started" && issue.startedAt === null) wrong.push(`${issue.title}: startedAt`)

      const cycle = ws.get("cycles", issue.cycleId)
      if (cycle && issue.completedAt !== null) {
        const day = toDate(issue.completedAt)
        if (day < cycle.startDate || day > cycle.endDate) wrong.push(`${issue.title} was finished outside its cycle`)
      }

      // The history starts with the creation, ends in the present state, and leaves no gaps.
      const history = ws.where("activities", "subjectId", issue.id).toSorted((a, b) => a.createdAt - b.createdAt)
      if (history[0]?.field !== "created" || history[0].createdAt !== issue.createdAt)
        wrong.push(`${issue.title}: start`)
      if (history.at(-1)!.createdAt > issue.updatedAt) wrong.push(`${issue.title}: changed after its last update`)
      for (const field of ["statusId", "cycleId"] as const) {
        const steps = history.filter((entry) => entry.field === field)
        if (steps.some((step, i) => i > 0 && step.from !== steps[i - 1]!.to)) wrong.push(`${issue.title}: ${field} gap`)
        if (steps.length > 0 && steps.at(-1)!.to !== issue[field]) wrong.push(`${issue.title}: ${field} end`)
      }
    }
    expect(wrong).toEqual([])
  })

  test("has one current cycle per team, and nothing to roll over", () => {
    const ws = load(now)
    for (const team of ws.all("teams")) {
      const cycles = teamCycles(ws, team.id)
      const phases = cycles.map((cycle) => cyclePhase(cycle, today))
      expect(phases).toEqual([...Array(8).fill("past"), "current", ...Array(3).fill("upcoming")])
      expect(cycles[8]!.number).toBe(19)
      const age = (dateMs(today) - dateMs(cycles[8]!.startDate)) / DAY
      expect(age).toBeGreaterThan(4.9)
      expect(age).toBeLessThan(11.1)
      cycles.forEach((cycle, i) => {
        expect(new Date(dateMs(cycle.startDate)).getDay()).toBe(1)
        if (i > 0) expect(cycle.startDate).toBe(addDays(cycles[i - 1]!.endDate, 1))
      })
    }
    const before = ws.version
    maintainCycles(ws, now)
    expect(ws.version).toBe(before)
  })

  test("finishes a similar amount of work in every past cycle", () => {
    const ws = load(now)
    for (const team of ws.all("teams")) {
      const done = velocity(ws, team.id, now, 8)
        .slice(0, -1)
        .map((entry) => entry.done)
      const average = done.reduce((sum, points) => sum + points, 0) / done.length
      expect(done).toHaveLength(8)
      expect(Math.min(...done)).toBeGreaterThanOrEqual(average / 2)
      expect(Math.max(...done)).toBeLessThanOrEqual(average * 2)
    }
  })

  test("numbers issues in the order they were created", () => {
    const ws = load(now)
    const keys = liveIssues(ws).map((issue) => issueKey(ws, issue))
    expect(new Set(keys).size).toBe(keys.length)
    for (const team of ws.all("teams")) {
      const issues = ws.where("issues", "teamId", team.id).toSorted((a, b) => a.number - b.number)
      expect(issues[0]!.number).toBe(1)
      expect(team.nextNumber).toBe(issues.at(-1)!.number + 1)
      expect(issues.every((issue, i) => i === 0 || issue.createdAt >= issues[i - 1]!.createdAt)).toBe(true)
    }
  })

  test("fills every view", () => {
    const ws = load(now)
    expect(ws.all("views")).toHaveLength(8)
    for (const { name, teamId, filter, display } of ws.all("views")) {
      const base = (issue: { teamId: string }) => teamId === null || issue.teamId === teamId
      const result = queryIssues(ws, { base, filter, display, now })
      expect(`${name}: ${result.groups.length > 1}`).toBe(`${name}: true`)
      // A status board keeps its empty columns, so there only the working ones have to hold something.
      const board = display.layout === "board" && display.groupBy === "status"
      const working = ["unstarted", "started", "completed"]
      const empty = result.groups.filter(
        (group) => group.issues.length === 0 && (!board || working.includes(group.category!)),
      )
      expect(`${name}: ${empty.map((group) => group.name)}`).toBe(`${name}: `)
    }
  })

  test("gives Robin an inbox that the data explains", () => {
    const ws = load(now)
    const notifications = ws.all("notifications")
    expect(notifications).toHaveLength(16)
    expect(unreadCount(ws, now)).toBe(7)
    expect(new Set(notifications.map((item) => item.kind)).size).toBeGreaterThanOrEqual(6)
    expect(notifications.filter((item) => item.kind === "unblocked")).toHaveLength(1)
    for (const { kind, issueId, projectId, commentId, createdAt, actorId } of notifications) {
      expect(createdAt).toBeGreaterThan(now - 9 * DAY)
      expect(actorId).not.toBe(ws.me.id)
      const issue = ws.get("issues", issueId)
      if (kind === "assigned") expect(issue!.assigneeId).toBe(ws.me.id)
      if (kind === "mentioned") expect(ws.get("comments", commentId)!.body).toContain("@robin")
      if (kind === "pr") expect(ws.where("links", "issueId", issueId!).some((link) => link.kind === "pr")).toBe(true)
      if (kind === "unblocked") {
        expect(issue!.completedAt).toBeNull()
        const blockers = ws.where("relations", "otherId", issueId!).filter((relation) => relation.type === "blocks")
        expect(blockers).not.toBeEmpty()
        for (const relation of blockers) expect(ws.get("issues", relation.issueId)!.completedAt).not.toBeNull()
      }
      if (kind === "project_update") expect(ws.where("updates", "subjectId", projectId!)).not.toBeEmpty()
    }
  })

  test("shows each project with its planned health", () => {
    const ws = load(now)
    const shown = ws.all("projects").map((project) => healthOf(ws, project.id))
    expect(shown).toEqual(PROJECTS.map((project) => project.health))
  })

  test("is the same every time", () => {
    expect(buildSample(now)).toEqual(buildSample(now))
  })
})

describe("broken content", () => {
  const issue = (extra: Partial<IssueSeed>): IssueSeed => ({ title: "A", status: "ready", priority: 0, ...extra })
  const build =
    (...NAV: IssueSeed[]) =>
    () =>
      buildSample(MOMENTS["an ordinary Thursday"].getTime(), { NAV, APP: [], HUB: [], OPS: [] })

  test.each([
    ["a missing ref", [issue({ blocks: ["ghost"] })], 'the ref "ghost"'],
    ["a ref that is defined twice", [issue({ ref: "a" }), issue({ ref: "a" })], 'the ref "a"'],
    ["an unknown person", [issue({ who: "nobody" as "ines" })], 'the person "nobody"'],
    ["an unknown label", [issue({ labels: ["Nope" as "Bug"] })], 'the label "Nope"'],
    ["an unknown project", [issue({ project: "nope" as "hub-two" })], 'the project "nope"'],
    ["an unknown milestone", [issue({ milestone: "Nope" as "Released" })], 'the milestone "Nope"'],
  ])("reports %s", (_, seeds, message) => {
    expect(build(...seeds)).toThrow(message)
  })
})
