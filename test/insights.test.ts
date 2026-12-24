import { afterEach, describe, expect, test } from "bun:test"
import { createUser, createWorkspace } from "../src/core/actions/organize.ts"
import {
  activityByDay,
  breakdown,
  cycleBurnup,
  cycleTimes,
  percentiles,
  projectBurnup,
  throughput,
  velocity,
  workload,
} from "../src/core/insights.ts"
import { firstStatus } from "../src/core/model.ts"
import type { Cycle, Issue, Project, StatusCategory } from "../src/core/schema.ts"
import { DAY, dateMs } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

/** Local time on a day of 2026: at("03-04", 22). March 2 is a Monday. */
const at = (day: string, hour = 10) => new Date(dateMs(`2026-${day}`)).setHours(hour)

function empty() {
  const ws = new Workspace(":memory:")
  cleanups.push(() => ws.close())
  createWorkspace(ws, { name: "Test", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  const teamId = ws.all("teams")[0]!.id
  let count = 0

  const issue = (id: string, category: StatusCategory, createdAt: number, fields: Partial<Issue> = {}) =>
    ws.transact("Add", () =>
      ws.insert("issues", {
        id,
        teamId,
        number: ++count,
        title: id,
        description: "",
        statusId: firstStatus(ws, teamId, category)!.id,
        priority: 0,
        assigneeId: null,
        creatorId: ws.me.id,
        estimate: null,
        dueDate: null,
        repeat: null,
        cycleId: null,
        projectId: null,
        milestoneId: null,
        parentId: null,
        labelIds: [],
        subscriberIds: [],
        sortOrder: count,
        createdAt,
        updatedAt: createdAt,
        startedAt: null,
        completedAt: null,
        canceledAt: null,
        archivedAt: null,
        deletedAt: null,
        snoozedUntil: null,
        ...fields,
      }),
    )
  const move = (subjectId: string, field: string, from: string | null, to: string | null, createdAt: number) =>
    ws.transact("Move", () =>
      ws.insert("activities", {
        id: `act${++count}`,
        subject: "issue",
        subjectId,
        actorId: ws.me.id,
        field,
        from,
        to,
        createdAt,
      }),
    )
  const cycle = (id: string, number: number, start: string, end: string): Cycle =>
    ws.transact("Add", () =>
      ws.insert("cycles", {
        id,
        teamId,
        number,
        name: null,
        startDate: `2026-${start}`,
        endDate: `2026-${end}`,
        completedAt: null,
      }),
    )
  const project = (id: string, createdAt: number, targetDate: string | null): Project =>
    ws.transact("Add", () =>
      ws.insert("projects", {
        id,
        name: "Harbor",
        summary: "",
        description: "",
        hue: "teal",
        status: "active",
        priority: 0,
        leadId: null,
        memberIds: [],
        teamIds: [teamId],
        startDate: null,
        targetDate,
        sortOrder: 0,
        createdAt,
        updatedAt: createdAt,
        completedAt: null,
        archivedAt: null,
      }),
    )
  return { ws, teamId, issue, move, cycle, project }
}

/** Three cycles and one project, seen on Wednesday March 11 at noon. */
function history() {
  const kit = empty()
  const { ws, issue, move, cycle, project } = kit
  const now = at("03-11", 12)
  const oldest = cycle("oldest", 1, "02-02", "02-15")
  const previous = cycle("previous", 2, "02-16", "03-01")
  const current = cycle("current", 3, "03-02", "03-15")
  const next = cycle("next", 4, "03-16", "03-29")
  const harbor = project("harbor", at("02-11"), "2026-03-20")
  const ana = createUser(ws, { name: "Ana Reyes" })
  const me = ws.me
  const label = (name: string) => ws.all("labels").find((row) => row.name === name)!.id

  issue("completed", "completed", at("02-25"), {
    estimate: 3,
    cycleId: "current",
    projectId: "harbor",
    assigneeId: me.id,
    priority: 1,
    labelIds: [label("Bug"), label("Feature")],
    startedAt: at("03-03"),
    completedAt: at("03-04", 22),
  })
  move("completed", "projectId", null, "harbor", at("03-03"))
  issue("joined", "started", at("02-25"), {
    estimate: 5,
    cycleId: "current",
    projectId: "harbor",
    assigneeId: me.id,
    priority: 2,
    dueDate: "2026-03-11",
    startedAt: at("03-09"),
  })
  move("joined", "cycleId", null, "current", at("03-05"))
  issue("left", "unstarted", at("02-25"), { estimate: 2 })
  move("left", "cycleId", "current", null, at("03-06"))
  issue("canceled", "canceled", at("02-26"), {
    estimate: 8,
    cycleId: "current",
    assigneeId: ana.id,
    canceledAt: at("03-10"),
  })
  // Completed without ever being started.
  issue("quick", "completed", at("03-02"), { cycleId: "current", assigneeId: ana.id, completedAt: at("03-10") })
  issue("rolled", "unstarted", at("02-16"), {
    estimate: 2,
    cycleId: "current",
    assigneeId: me.id,
    dueDate: "2026-03-10",
  })
  move("rolled", "cycleId", "previous", "current", at("03-02", 0))
  issue("earlier", "completed", at("02-10"), {
    estimate: 5,
    cycleId: "previous",
    projectId: "harbor",
    assigneeId: me.id,
    startedAt: at("02-12"),
    completedAt: at("02-20"),
  })
  return { ...kit, now, oldest, previous, current, next, harbor, me, ana }
}

const closeTo = (actual: number[], expected: number[]) => {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 6))
}

