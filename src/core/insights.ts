// The numbers behind the charts. Pure functions of the workspace and the current time.
//
// History comes from two places: "cycleId" and "projectId" activities say when an issue joined or left, and the
// issue's own start, completion and cancellation times say how far it was. Days end at local midnight.

import {
  CATEGORY_NAMES,
  currentCycle,
  cycleDays,
  cycleIssues,
  cyclePhase,
  estimateName,
  liveIssues,
  priorityRank,
  statusOf,
  teamCycles,
  weight,
} from "./model.ts"
import { groupValues } from "./query.ts"
import {
  STATUS_CATEGORIES,
  type Activity,
  type Cycle,
  type Hue,
  type Issue,
  type Project,
  type StatusCategory,
  type User,
} from "./schema.ts"
import { DAY, addDays, dateMs, daysBetween, toDate, weekStart } from "./util.ts"
import type { Workspace } from "./workspace.ts"

/** "points" adds up estimates, and "issues" counts every issue as one. */
export type Measure = "points" | "issues"

function sizeOf(issue: Issue, measure: Measure): number {
  return measure === "points" ? weight(issue) : 1
}

/** How many of the ascending `ends` a time has reached, which is the index of the period it falls in. */
function periodOf(ends: number[], time: number): number {
  let low = 0
  let high = ends.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (ends[middle]! <= time) low = middle + 1
    else high = middle
  }
  return low
}

const dayEnd = (date: string) => dateMs(addDays(date, 1))

// Burn-up

/** A stretch of time during which an issue was part of a cycle or project. */
interface Span {
  from: number
  /** Infinity while the issue is still part of it. */
  to: number
  startedAt: number
  doneAt: number
  size: number
}

/** The spans of every cycle or project, keyed by its id, as known at `now`. */
function membership(ws: Workspace, field: "cycleId" | "projectId", now: number, measure: Measure): Map<string, Span[]> {
  const moves = new Map<string, Activity[]>()
  for (const activity of ws.where("activities", "field", field)) {
    if (activity.subject !== "issue") continue
    const list = moves.get(activity.subjectId)
    if (list) list.push(activity)
    else moves.set(activity.subjectId, [activity])
  }

  const spans = new Map<string, Span[]>()
  for (const issue of liveIssues(ws)) {
    const changes = (moves.get(issue.id) ?? []).toSorted((a, b) => a.createdAt - b.createdAt)
    const doneAt = issue.completedAt ?? Infinity
    const startedAt = Math.min(issue.startedAt ?? Infinity, doneAt)
    for (let i = 0; i <= changes.length; i++) {
      const previous = changes[i - 1]
      const next = changes[i]
      const id = next ? next.from : issue[field]
      const from = previous?.createdAt ?? issue.createdAt
      const to = Math.min(next?.createdAt ?? Infinity, issue.canceledAt ?? Infinity)
      if (id === null || from >= to || from > now) continue
      const span = { from, to, startedAt, doneAt, size: sizeOf(issue, measure) }
      const list = spans.get(id)
      if (list) list.push(span)
      else spans.set(id, [span])
    }
  }
  return spans
}

/** The work inside `spans` at each of the ascending `ends`. Nothing after `now` counts. */
function levels(spans: Span[], ends: number[], now: number) {
  const running = (enters: (span: Span) => number) => {
    const steps = ends.map(() => 0)
    const step = (time: number, size: number) => {
      const period = periodOf(ends, time)
      if (time <= now && period < ends.length) steps[period]! += size
    }
    for (const span of spans) {
      const from = Math.max(span.from, enters(span))
      if (from >= span.to) continue
      step(from, span.size)
      step(span.to, -span.size)
    }
    let level = 0
    return steps.map((change) => (level += change))
  }
  return {
    scope: running((span) => span.from),
    started: running((span) => span.startedAt),
    done: running((span) => span.doneAt),
  }
}

function isWeekday(date: string): boolean {
  const day = new Date(dateMs(date)).getDay()
  return day !== 0 && day !== 6
}

/** Weekdays from `first` to `last`, both included. */
function weekdays(first: string, last: string): number {
  const days = daysBetween(first, last) + 1
  if (days <= 0) return 0
  const start = new Date(dateMs(first)).getDay()
  let count = Math.floor(days / 7) * 5
  for (let i = 0; i < days % 7; i++) if ((start + i) % 7 !== 0 && (start + i) % 7 !== 6) count++
  return count
}

/**
 * The work done by the end of `last` if the pace of the finished weekdays continues. Today is not a finished day,
 * so the pace does not dip every morning.
 */
