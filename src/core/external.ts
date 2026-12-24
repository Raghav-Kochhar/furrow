// Names in, names out. The command line and the MCP server speak in names such as "In progress", "@ines" and
// "current", while the workspace stores ids. This file translates both ways.

import { updateIssues, type IssuePatch } from "./actions/issues.ts"
import {
  PRIORITIES,
  categoryOf,
  currentCycle,
  cycleName,
  cyclePhase,
  estimateOptions,
  findIssue,
  healthOf,
  isLive,
  issueKey,
  issueLabels,
  liveProjects,
  nextCycle,
  priorityName,
  progressOf,
  projectIssues,
  projectMilestones,
  projectStatusName,
  relationsOf,
  statusOf,
  subIssues,
  teamCycles,
  teamLabels,
  teamStatuses,
  updatesOf,
} from "./model.ts"
import { parseRepeat, repeatName } from "./repeat.ts"
import type {
  Cycle,
  Filter,
  FilterRule,
  Issue,
  Label,
  Milestone,
  Priority,
  Project,
  Status,
  Team,
  User,
} from "./schema.ts"
import { parseDate, plural, toDate } from "./util.ts"
import type { Workspace } from "./workspace.ts"

/** Input that a person or an agent can correct. The message says how. */
export class InputError extends Error {}

/**
 * Finds a row by id or by name: an exact match first, then a single partial match. Letter case does not matter.
 * Numbers only match exactly, because "2" is not a way to write "12". The first name is the one shown in errors.
 */
function pick<T>(kind: string, text: string, rows: readonly T[], names: (row: T) => string[]): T {
  const byId = rows.find((row) => (row as { id?: string }).id === text.trim())
  if (byId) return byId
  const wanted = text.trim().toLowerCase()
  const exact = rows.filter((row) => names(row).some((name) => name.toLowerCase() === wanted))
  if (exact.length === 1) return exact[0]!
  const loose = wanted !== "" && !/^[\d.]+$/.test(wanted)
  const found =
    exact.length > 0 || !loose
      ? exact
      : rows.filter((row) => names(row).some((name) => name.toLowerCase().includes(wanted)))
  if (found.length === 1) return found[0]!
  const options = (found.length ? found : rows).map((row) => names(row)[0]!)
  const listed = options.slice(0, 12).join(", ") + (options.length > 12 ? `, and ${options.length - 12} more` : "")
  if (found.length > 1) throw new InputError(`"${text}" matches more than one ${kind}: ${listed}`)
  throw new InputError(
    options.length ? `There is no ${kind} "${text}". Choose from: ${listed}` : `There is no ${kind} "${text}"`,
  )
}

export function resolveTeam(ws: Workspace, text: string): Team {
  return pick("team", text, ws.all("teams"), (team) => [team.key, team.name])
}

export function resolveUser(ws: Workspace, text: string): User {
  if (text.trim().toLowerCase() === "me") return ws.me
  return pick("person", text.replace(/^@/, ""), ws.all("users"), (user) =>
    [user.name, user.handle, user.email].filter(Boolean),
  )
}

export function resolveIssue(ws: Workspace, text: string): Issue {
  const issue = findIssue(ws, text)
  if (!issue) {
    const isKey = /^[a-z][a-z0-9]*-\d+$/i.test(text.trim())
    throw new InputError(
      `There is no issue "${text}"${isKey ? "" : `. Issue keys look like ${ws.all("teams")[0]!.key}-12`}`,
    )
  }
  if (issue.deletedAt !== null)
    throw new InputError(`${issueKey(ws, issue)} is in the trash. It can be restored in the app`)
  return issue
}

export function resolveProject(ws: Workspace, text: string): Project {
  return pick("project", text, liveProjects(ws), (project) => [project.name])
}

/** A status by name, or by type such as "started". */
function resolveStatus(ws: Workspace, teamId: string, text: string): Status {
  const statuses = teamStatuses(ws, teamId)
  const wanted = text.trim().toLowerCase()
  const byCategory = statuses.find((status) => status.category === wanted)
  if (byCategory && !statuses.some((status) => status.name.toLowerCase() === wanted)) return byCategory
  return pick("status", text, statuses, (status) => [status.name])
}

function resolveLabel(ws: Workspace, teamId: string | null, text: string): Label {
  return pick("label", text, teamId === null ? ws.all("labels") : teamLabels(ws, teamId), (label) => [label.name])
}