const FUTURE = [null, null, null, null]

describe("cycleBurnup", () => {
  test("replays the cycle in points", () => {
    const { ws, current, now } = history()
    const chart = cycleBurnup(ws, current, now, "points")
    expect(chart.days).toHaveLength(14)
    expect([chart.days[0], chart.days[13]]).toEqual(["2026-03-02", "2026-03-15"])
    expect(chart.scope).toEqual([16, 16, 16, 21, 19, 19, 19, 19, 11, 11, ...FUTURE])
    expect(chart.started).toEqual([0, 3, 3, 3, 3, 3, 3, 8, 9, 9, ...FUTURE])
    expect(chart.done).toEqual([0, 0, 3, 3, 3, 3, 3, 3, 4, 4, ...FUTURE])
    // 4 points in 7 finished weekdays, over 10 weekdays.
    expect(chart.projected).toBeCloseTo(40 / 7, 6)
  })

  test("counts issues instead of points", () => {
    const { ws, current, now } = history()
    const chart = cycleBurnup(ws, current, now, "issues")
    expect(chart.scope).toEqual([5, 5, 5, 6, 5, 5, 5, 5, 4, 4, ...FUTURE])
    expect(chart.started).toEqual([0, 1, 1, 1, 1, 1, 1, 2, 3, 3, ...FUTURE])
    expect(chart.done).toEqual([0, 0, 1, 1, 1, 1, 1, 1, 2, 2, ...FUTURE])
  })

  test("the target rises to the latest scope and rests on weekends", () => {
    const { ws, current, now } = history()
    const steps = [0, 1, 2, 3, 4, 4, 4, 5, 6, 7, 8, 9, 9, 9]
    closeTo(
      cycleBurnup(ws, current, now, "points").target,
      steps.map((step) => (step * 11) / 9),
    )
  })

  test("ignores what happens after the given time", () => {
    const { ws, current } = history()
    const chart = cycleBurnup(ws, current, at("03-04", 23), "points")
    expect(chart.scope).toEqual([16, 16, 16, ...Array(11).fill(null)])
    expect(chart.target.at(-1)).toBe(16)
  })

  test("projects only after two finished weekdays, and never past the scope", () => {
    const { ws, current, cycle, issue } = history()
    expect(cycleBurnup(ws, current, at("03-03", 23), "points").projected).toBeNull()
    expect(cycleBurnup(ws, current, at("03-04", 23), "points").projected).toBe(3)
    const small = cycle("small", 9, "03-02", "03-15")
    issue("only", "completed", at("03-02"), { cycleId: "small", completedAt: at("03-02") })
    expect(cycleBurnup(ws, small, at("03-04"), "points").projected).toBe(1)
  })

  test("a finished cycle keeps the work that rolled over until its last day", () => {
    const { ws, previous, now } = history()
    const chart = cycleBurnup(ws, previous, now, "points")
    expect(chart.scope).toEqual(Array(14).fill(7))
    expect(chart.done).toEqual([0, 0, 0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5])
    expect(chart.projected).toBe(5)
  })

  test("an issue that left and came back counts in both stretches", () => {
    const { ws, cycle, issue, move } = empty()
    const current = cycle("current", 1, "03-02", "03-08")
    issue("back", "unstarted", at("03-01"), { cycleId: "current" })
    // Written out of order, as rows of another process can arrive.
    move("back", "cycleId", null, "current", at("03-05"))
    move("back", "cycleId", "current", null, at("03-03"))
    expect(cycleBurnup(ws, current, at("03-08"), "points").scope).toEqual([1, 0, 0, 1, 1, 1, 1])
  })

  test("a cycle that has not started only has a target", () => {
    const { ws, next, issue, now } = history()
    issue("planned", "unstarted", at("03-10"), { cycleId: "next", estimate: 9 })
    const chart = cycleBurnup(ws, next, now, "points")
    const nothing = Array(14).fill(null)
    expect(chart).toMatchObject({ scope: nothing, started: nothing, done: nothing, projected: null })
    closeTo(chart.target, [0, 1, 2, 3, 4, 4, 4, 5, 6, 7, 8, 9, 9, 9])
  })
})