function projection(spans: Span[], first: string, last: string, now: number): number | null {
  const today = toDate(now)
  const yesterday = addDays(today, -1)
  const passed = weekdays(first, yesterday < last ? yesterday : last)
  if (passed < 2) return null
  const end = dayEnd(last)
  const before = levels(spans, [Math.min(dateMs(today), end)], now).done[0]!
  const { scope, done } = levels(spans, [end], now)
  return Math.min(scope[0]!, Math.max(done[0]!, (before / passed) * weekdays(first, last)))
}

export interface Burnup {
  scope: (number | null)[]
  /** Started and completed work. */
  started: (number | null)[]
  done: (number | null)[]
  /** An even pace from 0 to the latest scope. */
  target: number[]
  /** The work expected to be done at the end, never more than the scope. */
  projected: number | null
}

export interface CycleBurnup extends Burnup {
  days: string[]
}

export function cycleBurnup(ws: Workspace, cycle: Cycle, now: number, measure: Measure): CycleBurnup {
  const today = toDate(now)
  const days = cycleDays(cycle)
  const spans = membership(ws, "cycleId", now, measure).get(cycle.id) ?? []
  const { scope, started, done } = levels(spans, days.map(dayEnd), now)
  const known = (values: number[]) => values.map((value, i) => (days[i]! <= today ? value : null))

  // The first day is the origin of the line, and every later weekday is one step.
  const steps = weekdays(addDays(cycle.startDate, 1), cycle.endDate)
  let step = 0
  const target = days.map((day, i) => {
    if (i > 0 && isWeekday(day)) step++
    return steps === 0 ? (i === days.length - 1 ? scope.at(-1)! : 0) : (scope.at(-1)! * step) / steps
  })
  return {
    days,
    scope: known(scope),
    started: known(started),
    done: known(done),
    target,
    projected: projection(spans, cycle.startDate, cycle.endDate, now),
  }
}

export interface ProjectBurnup extends Burnup {
  /** The Monday of each week. */
  weeks: string[]
}

const MAX_WEEKS = 40

/**
 * A project week by week, from its creation to its target date or today. A longer project loses its oldest weeks
 * first, but keeps half the chart for the past, and then its furthest future weeks.
 */
export function projectBurnup(ws: Workspace, project: Project, now: number, measure: Measure): ProjectBurnup {
  const today = toDate(now)
  const created = toDate(project.createdAt)
  const thisWeek = weekStart(today)
  const lastDay = project.targetDate !== null && project.targetDate > today ? project.targetDate : today
  const first = weekStart(created)
  const fullWindow = addDays(weekStart(lastDay), -7 * (MAX_WEEKS - 1))
  const halfPast = addDays(thisWeek, -7 * (MAX_WEEKS / 2 - 1))
  const earliest = fullWindow < halfPast ? fullWindow : halfPast
  const start = first > earliest ? first : earliest
  const count = Math.min(MAX_WEEKS, daysBetween(start, weekStart(lastDay)) / 7 + 1)
  const weeks = Array.from({ length: count }, (_, i) => addDays(start, i * 7))

  const spans = membership(ws, "projectId", now, measure).get(project.id) ?? []
  const { scope, started, done } = levels(
    spans,
    weeks.map((week) => dateMs(addDays(week, 7))),
    now,
  )
  const known = (values: number[]) => values.map((value, i) => (weeks[i]! <= thisWeek ? value : null))
  const length = daysBetween(first, weekStart(project.targetDate ?? today))
  const target = weeks.map((week) => scope.at(-1)! * (length <= 0 ? 1 : Math.min(1, daysBetween(first, week) / length)))
  return {
    weeks,
    scope: known(scope),
    started: known(started),
    done: known(done),
    target,
    // Without a target date ahead there is no end to project to.
    projected:
      project.targetDate !== null && project.targetDate >= today
        ? projection(spans, created, project.targetDate, now)
        : null,
  }
}

// Speed

/** The last `count` weeks as Mondays, ending with the current week. */
function lastWeeks(now: number, count: number): string[] {
  const current = weekStart(toDate(now))
  return Array.from({ length: count }, (_, i) => addDays(current, (i - count + 1) * 7))
}

export interface WeekThroughput {
  /** The Monday of the week. */
  week: string
  created: number
  completed: number
}

