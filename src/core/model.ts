// Read-only questions about the workspace: names, states, progress. Nothing here changes data.

import type {
  Cycle,
  EstimateScale,
  Health,
  Hue,
  Initiative,
  InitiativeStatus,
  Issue,
  Label,
  Milestone,
  Priority,
  Project,
  ProjectStatus,
  Relation,
  Status,
  StatusCategory,
  TableName,
  Tables,
  Team,
  Update,
  User,
} from "./schema.ts"
import { TABLE_NAMES } from "./schema.ts"
import { addDays, daysBetween, slugify } from "./util.ts"
import type { Workspace } from "./workspace.ts"

// Fixed vocabularies

export const PRIORITIES: { value: Priority; name: string }[] = [
  { value: 1, name: "Urgent" },
  { value: 2, name: "High" },
  { value: 3, name: "Medium" },
  { value: 4, name: "Low" },
  { value: 0, name: "No priority" },
]

export function priorityName(priority: Priority): string {
  return PRIORITIES.find((entry) => entry.value === priority)!.name
}

/** Sort key that puts urgent first and "no priority" last. */
export function priorityRank(priority: Priority): number {
  return priority === 0 ? 5 : priority
}

export const CATEGORY_NAMES: Record<StatusCategory, string> = {
  triage: "Triage",
  backlog: "Backlog",
  unstarted: "Unstarted",
  started: "Started",
  completed: "Completed",
  canceled: "Canceled",
}

export const PROJECT_STATUSES: { value: ProjectStatus; name: string; hue: Hue }[] = [
  { value: "backlog", name: "Backlog", hue: "stone" },
  { value: "planned", name: "Planned", hue: "sky" },
  { value: "active", name: "In progress", hue: "wheat" },
  { value: "paused", name: "Paused", hue: "amber" },
  { value: "completed", name: "Completed", hue: "moss" },
  { value: "canceled", name: "Canceled", hue: "stone" },
]

export const INITIATIVE_STATUSES: { value: InitiativeStatus; name: string; hue: Hue }[] = [
  { value: "planned", name: "Planned", hue: "sky" },
  { value: "active", name: "Active", hue: "wheat" },
  { value: "completed", name: "Completed", hue: "moss" },
]

export const HEALTH: { value: Health; name: string }[] = [
  { value: "on_track", name: "On track" },
  { value: "at_risk", name: "At risk" },
  { value: "off_track", name: "Off track" },
]

export function healthName(health: Health): string {
  return HEALTH.find((entry) => entry.value === health)!.name
}

export function projectStatusName(status: ProjectStatus): string {
  return PROJECT_STATUSES.find((entry) => entry.value === status)!.name
}

const ESTIMATES: Record<EstimateScale, { value: number; name: string }[]> = {
  none: [],
  linear: [1, 2, 3, 4, 5].map((value) => ({ value, name: String(value) })),
  fibonacci: [1, 2, 3, 5, 8, 13].map((value) => ({ value, name: String(value) })),
  exponential: [1, 2, 4, 8, 16].map((value) => ({ value, name: String(value) })),
  shirt: [
    { value: 1, name: "XS" },
    { value: 2, name: "S" },
    { value: 3, name: "M" },
    { value: 5, name: "L" },
    { value: 8, name: "XL" },
  ],
}

export function estimateOptions(scale: EstimateScale): { value: number; name: string }[] {
  return ESTIMATES[scale]
}

export function estimateName(scale: EstimateScale, value: number): string {
  return ESTIMATES[scale].find((entry) => entry.value === value)?.name ?? String(value)
}

// Issues

export function issueKey(ws: Workspace, issue: Issue): string {
  return `${ws.get("teams", issue.teamId)?.key ?? "?"}-${issue.number}`
}

/** Finds an issue by id or by key, in any letter case: "iss_…", "NAV-12", "nav-12". */
export function findIssue(ws: Workspace, idOrKey: string): Issue | undefined {
  const byId = ws.get("issues", idOrKey)
  if (byId) return byId
  const match = /^([a-z][a-z0-9]*)-(\d+)$/i.exec(idOrKey.trim())
  if (!match) return undefined
  const team = findTeam(ws, match[1]!)
  return team && ws.where("issues", "teamId", team.id).find((issue) => issue.number === Number(match[2]))
}