describe("projectBurnup", () => {
  test("replays the project by week up to its target date", () => {
    const { ws, harbor, now } = history()
    const chart = projectBurnup(ws, harbor, now, "points")
    expect(chart.weeks).toEqual(["2026-02-09", "2026-02-16", "2026-02-23", "2026-03-02", "2026-03-09", "2026-03-16"])
    expect(chart.scope).toEqual([5, 5, 10, 13, 13, null])
    expect(chart.started).toEqual([5, 5, 5, 8, 13, null])
    expect(chart.done).toEqual([0, 5, 5, 8, 8, null])
    closeTo(chart.target, [0, 2.6, 5.2, 7.8, 10.4, 13])
    // 8 points in 20 finished weekdays, over 28 weekdays.
    expect(chart.projected).toBeCloseTo(11.2, 6)
    expect(projectBurnup(ws, harbor, now, "issues").scope).toEqual([1, 1, 2, 3, 3, null])
  })

  test("an overdue project runs to today, and its target stays flat", () => {
    const { ws, project, issue } = empty()
    const late = project("late", at("02-11"), "2026-02-25")
    issue("open", "unstarted", at("02-11"), { projectId: "late", estimate: 4 })
    const chart = projectBurnup(ws, late, at("03-11"), "points")
    expect(chart.scope).toEqual([4, 4, 4, 4, 4])
    expect(chart.target).toEqual([0, 2, 4, 4, 4])
    expect(chart.projected).toBeNull()
  })

  test("shows at most 40 weeks, this week among them", () => {
    const { ws, project } = empty()
    const now = at("03-11")
    const old = projectBurnup(ws, project("old", now - 700 * DAY, null), now, "points")
    expect(old.weeks).toHaveLength(40)
    expect(old.weeks.at(-1)).toBe("2026-03-09")
    const long = projectBurnup(ws, project("long", now - 700 * DAY, "2028-01-01"), now, "points")
    expect(long.weeks).toHaveLength(40)
    expect(long.weeks[19]).toBe("2026-03-09")
    expect(long.scope.filter((value) => value !== null)).toHaveLength(20)
  })
})

describe("speed", () => {
  test("throughput lists every week, also empty ones", () => {
    const { ws, now } = history()
    expect(throughput(ws, ws.all("issues"), now, 3, "points")).toEqual([
      { week: "2026-02-23", created: 18, completed: 0 },
      { week: "2026-03-02", created: 1, completed: 3 },
      { week: "2026-03-09", created: 0, completed: 1 },
    ])
    expect(throughput(ws, ws.all("issues"), now, 2, "issues")).toEqual([
      { week: "2026-03-02", created: 1, completed: 1 },
      { week: "2026-03-09", created: 0, completed: 1 },
    ])
  })

  test("cycleTimes needs a start time and a recent finish", () => {
    const { ws, now } = history()
    const times = (days: number) =>
      cycleTimes(ws, ws.all("issues"), now, days).map((entry) => [entry.issue.id, entry.days, entry.finishedAt])
    expect(times(14)).toEqual([["completed", 1.5, at("03-04", 22)]])
    expect(times(30)).toEqual([
      ["earlier", 8, at("02-20")],
      ["completed", 1.5, at("03-04", 22)],
    ])
  })

  test("percentiles interpolate between values", () => {
    const result = percentiles([4, 1, 3, 2])!
    closeTo([result.p50, result.p85, result.p95], [2.5, 3.55, 3.85])
    expect(percentiles([7])).toEqual({ p50: 7, p85: 7, p95: 7 })
  })

  test("velocity compares the first day's scope with the result", () => {
    const { ws, teamId, now } = history()
    const rows = (count: number) =>
      velocity(ws, teamId, now, count).map(({ cycle, planned, total, done }) => [cycle.id, planned, total, done])
    expect(rows(5)).toEqual([
      ["oldest", 0, 0, 0],
      ["previous", 7, 7, 5],
      ["current", 16, 11, 4],
    ])
    expect(rows(1)).toEqual([
      ["previous", 7, 7, 5],
      ["current", 16, 11, 4],
    ])
    expect(rows(0)).toEqual([["current", 16, 11, 4]])
  })
})