/** A cycle by number or name, or "current", "next" and "previous". */
function resolveCycle(ws: Workspace, teamId: string, text: string, today: string): Cycle {
  const cycles = teamCycles(ws, teamId)
  const wanted = text.trim().toLowerCase()
  const named: Record<string, Cycle | undefined> = {
    current: currentCycle(ws, teamId, today),
    next: nextCycle(ws, teamId, today),
    previous: cycles.findLast((cycle) => cyclePhase(cycle, today) === "past"),
  }
  if (wanted in named) {
    const cycle = named[wanted]
    if (!cycle) throw new InputError(`${ws.get("teams", teamId)?.name} has no ${wanted} cycle`)
    return cycle
  }
  return pick("cycle", text.replace(/^cycle /i, ""), cycles, (cycle) => [String(cycle.number), cycleName(cycle)])
}

/** A milestone of one project, or of any project when `projectId` is null. */
function resolveMilestone(ws: Workspace, projectId: string | null, text: string): Milestone {
  if (projectId) return pick("milestone", text, projectMilestones(ws, projectId), (milestone) => [milestone.name])
  return pick("milestone", text, ws.all("milestones"), (milestone) => [
    `${milestone.name} (${ws.get("projects", milestone.projectId)?.name})`,
    milestone.name,
  ])
}

export function resolvePriority(text: string): Priority {
  if (text.trim().toLowerCase() === "none") return 0
  return pick("priority", text, PRIORITIES, (entry) => [entry.name, String(entry.value)]).value
}

export function resolveDate(text: string, today: string): string {
  const date = parseDate(text, today)
  if (!date) throw new InputError(`"${text}" is not a date. Use a form like 2027-01-31, "jan 31", "friday" or "2w"`)
  return date
}

/** Issue fields as people write them. "none" clears a field. */
export interface IssueFields {
  team?: string
  title?: string
  description?: string
  status?: string
  priority?: string
  assignee?: string
  estimate?: string | number
  due?: string
  repeat?: string
  cycle?: string
  project?: string
  milestone?: string
  parent?: string
  /** Replaces all labels. */
  labels?: string[]
}

/**
 * Translates written fields into a patch for an issue of the given team. A milestone name belongs to the project in
 * `fields`, or else to the project that the issue is in.
 */
export function toIssuePatch(
  ws: Workspace,
  teamId: string,
  fields: IssueFields,
  currentProjectId: string | null = null,
): IssuePatch {
  const today = toDate(ws.now())
  const patch: IssuePatch = {}
  const team = fields.team === undefined ? ws.get("teams", teamId)! : resolveTeam(ws, fields.team)
  if (team.id !== teamId) patch.teamId = team.id
  /** Reads a field that "none" or an empty text clears. */
  const optional = <V>(text: string | undefined, resolve: (text: string) => V): V | null | undefined =>
    text === undefined ? undefined : text.trim() === "" || text.trim().toLowerCase() === "none" ? null : resolve(text)

  if (fields.title !== undefined) patch.title = fields.title
  if (fields.description !== undefined) patch.description = fields.description
  if (fields.status !== undefined) patch.statusId = resolveStatus(ws, team.id, fields.status).id
  if (fields.priority !== undefined) patch.priority = resolvePriority(fields.priority)
  const assignee = optional(fields.assignee, (text) => resolveUser(ws, text).id)
  if (assignee !== undefined) patch.assigneeId = assignee
  const due = optional(fields.due, (text) => resolveDate(text, today))
  if (due !== undefined) patch.dueDate = due
  const repeat = optional(fields.repeat, (text) => {
    const interval = parseRepeat(text)
    if (!interval) throw new InputError(`"${text}" is not an interval. Try weekly, "2 weeks" or 3m`)
    return interval
  })
  if (repeat !== undefined) patch.repeat = repeat
  const cycle = optional(fields.cycle, (text) => resolveCycle(ws, team.id, text, today).id)
  if (cycle !== undefined) patch.cycleId = cycle
  const project = optional(fields.project, (text) => resolveProject(ws, text).id)
  if (project !== undefined) patch.projectId = project
  const milestone = optional(
    fields.milestone,
    (text) => resolveMilestone(ws, project === undefined ? currentProjectId : project, text).id,
  )
  if (milestone !== undefined) patch.milestoneId = milestone
  const parent = optional(fields.parent, (text) => resolveIssue(ws, text).id)
  if (parent !== undefined) patch.parentId = parent
  if (fields.labels !== undefined) {
    const labels = [...new Set(fields.labels.map((text) => resolveLabel(ws, team.id, text)))]
    const clash = labels.find(
      (label, i) => label.group !== null && labels.some((other, j) => j < i && other.group === label.group),
    )
    if (clash) throw new InputError(`An issue can only have one "${clash.group}" label`)
    patch.labelIds = labels.map((label) => label.id)
  }
  const estimate = optional(fields.estimate === undefined ? undefined : String(fields.estimate), (text) => {
    const options = estimateOptions(team.estimates)
    if (options.length === 0) throw new InputError(`${team.name} does not use estimates`)
    return pick("estimate", text, options, (option) => [option.name, String(option.value)]).value
  })
  if (estimate !== undefined) patch.estimate = estimate
  return patch
}

