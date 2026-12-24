// Turns a filter and display options into ordered groups of issues.

import {
  CATEGORY_NAMES,
  PRIORITIES,
  compareStatus,
  cycleName,
  cyclePhase,
  estimateName,
  estimateOptions,
  isBlocked,
  isBlocking,
  isSubIssue,
  isLive,
  issueKey,
  issueLabels,
  priorityRank,
  statusOf,
  weight,
} from "./model.ts"
import type {
  Display,
  Filter,
  FilterField,
  FilterRule,
  GroupBy,
  Hue,
  Issue,
  OrderBy,
  Status,
  StatusCategory,
} from "./schema.ts"
import { DAY, addDays, formatDate, isDate, plural, toDate, weekStart } from "./util.ts"
import { STATUS_CATEGORIES } from "./schema.ts"
import type { Workspace } from "./workspace.ts"

export const NO_FILTER: Filter = { match: "all", rules: [] }

export const DEFAULT_DISPLAY: Display = {
  layout: "list",
  groupBy: "status",
  subGroupBy: "none",
  orderBy: "priority",
  descending: false,
  subIssues: true,
  emptyGroups: false,
  completed: "week",
  props: [
    "id",
    "status",
    "priority",
    "labels",
    "project",
    "cycle",
    "estimate",
    "due",
    "links",
    "subissues",
    "assignee",
  ],
}

// Filtering

/** Resolves "today", "next-week" (its Monday), "7d" (7 days ago), "+7d" (in 7 days) or a plain date. */
export function resolveDate(value: string, today: string): string {
  if (value === "today") return today
  if (value === "next-week") return addDays(weekStart(today), 7)
  const span = /^(\+?)(\d+)d$/.exec(value)
  return span ? addDays(today, (span[1] ? 1 : -1) * Number(span[2])) : value
}

/** The values an issue has for a field, as strings a rule can compare. An empty list means "none". */
function fieldValues(ws: Workspace, issue: Issue, field: FilterField, today: string): string[] {
  const one = (value: string | null) => (value === null ? [] : [value])
  switch (field) {
    case "status":
      return [issue.statusId]
    case "category":
      return [statusOf(ws, issue).category]
    case "priority":
      return [String(issue.priority)]
    case "assignee":
      return one(issue.assigneeId)
    case "creator":
      return [issue.creatorId]
    case "label":
      return issue.labelIds
    case "project":
      return one(issue.projectId)
    case "milestone":
      return one(issue.milestoneId)
    case "cycle": {
      const cycle = ws.get("cycles", issue.cycleId)
      return cycle ? [cycle.id, cyclePhase(cycle, today)] : []
    }
    case "team":
      return [issue.teamId]
    case "estimate":
      return issue.estimate === null ? [] : [String(issue.estimate)]
    case "relation": {
      const values: string[] = []
      if (isBlocked(ws, issue)) values.push("blocked")
      if (isBlocking(ws, issue)) values.push("blocking")
      if (isSubIssue(ws, issue)) values.push("sub")
      if (ws.where("issues", "parentId", issue.id).some(isLive)) values.push("parent")
      if (ws.where("links", "issueId", issue.id).some((link) => link.kind === "pr")) values.push("pr")
      if (issue.repeat) values.push("repeating")
      return values
    }
    case "subscriber":
      return issue.subscriberIds
    case "due":
      return one(issue.dueDate)
    case "created":
      return [toDate(issue.createdAt)]
    case "updated":
      return [toDate(issue.updatedAt)]
    case "completed":
      return issue.completedAt === null ? [] : [toDate(issue.completedAt)]
    case "text":
      return [`${issueKey(ws, issue)} ${issue.title} ${issue.description}`.toLowerCase()]
  }
}

function matchesRule(ws: Workspace, issue: Issue, rule: FilterRule, today: string): boolean {
  // A rule without values is still being built, so it does not filter yet.
  if (rule.values.length === 0) return true
  const actual = fieldValues(ws, issue, rule.field, today)
  if (rule.op === "before" || rule.op === "after") {
    const limit = resolveDate(rule.values[0]!, today)
    return actual.some((value) => (rule.op === "before" ? value < limit : value > limit))
  }
  const hit = rule.values.some((raw) => {
    if (raw === "none") return actual.length === 0
    if (rule.field === "text") return actual[0]!.includes(raw.toLowerCase())
    return actual.includes(raw === "me" ? ws.me.id : raw)
  })
  return rule.op === "is" ? hit : !hit
}