describe("breakdown", () => {
  test("sorts people by size and splits every row the same way", () => {
    const { ws, me, ana } = history()
    const rows = breakdown(ws, ws.all("issues"), "assignee", "category", "points")
    expect(rows.map((row) => [row.key, row.name, row.hue, row.total])).toEqual([
      [me.id, "Robin Vale", me.hue, 15],
      [ana.id, "Ana Reyes", ana.hue, 9],
      ["none", "Unassigned", null, 2],
    ])
    for (const row of rows)
      expect(row.segments.map((part) => part.key)).toEqual(["unstarted", "started", "completed", "canceled"])
    expect(rows.map((row) => row.segments.map((part) => part.value))).toEqual([
      [2, 5, 8, 0],
      [0, 0, 1, 8],
      [2, 0, 0, 0],
    ])
  })

  test("keeps the natural order of priorities, statuses, status types and estimates", () => {
    const { ws } = history()
    const rows = (by: "priority" | "status" | "category" | "estimate") =>
      breakdown(ws, ws.all("issues"), by, null, "issues").map((row) => [row.name, row.total])
    expect(rows("priority")).toEqual([
      ["Urgent", 1],
      ["High", 1],
      ["No priority", 5],
    ])
    expect(rows("status")).toEqual([
      ["Ready", 2],
      ["In progress", 1],
      ["Done", 3],
      ["Canceled", 1],
    ])
    expect(rows("category").map(([name]) => name)).toEqual(["Unstarted", "Started", "Completed", "Canceled"])
    expect(rows("estimate")).toEqual([
      ["2", 2],
      ["3", 1],
      ["5", 2],
      ["8", 1],
      ["No estimate", 1],
    ])
  })

  test("counts an issue under each of its labels", () => {
    const { ws } = history()
    const rows = breakdown(ws, ws.all("issues"), "label", "project", "issues")
    expect(rows.map((row) => [row.name, row.total, row.segments.map((part) => part.value)])).toEqual([
      ["No label", 6, [4, 2]],
      ["Bug", 1, [0, 1]],
      ["Feature", 1, [0, 1]],
    ])
    expect(rows[0]!.segments.map((part) => part.name)).toEqual(["No project", "Harbor"])
  })

  test("names shirt sizes with letters", () => {
    const { ws, teamId } = history()
    ws.transact("Edit", () => ws.update("teams", teamId, { estimates: "shirt" }))
    const rows = breakdown(ws, ws.all("issues"), "estimate", "team", "issues")
    expect(rows.map((row) => row.name)).toEqual(["S", "M", "L", "XL", "No estimate"])
    expect(rows[0]!.segments).toMatchObject([{ key: teamId, name: "Navigation", value: 2 }])
  })
})