/** Finds a team by id, key or name, in any letter case. */
export function findTeam(ws: Workspace, text: string): Team | undefined {
  const wanted = text.trim().toLowerCase()
  return ws.all("teams").find((team) => [team.id, team.key, team.name].some((value) => value.toLowerCase() === wanted))
}

/** Finds a person by id, handle, name or email, in any letter case. "me" is the current user. */
export function findUser(ws: Workspace, text: string): User | undefined {
  const wanted = text.trim().toLowerCase().replace(/^@/, "")
  if (wanted === "me") return ws.me
  return ws
    .all("users")
    .find((user) => [user.id, user.handle, user.name, user.email].some((value) => value.toLowerCase() === wanted))
}

export function statusOf(ws: Workspace, issue: Issue): Status {
  const status = ws.get("statuses", issue.statusId)
  if (!status) throw new Error(`Issue ${issue.id} has the unknown status ${issue.statusId}`)
  return status
}

export function categoryOf(ws: Workspace, issue: Issue): StatusCategory {
  return statusOf(ws, issue).category
}

/** True until the issue is completed or canceled. */
export function isOpen(ws: Workspace, issue: Issue): boolean {
  const category = categoryOf(ws, issue)
  return category !== "completed" && category !== "canceled"
}

/** Issues that are neither archived nor deleted. */
export function liveIssues(ws: Workspace): Issue[] {
  return ws.all("issues").filter(isLive)
}

export function isLive(issue: Issue): boolean {
  return issue.archivedAt === null && issue.deletedAt === null
}

const CATEGORY_RANK: Record<StatusCategory, number> = {
  triage: 0,
  backlog: 1,
  unstarted: 2,
  started: 3,
  completed: 4,
  canceled: 5,
}

/** Workflow order: triage, backlog, unstarted, started, completed, canceled. */
export function compareStatus(a: Status, b: Status): number {
  return CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category] || a.position - b.position
}

export function teamStatuses(ws: Workspace, teamId: string): Status[] {
  return ws.where("statuses", "teamId", teamId).toSorted(compareStatus)
}

/** The first status of a category, or undefined when the team has none. */
export function firstStatus(ws: Workspace, teamId: string, category: StatusCategory): Status | undefined {
  return teamStatuses(ws, teamId).find((status) => status.category === category)
}

/** Where a new issue starts: the first unstarted status, or the backlog. */
export function defaultStatus(ws: Workspace, teamId: string): Status {
  const status =
    firstStatus(ws, teamId, "unstarted") ?? firstStatus(ws, teamId, "backlog") ?? teamStatuses(ws, teamId)[0]
  if (!status) throw new Error(`Team ${teamId} has no statuses`)
  return status
}

/** Labels a team can use: those of the workspace, its own, and then the exclusive groups. */
export function teamLabels(ws: Workspace, teamId: string | null): Label[] {
  return ws
    .all("labels")
    .filter((label) => label.teamId === null || label.teamId === teamId)
    .toSorted(
      (a, b) =>
        (a.group ?? "").localeCompare(b.group ?? "") ||
        (a.group ? 0 : Number(a.teamId !== null) - Number(b.teamId !== null)) ||
        a.name.localeCompare(b.name),
    )
}

export function issueLabels(ws: Workspace, issue: Issue): Label[] {
  return issue.labelIds.flatMap((id) => ws.get("labels", id) ?? [])
}

export function subIssues(ws: Workspace, issueId: string): Issue[] {
  return ws
    .where("issues", "parentId", issueId)
    .filter(isLive)
    .toSorted((a, b) => a.sortOrder - b.sortOrder)
}

export type RelationSide = "blocks" | "blocked_by" | "relates" | "duplicates" | "duplicated_by"

export const RELATION_NAMES: Record<RelationSide, string> = {
  blocks: "Blocks",
  blocked_by: "Blocked by",
  relates: "Related to",
  duplicates: "Duplicate of",
  duplicated_by: "Duplicated by",
}