export function throughput(
  _ws: Workspace,
  issues: readonly Issue[],
  now: number,
  weeks: number,
  measure: Measure,
): WeekThroughput[] {
  const out = lastWeeks(now, weeks).map((week) => ({ week, created: 0, completed: 0 }))
  const ends = out.map(({ week }) => dateMs(addDays(week, 7)))
  const start = out[0] ? dateMs(out[0].week) : 0
  const at = (time: number | null) => (time === null || time < start ? undefined : out[periodOf(ends, time)])
  for (const issue of issues) {
    const size = sizeOf(issue, measure)
    const created = at(issue.createdAt)
    if (created) created.created += size
    const completed = at(issue.completedAt)
    if (completed) completed.completed += size
  }
  return out
}

export interface CycleTime {
  issue: Issue
  /** From start to completion, with fractions. Weekends count. */
  days: number
  finishedAt: number
}

/** How long the issues completed in the last `days` took, oldest first. */
export function cycleTimes(_ws: Workspace, issues: readonly Issue[], now: number, days: number): CycleTime[] {
  const since = now - days * DAY
  return issues
    .flatMap((issue) => {
      const { startedAt, completedAt } = issue
      if (startedAt === null || completedAt === null || completedAt < since || completedAt > now) return []
      return { issue, days: (completedAt - startedAt) / DAY, finishedAt: completedAt }
    })
    .toSorted((a, b) => a.finishedAt - b.finishedAt)
}

/** The values that 50, 85 and 95 percent stay under, interpolated between neighbors. Null for an empty list. */
export function percentiles(values: readonly number[]): { p50: number; p85: number; p95: number } | null {
  if (values.length === 0) return null
  const sorted = values.toSorted((a, b) => a - b)
  const at = (percent: number) => {
    const position = ((sorted.length - 1) * percent) / 100
    const low = sorted[Math.floor(position)]!
    return low + (sorted[Math.ceil(position)]! - low) * (position % 1)
  }
  return { p50: at(50), p85: at(85), p95: at(95) }
}

export interface CycleVelocity {
  cycle: Cycle
  /** The scope at the end of the first day. */
  planned: number
  /** The scope at the end of the last day, or so far. Unfinished issues of a past cycle have moved on since. */
  total: number
  /** The work done by the end of the last day, or so far. */
  done: number
}

/** The last `count` finished cycles of a team and then the current one, in points. */
export function velocity(ws: Workspace, teamId: string, now: number, count: number): CycleVelocity[] {
  const today = toDate(now)
  const cycles = teamCycles(ws, teamId)
  const past = cycles.filter((cycle) => cyclePhase(cycle, today) === "past")
  const current = cycles.filter((cycle) => cyclePhase(cycle, today) === "current")
  const spans = membership(ws, "cycleId", now, "points")
  return [...past.slice(Math.max(0, past.length - count)), ...current].map((cycle) => {
    const { scope, done } = levels(spans.get(cycle.id) ?? [], [dayEnd(cycle.startDate), dayEnd(cycle.endDate)], now)
    return { cycle, planned: scope[0]!, total: scope[1]!, done: done[1]! }
  })
}

// Breakdown

export type Dimension = "status" | "category" | "priority" | "assignee" | "label" | "project" | "team" | "estimate"

interface Facet {
  /** A row id, a lowercase status name, a literal value or "none", the same keys that `queryIssues` groups by. */
  key: string
  name: string
  hue: Hue | null
  category: StatusCategory | null
}

type RankedFacet = Facet & { rank: number }

export interface Segment extends Facet {
  value: number
}

export interface BreakdownRow extends Facet {
  total: number
  /** Every segment of the chart, also those with the value 0, in the same order on every row. */
  segments: Segment[]
}

const NATURAL_ORDER: readonly Dimension[] = ["status", "category", "priority", "estimate"]
const LAST = Number.MAX_VALUE

function facets(ws: Workspace, issue: Issue, by: Dimension, shirtSizes: boolean): RankedFacet[] {
  const facet = (key: string, name: string, rank: number, category: StatusCategory | null = null): RankedFacet => ({
    key,
    name,
    hue: null,
    category,
    rank,
  })
  if (by === "estimate") {
    if (issue.estimate === null) return [facet("none", "No estimate", LAST)]
    const name = shirtSizes ? estimateName("shirt", issue.estimate) : String(issue.estimate)
    return [facet(String(issue.estimate), name, issue.estimate)]
  }
  const status = statusOf(ws, issue)
  const stage = STATUS_CATEGORIES.indexOf(status.category)
  if (by === "category") return [facet(status.category, CATEGORY_NAMES[status.category], stage, status.category)]
  // Lists put started work first. Charts keep the order in which work moves.
  const rank = by === "status" ? stage * 1e6 + status.position : by === "priority" ? priorityRank(issue.priority) : 0
  return groupValues(ws, issue, by).map((value) => ({ ...value, rank: value.key === "none" ? LAST : rank }))
}