describe("people", () => {
  test("workload covers active people with open work in the current cycle", () => {
    const { ws, teamId, now, me, ana, issue } = history()
    const robin = { user: me, started: 5, unstarted: 2, done: 3, overdue: 1 }
    expect(workload(ws, now, teamId)).toEqual([robin])
    issue("large", "unstarted", at("03-10"), { cycleId: "current", assigneeId: ana.id, estimate: 8 })
    const gone = createUser(ws, { name: "Gone Away", active: false })
    issue("orphan", "started", at("03-10"), { cycleId: "current", assigneeId: gone.id })
    expect(workload(ws, now, teamId)).toEqual([{ user: ana, started: 0, unstarted: 8, done: 1, overdue: 0 }, robin])
  })

  test("activityByDay counts changes and comments over whole weeks", () => {
    const { ws, now, me, ana } = history()
    ws.transact("Comment", () =>
      ws.insert("comments", {
        id: "note",
        subject: "issue",
        subjectId: "left",
        parentId: null,
        authorId: ana.id,
        body: "Not this week",
        reactions: {},
        createdAt: at("03-06"),
        editedAt: null,
        resolvedAt: null,
      }),
    )
    const counts = (userId: string | null) => activityByDay(ws, now, 2, userId).map((day) => day.count)
    const days = activityByDay(ws, now, 2, null)
    expect([days[0]!.date, days[13]!.date]).toEqual(["2026-03-02", "2026-03-15"])
    expect(counts(null)).toEqual([1, 1, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(counts(ana.id)).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(counts(me.id)).toEqual([1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    // Only the current week, without the changes before it.
    expect(activityByDay(ws, now, 1, null).map((day) => day.count)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})

test("every function accepts a workspace without data", () => {
  const { ws, teamId, cycle, project } = empty()
  const now = at("03-11", 12)
  expect(workload(ws, now, teamId)).toEqual([])
  expect(velocity(ws, teamId, now, 3)).toEqual([])
  expect(throughput(ws, [], now, 2, "points")).toEqual([
    { week: "2026-03-02", created: 0, completed: 0 },
    { week: "2026-03-09", created: 0, completed: 0 },
  ])
  expect(cycleTimes(ws, [], now, 30)).toEqual([])
  expect(percentiles([])).toBeNull()
  expect(breakdown(ws, [], "status", "assignee", "points")).toEqual([])
  expect(activityByDay(ws, now, 1, null).map((day) => day.count)).toEqual([0, 0, 0, 0, 0, 0, 0])
  const chart = cycleBurnup(ws, cycle("bare", 1, "03-10", "03-12"), now, "points")
  expect(chart).toMatchObject({ scope: [0, 0, null], done: [0, 0, null], target: [0, 0, 0], projected: null })
  const bare = projectBurnup(ws, project("bare", now, null), now, "points")
  expect(bare).toEqual({
    weeks: ["2026-03-09"],
    scope: [0],
    started: [0],
    done: [0],
    target: [0],
    projected: null,
  })
})

test("2000 issues and 15000 activities stay fast", () => {
  const { ws, teamId, issue, move, cycle, project } = empty()
  const now = at("03-11", 12)
  const cycles = [cycle("c0", 1, "02-02", "02-15"), cycle("c1", 2, "02-16", "03-01"), cycle("c2", 3, "03-02", "03-15")]
  const harbor = project("harbor", now - 200 * DAY, "2026-06-01")
  ws.transact("Generate", () => {
    for (let i = 0; i < 2000; i++) {
      const done = i % 2 === 0
      issue(`i${i}`, done ? "completed" : "started", now - (20 + (i % 180)) * DAY, {
        cycleId: `c${i % 3}`,
        projectId: "harbor",
        assigneeId: ws.me.id,
        estimate: i % 8,
        startedAt: now - (19 + (i % 10)) * DAY,
        completedAt: done ? now - (i % 19) * DAY : null,
      })
    }
    for (let i = 0; i < 15000; i++) {
      const field = i % 2 === 0 ? "cycleId" : "priority"
      move(`i${i % 2000}`, field, i % 4 === 0 ? "c0" : null, `c${i % 3}`, now - (i % 170) * DAY)
    }
  })
  const issues = ws.all("issues")
  const calls: Record<string, () => unknown> = {
    cycleBurnup: () => cycleBurnup(ws, cycles[2]!, now, "points"),
    projectBurnup: () => projectBurnup(ws, harbor, now, "points"),
    velocity: () => velocity(ws, teamId, now, 6),
    throughput: () => throughput(ws, issues, now, 12, "points"),
    cycleTimes: () => cycleTimes(ws, issues, now, 90),
    breakdown: () => breakdown(ws, issues, "status", "assignee", "points"),
    workload: () => workload(ws, now, teamId),
    activityByDay: () => activityByDay(ws, now, 26, null),
  }
  const slow = Object.entries(calls).flatMap(([name, call]) => {
    // Processor time, because other programs can slow down the clock on the wall.
    const start = process.cpuUsage()
    call()
    const { user, system } = process.cpuUsage(start)
    const took = (user + system) / 1000
    return took < 150 ? [] : [`${name} took ${took} ms`]
  })
  expect(slow).toEqual([])
})