/** Makes the same written change to several issues as one undoable step. Returns what `updateIssues` returns. */
export function updateIssuesFromFields(ws: Workspace, issues: Issue[], fields: IssueFields): Issue[] {
  // Every team has its own statuses, labels and cycles, and every project its own milestones.
  const groups = Map.groupBy(
    issues,
    (issue) => `${issue.teamId} ${fields.milestone === undefined ? "" : issue.projectId}`,
  )
  const changes = [...groups.values()].map((group) => ({
    ids: group.map((issue) => issue.id),
    patch: toIssuePatch(ws, group[0]!.teamId, fields, group[0]!.projectId),
  }))
  const apply = () => changes.flatMap(({ ids, patch }) => updateIssues(ws, ids, patch))
  return changes.length === 1 ? apply() : ws.transact(`Edited ${plural(issues.length, "issue")}`, apply)
}

/** Every status that a name covers: "open", a type such as "started", or a status name in any of the teams. */
function statusIds(ws: Workspace, teams: readonly Team[], text: string): string[] {
  const wanted = text.trim().toLowerCase()
  const statuses = teams.flatMap((team) => teamStatuses(ws, team.id))
  const covered = statuses.filter(({ name, category }) =>
    wanted === "open"
      ? category !== "completed" && category !== "canceled"
      : category === wanted || name.toLowerCase() === wanted,
  )
  if (covered.length > 0) return covered.map((status) => status.id)
  const name = pick("status", text, [...new Set(statuses.map((status) => status.name))], (entry) => [entry])
  return statuses.filter((status) => status.name === name).map((status) => status.id)
}

/** Teams can have labels of the same name. Without a team, the name covers all of them. */
function labelIds(ws: Workspace, teamId: string | null, text: string): string[] {
  const usable = teamId === null ? ws.all("labels") : teamLabels(ws, teamId)
  const exact = usable.filter((label) => label.name.toLowerCase() === text.trim().toLowerCase())
  return exact.length > 0 ? exact.map((label) => label.id) : [resolveLabel(ws, teamId, text).id]
}

/** Conditions for a list of issues, as people write them. */
export interface IssueQueryFields {
  team?: string
  /** Status names or types. "open" means everything that is not finished. */
  status?: string[]
  assignee?: string
  creator?: string
  priority?: string[]
  label?: string[]
  project?: string
  cycle?: string
  text?: string
}

export function toIssueFilter(ws: Workspace, fields: IssueQueryFields): Filter {
  const rules: FilterRule[] = []
  const team = fields.team === undefined ? null : resolveTeam(ws, fields.team)
  const is = (field: FilterRule["field"], values: string[]) => rules.push({ field, op: "is", values })
  if (team) is("team", [team.id])
  if (fields.status?.length)
    is("status", [...new Set(fields.status.flatMap((name) => statusIds(ws, team ? [team] : ws.all("teams"), name)))])
  const person = (text: string) => (text.trim().toLowerCase() === "none" ? "none" : resolveUser(ws, text).id)
  if (fields.assignee !== undefined) is("assignee", [person(fields.assignee)])
  if (fields.creator !== undefined) is("creator", [person(fields.creator)])
  if (fields.priority?.length)
    is(
      "priority",
      fields.priority.map((text) => String(resolvePriority(text))),
    )
  if (fields.label?.length)
    is(
      "label",
      fields.label.flatMap((text) => labelIds(ws, team?.id ?? null, text)),
    )
  if (fields.project !== undefined)
    is("project", [fields.project.trim().toLowerCase() === "none" ? "none" : resolveProject(ws, fields.project).id])
  if (fields.cycle !== undefined) {
    const text = fields.cycle.trim().toLowerCase()
    if (text === "current" || text === "none") is("cycle", [text])
    else if (team) is("cycle", [resolveCycle(ws, team.id, fields.cycle, toDate(ws.now())).id])
    else throw new InputError("Say which team the cycle belongs to")
  }
  if (fields.text) is("text", [fields.text])
  return { match: "all", rules }
}