/** Relations as seen from one issue, with the issue on the other side. */
export function relationsOf(
  ws: Workspace,
  issueId: string,
): { relation: Relation; side: RelationSide; other: Issue }[] {
  const out: { relation: Relation; side: RelationSide; other: Issue }[] = []
  for (const relation of ws.where("relations", "issueId", issueId)) {
    const other = ws.get("issues", relation.otherId)
    if (other && other.deletedAt === null) out.push({ relation, side: relation.type, other })
  }
  for (const relation of ws.where("relations", "otherId", issueId)) {
    const other = ws.get("issues", relation.issueId)
    const side =
      relation.type === "blocks" ? "blocked_by" : relation.type === "duplicates" ? "duplicated_by" : "relates"
    if (other && other.deletedAt === null) out.push({ relation, side, other })
  }
  const order: RelationSide[] = ["blocked_by", "blocks", "duplicates", "duplicated_by", "relates"]
  return out.toSorted((a, b) => order.indexOf(a.side) - order.indexOf(b.side))
}

/** True while another open issue blocks this one. */
export function isBlocked(ws: Workspace, issue: Issue): boolean {
  return ws
    .where("relations", "otherId", issue.id)
    .some((relation) => relation.type === "blocks" && isActive(ws, relation.issueId))
}

/** True while this open issue blocks another open one. */
export function isBlocking(ws: Workspace, issue: Issue): boolean {
  return (
    isActive(ws, issue.id) &&
    ws
      .where("relations", "issueId", issue.id)
      .some((relation) => relation.type === "blocks" && isActive(ws, relation.otherId))
  )
}

function isActive(ws: Workspace, id: string): boolean {
  const issue = ws.get("issues", id)
  return issue !== undefined && isLive(issue) && isOpen(ws, issue)
}

/** True when the issue has a parent that is still there. Without it, the issue stands on its own. */
export function isSubIssue(ws: Workspace, issue: Issue): boolean {
  const parent = ws.get("issues", issue.parentId)
  return parent !== undefined && isLive(parent)
}

export function branchName(ws: Workspace, issue: Issue): string {
  return `${ws.me.handle}/${issueKey(ws, issue).toLowerCase()}-${slugify(issue.title)}`
}

/** Issue keys mentioned in a text, such as a branch name or a pull request title. */
export function mentionedIssues(ws: Workspace, text: string): Issue[] {
  const found = new Map<string, Issue>()
  for (const match of text.matchAll(/(?<![a-z0-9])([a-z][a-z0-9]*-\d+)(?![a-z0-9])/gi)) {
    const issue = findIssue(ws, match[1]!)
    if (issue) found.set(issue.id, issue)
  }
  return [...found.values()]
}

// Progress

export interface Progress {
  /** Open and completed work. Canceled issues do not count. */
  total: number
  started: number
  done: number
  issues: number
}

/** The size of an issue in charts and progress bars. An issue without an estimate counts as one point. */
export function weight(issue: Issue): number {
  return issue.estimate ?? 1
}

export function progressOf(ws: Workspace, issues: Iterable<Issue>): Progress {
  const progress: Progress = { total: 0, started: 0, done: 0, issues: 0 }
  for (const issue of issues) {
    const category = categoryOf(ws, issue)
    if (category === "canceled") continue
    progress.issues++
    progress.total += weight(issue)
    if (category === "started") progress.started += weight(issue)
    if (category === "completed") progress.done += weight(issue)
  }
  return progress
}

/** Completed work as a fraction. Started work counts for a quarter, so a busy project is not shown as untouched. */
export function progressRatio(progress: Progress): number {
  return progress.total === 0 ? 0 : (progress.done + progress.started * 0.25) / progress.total
}

export function projectIssues(ws: Workspace, projectId: string): Issue[] {
  return ws.where("issues", "projectId", projectId).filter(isLive)
}

export function projectMilestones(ws: Workspace, projectId: string): Milestone[] {
  return ws.where("milestones", "projectId", projectId).toSorted((a, b) => a.position - b.position)
}

/** True once every issue of a milestone is finished. A milestone without issues has not been reached. */
export function milestoneReached(ws: Workspace, milestone: Milestone): boolean {
  const progress = progressOf(ws, ws.where("issues", "milestoneId", milestone.id).filter(isLive))
  return progress.issues > 0 && progress.done === progress.total
}

export interface ProjectChanges {
  finished: Issue[]
  added: Issue[]
  reached: Milestone[]
}