function inOrder<T extends { facet: RankedFacet; total: number }>(entries: Iterable<T>, by: Dimension): T[] {
  const natural = NATURAL_ORDER.includes(by)
  return [...entries].toSorted(
    (a, b) => (natural ? a.facet.rank - b.facet.rank : b.total - a.total) || a.facet.name.localeCompare(b.facet.name),
  )
}

/** Splits issues into rows, and rows into segments. An issue with several labels counts once under each of them. */
export function breakdown(
  ws: Workspace,
  issues: readonly Issue[],
  by: Dimension,
  segment: Dimension | null,
  measure: Measure,
): BreakdownRow[] {
  // Letters only fit when every team uses them. A mix of teams shows plain numbers.
  const shirtSizes = issues.every((issue) => ws.get("teams", issue.teamId)?.estimates === "shirt")
  const rows = new Map<string, { facet: RankedFacet; total: number; values: Map<string, number> }>()
  const parts = new Map<string, { facet: RankedFacet; total: number }>()
  for (const issue of issues) {
    const size = sizeOf(issue, measure)
    const split = segment ? facets(ws, issue, segment, shirtSizes) : []
    for (const facet of split) {
      const part = parts.get(facet.key)
      if (part) part.total += size
      else parts.set(facet.key, { facet, total: size })
    }
    for (const facet of facets(ws, issue, by, shirtSizes)) {
      let row = rows.get(facet.key)
      if (!row) rows.set(facet.key, (row = { facet, total: 0, values: new Map() }))
      row.total += size
      for (const { key } of split) row.values.set(key, (row.values.get(key) ?? 0) + size)
    }
  }
  const plain = ({ key, name, hue, category }: RankedFacet): Facet => ({ key, name, hue, category })
  const order = segment ? inOrder(parts.values(), segment).map((part) => plain(part.facet)) : []
  return inOrder(rows.values(), by).map(({ facet, total, values }) => ({
    ...plain(facet),
    total,
    segments: order.map((part) => ({ ...part, value: values.get(part.key) ?? 0 })),
  }))
}

// People

export interface Workload {
  user: User
  /** Points of the current cycle by state. */
  started: number
  unstarted: number
  done: number
  /** Open issues of the current cycle past their due date, as a count. */
  overdue: number
}

/** Who has open work in the team's current cycle, the most first. */
export function workload(ws: Workspace, now: number, teamId: string): Workload[] {
  const today = toDate(now)
  const cycle = currentCycle(ws, teamId, today)
  if (!cycle) return []
  const loads = new Map<string, Workload & { open: number }>()
  for (const issue of cycleIssues(ws, cycle.id)) {
    const user = ws.get("users", issue.assigneeId)
    if (!user?.active) continue
    let load = loads.get(user.id)
    if (!load) loads.set(user.id, (load = { user, started: 0, unstarted: 0, done: 0, overdue: 0, open: 0 }))
    const { category } = statusOf(ws, issue)
    if (category === "canceled") continue
    if (category === "completed") {
      load.done += weight(issue)
      continue
    }
    load.open++
    load[category === "started" ? "started" : "unstarted"] += weight(issue)
    if (issue.dueDate !== null && issue.dueDate < today) load.overdue++
  }
  return [...loads.values()]
    .filter((load) => load.open > 0)
    .toSorted((a, b) => b.started + b.unstarted - a.started - a.unstarted || a.user.name.localeCompare(b.user.name))
    .map(({ open: _open, ...load }) => load)
}

/** Changes and comments per day, for whole weeks from Monday to Sunday. `userId` null means everyone. */
export function activityByDay(
  ws: Workspace,
  now: number,
  weeks: number,
  userId: string | null,
): { date: string; count: number }[] {
  const out = lastWeeks(now, weeks).flatMap((week) =>
    Array.from({ length: 7 }, (_, i) => ({ date: addDays(week, i), count: 0 })),
  )
  if (!out[0]) return []
  const start = dateMs(out[0].date)
  const ends = out.map(({ date }) => dayEnd(date))
  const add = (time: number) => {
    const day = time < start ? undefined : out[periodOf(ends, time)]
    if (day) day.count++
  }
  for (const activity of ws.all("activities"))
    if (userId === null || activity.actorId === userId) add(activity.createdAt)
  for (const comment of ws.all("comments")) if (userId === null || comment.authorId === userId) add(comment.createdAt)
  return out
}