// Output

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

export function issueSummary(ws: Workspace, issue: Issue) {
  const cycle = ws.get("cycles", issue.cycleId)
  const parent = ws.get("issues", issue.parentId)
  return {
    key: issueKey(ws, issue),
    title: issue.title,
    team: ws.get("teams", issue.teamId)!.key,
    status: statusOf(ws, issue).name,
    statusType: categoryOf(ws, issue),
    priority: priorityName(issue.priority),
    assignee: ws.get("users", issue.assigneeId)?.handle ?? null,
    labels: issueLabels(ws, issue).map((label) => label.name),
    project: ws.get("projects", issue.projectId)?.name ?? null,
    milestone: ws.get("milestones", issue.milestoneId)?.name ?? null,
    cycle: cycle ? cycleName(cycle) : null,
    estimate: issue.estimate,
    due: issue.dueDate,
    repeat: issue.repeat && repeatName(issue.repeat).toLowerCase(),
    parent: parent ? issueKey(ws, parent) : null,
    createdAt: iso(issue.createdAt)!,
    updatedAt: iso(issue.updatedAt)!,
    completedAt: iso(issue.completedAt),
    archivedAt: iso(issue.archivedAt),
  }
}

export function issueDetail(ws: Workspace, issue: Issue) {
  const handle = (id: string) => ws.get("users", id)?.handle ?? "unknown"
  return {
    ...issueSummary(ws, issue),
    description: issue.description,
    creator: handle(issue.creatorId),
    subIssues: subIssues(ws, issue.id).map((sub) => issueSummary(ws, sub)),
    relations: relationsOf(ws, issue.id).map(({ side, other }) => ({
      type: side,
      key: issueKey(ws, other),
      title: other.title,
      status: statusOf(ws, other).name,
    })),
    links: ws.where("links", "issueId", issue.id).map((link) => ({
      kind: link.kind,
      title: link.title,
      url: link.url,
      state: link.state,
      checks: link.checks,
      review: link.review,
    })),
    comments: ws
      .where("comments", "subjectId", issue.id)
      .toSorted((a, b) => a.createdAt - b.createdAt)
      .map((comment) => ({
        id: comment.id,
        replyTo: comment.parentId,
        author: handle(comment.authorId),
        body: comment.body,
        createdAt: iso(comment.createdAt)!,
      })),
  }
}

export function projectSummary(ws: Workspace, project: Project) {
  const progress = progressOf(ws, projectIssues(ws, project.id))
  return {
    id: project.id,
    name: project.name,
    summary: project.summary,
    status: projectStatusName(project.status),
    health: healthOf(ws, project.id),
    priority: priorityName(project.priority),
    lead: ws.get("users", project.leadId)?.handle ?? null,
    teams: project.teamIds.map((id) => ws.get("teams", id)!.key),
    start: project.startDate,
    target: project.targetDate,
    progress: { doneIssuePoints: progress.done, totalIssuePoints: progress.total, issues: progress.issues },
  }
}

export function projectDetail(ws: Workspace, project: Project) {
  const handle = (id: string) => ws.get("users", id)?.handle ?? "unknown"
  return {
    ...projectSummary(ws, project),
    description: project.description,
    members: project.memberIds.map(handle),
    milestones: projectMilestones(ws, project.id).map((milestone) => ({
      name: milestone.name,
      target: milestone.targetDate,
      issues: ws.where("issues", "milestoneId", milestone.id).filter(isLive).length,
    })),
    updates: updatesOf(ws, project.id).map((update) => ({
      health: update.health,
      author: handle(update.authorId),
      body: update.body,
      createdAt: iso(update.createdAt)!,
    })),
  }
}