/** What happened in a project after a point in time, oldest first. */
export function projectChanges(ws: Workspace, projectId: string, since: number): ProjectChanges {
  const issues = projectIssues(ws, projectId)
  const joinedAt = (issue: Issue) =>
    ws
      .where("activities", "subjectId", issue.id)
      .reduce(
        (at, entry) => (entry.field === "projectId" && entry.to === projectId ? Math.max(at, entry.createdAt) : at),
        issue.createdAt,
      )
  const finishedAt = (issue: Issue) => issue.completedAt ?? 0
  return {
    finished: issues.filter((issue) => finishedAt(issue) > since).toSorted((a, b) => finishedAt(a) - finishedAt(b)),
    added: issues.filter((issue) => joinedAt(issue) > since).toSorted((a, b) => joinedAt(a) - joinedAt(b)),
    reached: projectMilestones(ws, projectId).filter(
      (milestone) =>
        milestoneReached(ws, milestone) &&
        issues.some((issue) => issue.milestoneId === milestone.id && finishedAt(issue) > since),
    ),
  }
}

/** Status updates of a project or initiative, newest first. */
export function updatesOf(ws: Workspace, subjectId: string): Update[] {
  return ws.where("updates", "subjectId", subjectId).toSorted((a, b) => b.createdAt - a.createdAt)
}

export function healthOf(ws: Workspace, subjectId: string): Health | null {
  return updatesOf(ws, subjectId)[0]?.health ?? null
}

export function liveProjects(ws: Workspace): Project[] {
  return ws.all("projects").filter((project) => project.archivedAt === null)
}

/** The projects of an initiative that are not archived, in its own order. */
export function initiativeProjects(ws: Workspace, initiative: Initiative): Project[] {
  return initiative.projectIds
    .flatMap((id) => ws.get("projects", id) ?? [])
    .filter((entry) => entry.archivedAt === null)
}

/**
 * The day an active project ends if it keeps the pace it had since its start. Null while there is too little to go by:
 * less than a week of work, less than a tenth done, or an end more than a year away.
 */
export function projectedEnd(ws: Workspace, project: Project, today: string): string | null {
  if (project.status !== "active" || !project.startDate) return null
  const { total, done } = progressOf(ws, projectIssues(ws, project.id))
  const elapsed = daysBetween(project.startDate, today)
  if (elapsed < 7 || done < total / 10 || done === total) return null
  const end = addDays(project.startDate, Math.ceil((elapsed * total) / done))
  return daysBetween(today, end) <= 365 ? end : null
}

// Cycles

export type CyclePhase = "past" | "current" | "upcoming"

export function cyclePhase(cycle: Cycle, today: string): CyclePhase {
  if (cycle.completedAt !== null || cycle.endDate < today) return "past"
  return cycle.startDate <= today ? "current" : "upcoming"
}

export function cycleName(cycle: Cycle): string {
  return cycle.name ?? `Cycle ${cycle.number}`
}

export function teamCycles(ws: Workspace, teamId: string): Cycle[] {
  return ws.where("cycles", "teamId", teamId).toSorted((a, b) => a.number - b.number)
}

export function currentCycle(ws: Workspace, teamId: string, today: string): Cycle | undefined {
  return teamCycles(ws, teamId).find((cycle) => cyclePhase(cycle, today) === "current")
}

export function nextCycle(ws: Workspace, teamId: string, today: string): Cycle | undefined {
  return teamCycles(ws, teamId).find((cycle) => cyclePhase(cycle, today) === "upcoming")
}

export function cycleIssues(ws: Workspace, cycleId: string): Issue[] {
  return ws.where("issues", "cycleId", cycleId).filter(isLive)
}

/** Every day of a cycle, first to last. */
export function cycleDays(cycle: Cycle): string[] {
  return Array.from({ length: daysBetween(cycle.startDate, cycle.endDate) + 1 }, (_, i) => addDays(cycle.startDate, i))
}

/** The content of every table, for exports. */
export function everyRow(ws: Workspace): { [T in TableName]: Tables[T][] } {
  return Object.fromEntries(TABLE_NAMES.map((name) => [name, ws.all(name)])) as unknown as {
    [T in TableName]: Tables[T][]
  }
}