/** The rule for issues whose text contains the words. */
export const textRule = (text: string): FilterRule => ({ field: "text", op: "is", values: [text] })

export function matchesFilter(ws: Workspace, issue: Issue, filter: Filter, today: string): boolean {
  if (filter.rules.length === 0) return true
  const test = (rule: FilterRule) => matchesRule(ws, issue, rule, today)
  return filter.match === "all" ? filter.rules.every(test) : filter.rules.some(test)
}

/** Hides finished issues that are older than the display window. */
function withinCompletedWindow(ws: Workspace, issue: Issue, completed: Display["completed"], now: number): boolean {
  if (completed === "all") return true
  const category = statusOf(ws, issue).category
  if (category !== "completed" && category !== "canceled") return true
  if (completed === "none") return false
  const finishedAt = issue.completedAt ?? issue.canceledAt ?? issue.updatedAt
  return finishedAt >= now - (completed === "week" ? 7 : 30) * DAY
}

// Ordering

export function compareIssues(ws: Workspace, orderBy: OrderBy): (a: Issue, b: Issue) => number {
  const lastWhenNull = (a: string | number | null, b: string | number | null) => {
    if (a === b) return 0
    if (a === null) return 1
    if (b === null) return -1
    return a < b ? -1 : 1
  }
  const manual = (a: Issue, b: Issue) => a.sortOrder - b.sortOrder || a.number - b.number
  switch (orderBy) {
    case "manual":
      return manual
    case "priority":
      return (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || manual(a, b)
    case "updated":
      return (a, b) => b.updatedAt - a.updatedAt
    case "created":
      return (a, b) => b.createdAt - a.createdAt
    case "due":
      return (a, b) =>
        lastWhenNull(a.dueDate, b.dueDate) || priorityRank(a.priority) - priorityRank(b.priority) || manual(a, b)
    case "estimate":
      return (a, b) =>
        lastWhenNull(a.estimate === null ? null : -a.estimate, b.estimate === null ? null : -b.estimate) || manual(a, b)
    case "title":
      return (a, b) => a.title.localeCompare(b.title)
    case "status":
      return (a, b) => compareStatus(statusOf(ws, a), statusOf(ws, b)) || manual(a, b)
  }
}

// Grouping

/** Types of status that get a column or a heading even without issues. */
const WORK: readonly StatusCategory[] = ["backlog", "unstarted", "started", "completed"]

export interface IssueGroup {
  /** Stable id of the group value: a status name, a user id, "none"… */
  key: string
  name: string
  hue: Hue | null
  category: StatusCategory | null
  issues: Issue[]
  points: number
  /** Filled when the display sets a sub-grouping. */
  groups: IssueGroup[]
}

export type GroupValue = Pick<IssueGroup, "key" | "name" | "hue" | "category"> & { rank: number | string }

const NONE: Record<GroupBy, string> = {
  none: "All issues",
  status: "",
  assignee: "Unassigned",
  priority: "No priority",
  project: "No project",
  milestone: "No milestone",
  cycle: "No cycle",
  label: "No label",
  team: "",
  parent: "No parent",
}

const LAST = "\uffff"

/** Statuses with the same name in different teams share one group, so mixed lists stay readable. */
function statusGroup(status: Status): GroupValue {
  const order = ["started", "unstarted", "backlog", "triage", "completed", "canceled"].indexOf(status.category)
  const position = String(Math.round(1000 - status.position)).padStart(6, "0")
  return {
    key: status.name.toLowerCase(),
    name: status.name,
    hue: status.hue,
    category: status.category,
    rank: `${order}${position}`,
  }
}

/** The groups that an issue belongs to. Only a grouping by label can give more than one. */
export function groupValues(ws: Workspace, issue: Issue, by: GroupBy): GroupValue[] {
  const none: GroupValue = { key: "none", name: NONE[by], hue: null, category: null, rank: LAST }
  const named = (row: { id: string; name: string; hue: Hue } | undefined, rank?: string | number): GroupValue[] =>
    row ? [{ key: row.id, name: row.name, hue: row.hue, category: null, rank: rank ?? row.name.toLowerCase() }] : [none]
  switch (by) {
    case "none":
      return [none]
    case "status":
      return [statusGroup(statusOf(ws, issue))]
    case "assignee": {
      const user = ws.get("users", issue.assigneeId)
      return named(user, user?.id === ws.me.id ? "" : undefined)
    }
    case "priority": {
      const entry = PRIORITIES.find((priority) => priority.value === issue.priority)!
      return [
        { key: String(entry.value), name: entry.name, hue: null, category: null, rank: priorityRank(entry.value) },
      ]
    }
    case "project":
      return named(ws.get("projects", issue.projectId))
    case "milestone": {
      const milestone = ws.get("milestones", issue.milestoneId)
      if (!milestone) return [none]
      return [{ key: milestone.id, name: milestone.name, hue: null, category: null, rank: milestone.position }]
    }
    case "cycle": {
      const cycle = ws.get("cycles", issue.cycleId)
      if (!cycle) return [none]
      return [
        { key: cycle.id, name: cycleName(cycle), hue: null, category: null, rank: `${cycle.startDate}${cycle.number}` },
      ]
    }
    case "label": {
      const labels = issueLabels(ws, issue)
      return labels.length ? labels.flatMap((label) => named(label)) : [none]
    }
    case "team": {
      const team = ws.get("teams", issue.teamId)
      return named(team, team?.position)
    }
    case "parent": {
      const parent = ws.get("issues", issue.parentId)
      if (!parent) return [none]
      return [
        {
          key: parent.id,
          name: `${issueKey(ws, parent)} ${parent.title}`,
          hue: null,
          category: null,
          rank: parent.title.toLowerCase(),
        },
      ]
    }
  }
}

/** Groups that exist even without issues, for `emptyGroups` and for board columns. */
function emptyGroupValues(
  ws: Workspace,
  by: GroupBy,
  teamIds: Set<string>,
  categories: readonly StatusCategory[],
): GroupValue[] {
  if (by === "status") {
    return ws
      .all("statuses")
      .filter((status) => teamIds.has(status.teamId) && categories.includes(status.category))
      .map(statusGroup)
  }
  if (by === "priority") {
    return PRIORITIES.map((entry) => ({
      key: String(entry.value),
      name: entry.name,
      hue: null,
      category: null,
      rank: priorityRank(entry.value),
    }))
  }
  if (by === "assignee") {
    return ws
      .all("users")
      .filter((user) => user.active)
      .map((user) => ({
        key: user.id,
        name: user.name,
        hue: user.hue,
        category: null,
        rank: user.id === ws.me.id ? "" : user.name.toLowerCase(),
      }))
  }
  return []
}

function groupIssues(
  ws: Workspace,
  issues: Issue[],
  by: GroupBy,
  seed: GroupValue[],
): (IssueGroup & { rank: number | string })[] {
  const groups = new Map<string, IssueGroup & { rank: number | string }>()
  const ensure = (value: GroupValue) => {
    let group = groups.get(value.key)
    if (!group) groups.set(value.key, (group = { ...value, issues: [], points: 0, groups: [] }))
    return group
  }
  for (const value of seed) ensure(value)
  for (const issue of issues) {
    for (const value of groupValues(ws, issue, by)) {
      const group = ensure(value)
      group.issues.push(issue)
      group.points += weight(issue)
    }
  }
  const compare = (a: number | string, b: number | string) =>
    typeof a === typeof b ? (a < b ? -1 : a > b ? 1 : 0) : typeof a === "number" ? -1 : 1
  return [...groups.values()].toSorted((a, b) => compare(a.rank, b.rank))
}

export interface IssueQuery {
  /** Limits the list to these types of status. A board has a column for every status of these types. */
  categories?: readonly StatusCategory[]
  /** The fixed part of a screen, such as "issues of this team". */
  base: (issue: Issue) => boolean
  filter: Filter
  /** Words that the text of an issue has to contain, on top of the filter. */
  find?: string
  display: Display
  now: number
}

export interface IssueResult {
  groups: IssueGroup[]
  /** Distinct issues, in display order. */
  issues: Issue[]
  /** How many issues `base` holds before the filter and the completed window. */
  unfiltered: number
}

export function queryIssues(ws: Workspace, query: IssueQuery): IssueResult {
  const { filter, display, now } = query
  const today = toDate(now)
  const { categories, find = "" } = query
  const base = ws
    .all("issues")
    .filter(
      (issue) =>
        isLive(issue) && query.base(issue) && (!categories || categories.includes(statusOf(ws, issue).category)),
    )
  const found = base.filter(
    (issue) =>
      (display.subIssues || !isSubIssue(ws, issue)) &&
      withinCompletedWindow(ws, issue, display.completed, now) &&
      matchesFilter(ws, issue, filter, today) &&
      (find === "" || matchesRule(ws, issue, textRule(find), today)),
  )
  const compare = compareIssues(ws, display.orderBy)
  // Issues without a value stay at the end in both directions.
  const lacksValue = (issue: Issue) =>
    (display.orderBy === "due" && issue.dueDate === null) ||
    (display.orderBy === "estimate" && issue.estimate === null) ||
    (display.orderBy === "priority" && issue.priority === 0)
  found.sort(display.descending ? (a, b) => Number(lacksValue(a)) - Number(lacksValue(b)) || -compare(a, b) : compare)

  const teamIds = new Set(base.map((issue) => issue.teamId))
  // A status board always shows its columns, because an empty column is a place to move cards to.
  const keepEmpty = display.emptyGroups || (display.layout === "board" && display.groupBy === "status")
  const groups = groupIssues(
    ws,
    found,
    display.groupBy,
    keepEmpty
      ? emptyGroupValues(
          ws,
          display.groupBy,
          teamIds,
          (categories ?? WORK).filter((category) => WORK.includes(category)),
        )
      : [],
  )
  // A list starts with the work that is furthest along. A board runs from left to right, the way the work goes.
  if (display.layout === "board" && display.groupBy === "status") {
    const stage = (group: IssueGroup) => STATUS_CATEGORIES.indexOf(group.category!)
    groups.sort((a, b) => stage(a) - stage(b) || (a.rank < b.rank ? 1 : -1))
  }
  // A column of a board has no groups inside.
  if (display.layout === "list" && display.subGroupBy !== "none" && display.subGroupBy !== display.groupBy) {
    for (const group of groups) group.groups = groupIssues(ws, group.issues, display.subGroupBy, [])
  }
  // Every team counts its own cycles, so a list of several teams has more than one "Cycle 12".
  if (teamIds.size > 1) {
    for (const group of [...groups, ...groups.flatMap((entry) => entry.groups)]) {
      const cycle = ws.get("cycles", group.key)
      if (cycle) group.name = `${ws.get("teams", cycle.teamId)!.key} ${group.name}`
    }
  }
  return { groups, issues: [...new Set(groups.flatMap((group) => group.issues))], unfiltered: base.length }
}

// Describing filters, for the filter bar and the filter editor

export const FILTER_FIELDS: { field: FilterField; name: string; kind: "choice" | "date" | "text" }[] = [
  { field: "status", name: "Status", kind: "choice" },
  { field: "category", name: "Status type", kind: "choice" },
  { field: "priority", name: "Priority", kind: "choice" },
  { field: "assignee", name: "Assignee", kind: "choice" },
  { field: "label", name: "Label", kind: "choice" },
  { field: "project", name: "Project", kind: "choice" },
  { field: "milestone", name: "Milestone", kind: "choice" },
  { field: "cycle", name: "Cycle", kind: "choice" },
  { field: "estimate", name: "Estimate", kind: "choice" },
  { field: "due", name: "Due date", kind: "date" },
  { field: "relation", name: "Relations", kind: "choice" },
  { field: "creator", name: "Creator", kind: "choice" },
  { field: "subscriber", name: "Subscriber", kind: "choice" },
  { field: "team", name: "Team", kind: "choice" },
  { field: "created", name: "Created", kind: "date" },
  { field: "updated", name: "Updated", kind: "date" },
  { field: "completed", name: "Completed", kind: "date" },
  { field: "text", name: "Text", kind: "text" },
]

export interface FilterOption {
  value: string
  name: string
  hue: Hue | null
  category: StatusCategory | null
}

const RELATION_FILTERS: [string, string][] = [
  ["blocked", "Blocked"],
  ["blocking", "Blocking others"],
  ["parent", "Has sub-issues"],
  ["sub", "Is a sub-issue"],
  ["pr", "Has a pull request"],
  ["repeating", "Repeats"],
]

/** The choices a filter field offers. `teamId` narrows team-specific values. */
export function filterOptions(ws: Workspace, field: FilterField, teamId: string | null): FilterOption[] {
  const plain = (value: string, name: string): FilterOption => ({ value, name, hue: null, category: null })
  const row = (item: { id: string; name: string; hue: Hue }): FilterOption => ({
    value: item.id,
    name: item.name,
    hue: item.hue,
    category: null,
  })
  const people = () => [
    plain("me", "Me"),
    ...ws
      .all("users")
      .filter((user) => user.id !== ws.me.id)
      .map(row),
  ]
  switch (field) {
    case "status": {
      const statuses = ws.all("statuses").filter((status) => teamId === null || status.teamId === teamId)
      return statuses.toSorted(compareStatus).map((status) => ({
        value: status.id,
        name: teamId === null ? `${status.name} · ${ws.get("teams", status.teamId)!.key}` : status.name,
        hue: status.hue,
        category: status.category,
      }))
    }
    case "category":
      return Object.entries(CATEGORY_NAMES).map(([value, name]) => ({
        value,
        name,
        hue: null,
        category: value as StatusCategory,
      }))
    case "priority":
      return PRIORITIES.map((entry) => plain(String(entry.value), entry.name))
    case "assignee":
      return [plain("none", "Unassigned"), ...people()]
    case "creator":
    case "subscriber":
      return people()
    case "label":
      return [
        plain("none", "No label"),
        ...ws
          .all("labels")
          .filter((label) => label.teamId === null || teamId === null || label.teamId === teamId)
          .map(row),
      ]
    case "project":
      return [plain("none", "No project"), ...ws.all("projects").map(row)]
    case "milestone":
      return [
        plain("none", "No milestone"),
        ...ws
          .all("milestones")
          .map((milestone) =>
            plain(milestone.id, `${milestone.name} · ${ws.get("projects", milestone.projectId)?.name ?? ""}`),
          ),
      ]
    case "cycle":
      return [
        plain("current", "Current cycle"),
        plain("upcoming", "Upcoming cycles"),
        plain("past", "Past cycles"),
        plain("none", "No cycle"),
        ...ws
          .all("cycles")
          .filter((cycle) => teamId === null || cycle.teamId === teamId)
          .map((cycle) => plain(cycle.id, `${ws.get("teams", cycle.teamId)!.key} ${cycleName(cycle)}`)),
      ]
    case "team":
      return ws.all("teams").map(row)
    case "estimate": {
      const scales = ws.all("teams").flatMap((team) => (teamId === null || team.id === teamId ? [team.estimates] : []))
      const values = new Set(scales.flatMap((scale) => estimateOptions(scale).map(({ value }) => value)))
      const sizes = scales.every((scale) => scale === "shirt")
      return [
        plain("none", "No estimate"),
        ...[...values]
          .toSorted((a, b) => a - b)
          .map((value) => plain(String(value), sizes ? estimateName("shirt", value) : plural(value, "point"))),
      ]
    }
    case "relation":
      return RELATION_FILTERS.map(([value, name]) => plain(value, name))
    case "due":
      return [
        plain("today", "Today"),
        plain("+1d", "Tomorrow"),
        plain("next-week", "Next week"),
        plain("+7d", "In 1 week"),
        plain("+14d", "In 2 weeks"),
        plain("+30d", "In 1 month"),
        plain("7d", "1 week ago"),
      ]
    case "created":
    case "updated":
    case "completed":
      return [
        plain("1d", "1 day ago"),
        plain("3d", "3 days ago"),
        plain("7d", "1 week ago"),
        plain("14d", "2 weeks ago"),
        plain("30d", "1 month ago"),
        plain("90d", "3 months ago"),
      ]
    case "text":
      return []
  }
}

/** One rule in words: { field: "Priority", op: "is", value: "Urgent, High" }. */
export function describeRule(
  ws: Workspace,
  rule: FilterRule,
  today: string,
): { field: string; op: string; value: string } {
  const definition = FILTER_FIELDS.find((entry) => entry.field === rule.field)!
  const options = filterOptions(ws, rule.field, null)
  const deletable = ["status", "label", "milestone"].includes(rule.field)
  const names = rule.values.map((value) => {
    const name =
      options.find((option) => option.value === value)?.name ??
      (deletable ? `a deleted ${definition.name.toLowerCase()}` : value)
    if (definition.kind === "date") return isDate(value) ? formatDate(value, today) : name.toLowerCase()
    return rule.field === "status" ? name.replace(/ · .*$/, "") : name
  })
  const unique = [...new Set(names)]
  const value = unique.length > 2 ? `${unique.length} selected` : unique.join(" or ") || "…"
  const op = {
    is: definition.kind === "text" ? "contains" : "is",
    not: definition.kind === "text" ? "does not contain" : "is not",
    before: "before",
    after: "after",
  }
  return { field: definition.name, op: op[rule.op], value }
}
