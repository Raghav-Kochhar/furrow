import {
  categoryOf,
  compareStatus,
  cycleName,
  defaultStatus,
  estimateName,
  firstStatus,
  isBlocked,
  isLive,
  isOpen,
  issueKey,
  priorityName,
  teamStatuses,
  type RelationSide,
} from "../model.ts"
import { compareIssues } from "../query.ts"
import { continueRepeat, repeatName } from "../repeat.ts"
import type { Issue, Relation, RelationType, Status } from "../schema.ts"
import { cleanName, formatDate, newId, plural, toDate } from "../util.ts"
import type { Workspace } from "../workspace.ts"
import { notifyIssue, recordActivity } from "./events.ts"

export interface NewIssue {
  teamId: string
  title: string
  description?: string
  statusId?: string | null
  priority?: Issue["priority"]
  assigneeId?: string | null
  estimate?: number | null
  dueDate?: string | null
  repeat?: string | null
  cycleId?: string | null
  projectId?: string | null
  milestoneId?: string | null
  parentId?: string | null
  labelIds?: string[]
}

export type IssuePatch = Partial<
  Pick<
    Issue,
    | "teamId"
    | "title"
    | "description"
    | "statusId"
    | "priority"
    | "assigneeId"
    | "estimate"
    | "dueDate"
    | "repeat"
    | "cycleId"
    | "projectId"
    | "milestoneId"
    | "parentId"
    | "labelIds"
    | "snoozedUntil"
  >
>

/** When the issue entered its current phase. Reopening an issue clears its completion time. */
function statusTimes(issue: Pick<Issue, "startedAt" | "completedAt" | "canceledAt">, status: Status, now: number) {
  const { category } = status
  return {
    startedAt:
      category === "started"
        ? (issue.startedAt ?? now)
        : category === "completed" || category === "canceled"
          ? issue.startedAt
          : null,
    completedAt: category === "completed" ? (issue.completedAt ?? now) : null,
    canceledAt: category === "canceled" ? (issue.canceledAt ?? now) : null,
  }
}

/** Keeps the labels that the team can use, and only the last one of each exclusive group. */
export function cleanLabels(ws: Workspace, teamId: string, ids: string[]): string[] {
  const labels = ids
    .flatMap((id) => ws.get("labels", id) ?? [])
    .filter((label) => label.teamId === null || label.teamId === teamId)
  return labels
    .filter((label, i) => label.group === null || !labels.some((other, j) => j > i && other.group === label.group))
    .map((label) => label.id)
}

function takeNumber(ws: Workspace, teamId: string): number {
  const team = ws.get("teams", teamId)
  if (!team) throw new Error(`There is no team with id ${teamId}`)
  ws.update("teams", teamId, { nextNumber: team.nextNumber + 1 })
  return team.nextNumber
}

export function createIssue(ws: Workspace, input: NewIssue): Issue {
  const title = cleanName(input.title, "An issue needs a title")
  return ws.transact(
    (issue: Issue) => `Created ${issueKey(ws, issue)}`,
    () => {
      const now = ws.now()
      const status = ws.get("statuses", input.statusId) ?? defaultStatus(ws, input.teamId)
      const milestone = ws.get("milestones", input.milestoneId)
      const lowest = ws.all("issues").reduce((min, issue) => Math.min(min, issue.sortOrder), 0)
      const issue = ws.insert("issues", {
        id: newId("iss"),
        teamId: input.teamId,
        number: takeNumber(ws, input.teamId),
        title,
        description: input.description ?? "",
        statusId: status.id,
        priority: input.priority ?? 0,
        assigneeId: input.assigneeId ?? null,
        creatorId: ws.actorId,
        estimate: input.estimate ?? null,
        dueDate: input.dueDate ?? null,
        repeat: input.repeat ?? null,
        cycleId: input.cycleId ?? null,
        projectId: milestone?.projectId ?? input.projectId ?? null,
        milestoneId: milestone?.id ?? null,
        parentId: input.parentId ?? null,
        labelIds: cleanLabels(ws, input.teamId, input.labelIds ?? []),
        subscriberIds: [...new Set([ws.actorId, ...(input.assigneeId ? [input.assigneeId] : [])])],
        // New issues go to the top of a manually ordered list.
        sortOrder: lowest - 1024,
        createdAt: now,
        updatedAt: now,
        ...statusTimes({ startedAt: null, completedAt: null, canceledAt: null }, status, now),
        archivedAt: null,
        deletedAt: null,
        snoozedUntil: null,
      })
      recordActivity(ws, "issue", issue.id, "created", null, null)
      if (issue.assigneeId) notifyIssue(ws, issue, "assigned")
      if (!issue.repeat || issue.completedAt === null) return issue
      continueSeries(ws, issue)
      return ws.get("issues", issue.id)!
    },
  )
}

/** The status in the issue's own team that corresponds to `status`: the same name, else the same category. */
export function matchStatus(ws: Workspace, teamId: string, status: Status): Status {
  if (status.teamId === teamId) return status
  const options = teamStatuses(ws, teamId)
  return (
    options.find((option) => option.name.toLowerCase() === status.name.toLowerCase()) ??
    options.find((option) => option.category === status.category) ??
    defaultStatus(ws, teamId)
  )
}

function isAncestor(ws: Workspace, candidateId: string, issueId: string): boolean {
  let current = ws.get("issues", issueId)
  while (current) {
    if (current.id === candidateId) return true
    current = ws.get("issues", current.parentId)
  }
  return false
}

/** Fields whose changes appear in the issue history. */
const TRACKED = [
  "teamId",
  "title",
  "statusId",
  "priority",
  "assigneeId",
  "estimate",
  "dueDate",
  "repeat",
  "cycleId",
  "projectId",
  "milestoneId",
  "parentId",
] as const

/** Changes one issue. Returns the next issue of its series when this one repeats and is finished now. */
function patchIssue(ws: Workspace, issue: Issue, patch: IssuePatch): Issue | undefined {
  const now = ws.now()
  const next: Partial<Issue> = { ...patch }

  const cycle = ws.get("cycles", patch.cycleId)
  if (cycle && cycle.teamId !== (patch.teamId ?? issue.teamId)) delete next.cycleId
  if (patch.teamId && patch.teamId !== issue.teamId) {
    next.number = takeNumber(ws, patch.teamId)
    next.statusId = matchStatus(ws, patch.teamId, ws.get("statuses", patch.statusId ?? issue.statusId)!).id
    next.cycleId ??= null
    next.labelIds = patch.labelIds ?? issue.labelIds
  }
  if (next.labelIds) next.labelIds = cleanLabels(ws, next.teamId ?? issue.teamId, next.labelIds)
  if (next.statusId) {
    // A bulk edit can cover several teams, and each team has its own statuses.
    const status = matchStatus(ws, next.teamId ?? issue.teamId, ws.get("statuses", next.statusId)!)
    next.statusId = status.id
    if (status.id !== issue.statusId) Object.assign(next, statusTimes(issue, status, now))
    if (status.category !== "triage") next.snoozedUntil = null
  }
  if (next.milestoneId) next.projectId = ws.get("milestones", next.milestoneId)!.projectId
  else if (next.projectId !== undefined && next.projectId !== issue.projectId) next.milestoneId = null
  if (next.parentId && isAncestor(ws, issue.id, next.parentId)) {
    throw new Error(`${issueKey(ws, issue)} cannot be a sub-issue of itself or of its own sub-issues`)
  }
  if (next.title !== undefined) next.title = cleanName(next.title, "An issue needs a title")
  if (next.assigneeId) next.subscriberIds = [...new Set([...issue.subscriberIds, next.assigneeId])]

  if (ws.update("issues", issue.id, next) === issue) return
  const saved = ws.update("issues", issue.id, { updatedAt: now })

  for (const field of TRACKED) {
    if (saved[field] === issue[field]) continue
    recordActivity(ws, "issue", issue.id, field, textOf(issue[field]), textOf(saved[field]))
  }
  if (saved.description !== issue.description) recordActivity(ws, "issue", issue.id, "description", null, null)
  for (const id of saved.labelIds)
    if (!issue.labelIds.includes(id)) recordActivity(ws, "issue", issue.id, "label", null, id)
  for (const id of issue.labelIds)
    if (!saved.labelIds.includes(id)) recordActivity(ws, "issue", issue.id, "label", id, null)

  if (saved.assigneeId !== issue.assigneeId && saved.assigneeId) notifyIssue(ws, saved, "assigned")
  if (saved.statusId !== issue.statusId) {
    const status = ws.get("statuses", saved.statusId)!
    notifyIssue(ws, saved, "status", status.name)
    if (status.category === "completed" || status.category === "canceled") notifyUnblocked(ws, saved)
  }
  return saved.repeat && saved.completedAt !== null ? continueSeries(ws, saved) : undefined
}

/** Creates the issue that follows a finished one. It takes over the repeating, so each series has one open issue. */
function continueSeries(ws: Workspace, done: Issue): Issue {
  const { dueDate, repeat } = continueRepeat(done.dueDate, done.repeat!, toDate(ws.now()))
  // The steps of a checklist have to be done again.
  const description = done.description.replace(/^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[x\]/gim, "$1[ ]")
  const { id, subscriberIds } = createIssue(ws, {
    ...done,
    description,
    statusId: null,
    cycleId: null,
    dueDate,
    repeat,
  })
  recordActivity(ws, "issue", done.id, "repeated", null, id)
  ws.update("issues", done.id, { repeat: null })
  return ws.update("issues", id, { subscriberIds: [...new Set([...subscriberIds, ...done.subscriberIds])] })
}

function textOf(value: string | number | null): string | null {
  return value === null ? null : String(value)
}

function notifyUnblocked(ws: Workspace, finished: Issue): void {
  for (const relation of ws.where("relations", "issueId", finished.id)) {
    const blocked = ws.get("issues", relation.otherId)
    if (relation.type === "blocks" && blocked && isLive(blocked) && isOpen(ws, blocked) && !isBlocked(ws, blocked))
      notifyIssue(ws, blocked, "unblocked", issueKey(ws, finished))
  }
}

/**
 * Applies the same change to one or more issues as one undoable step. Returns the issues that follow the repeating ones
 * among them that are finished now.
 */
export function updateIssues(ws: Workspace, ids: string[], patch: IssuePatch): Issue[] {
  const found = ids.flatMap((id) => ws.get("issues", id) ?? [])
  // A cycle only takes the issues of its own team, and the message must not count the others.
  const cycle = patch.teamId ? undefined : ws.get("cycles", patch.cycleId)
  const issues = cycle ? found.filter((issue) => issue.teamId === cycle.teamId) : found
  if (cycle && issues.length === 0)
    throw new Error(`${cycleName(cycle)} is only for issues of ${ws.get("teams", cycle.teamId)!.name}`)
  return ws.transact(
    (next: Issue[]) => describePatch(ws, issues, patch) + describeNext(ws, next),
    () => issues.flatMap(({ id }) => patchIssue(ws, ws.get("issues", id)!, patch) ?? []),
  )
}

function describeNext(ws: Workspace, next: Issue[]): string {
  if (next.length > 1) return `. ${next.length} of them repeat`
  return next[0] ? `. ${nextText(ws, next[0])}` : ""
}

/** "OPS-12 is next, due Jan 3" */
export const nextText = (ws: Workspace, issue: Issue): string =>
  `${issueKey(ws, issue)} is next, due ${formatDate(issue.dueDate!, toDate(ws.now()))}`

function describePatch(ws: Workspace, issues: Issue[], patch: IssuePatch): string {
  const subject = issues.length === 1 ? issueKey(ws, issues[0]!) : plural(issues.length, "issue")
  if (patch.teamId) return `Moved ${subject} to ${ws.get("teams", patch.teamId)?.name}`
  if (patch.statusId) return `Moved ${subject} to ${ws.get("statuses", patch.statusId)?.name}`
  if (patch.priority !== undefined) return `Set ${subject} to ${priorityName(patch.priority).toLowerCase()}`
  if (patch.assigneeId !== undefined)
    return patch.assigneeId
      ? `Assigned ${subject} to ${ws.get("users", patch.assigneeId)?.name}`
      : `Unassigned ${subject}`
  if (patch.estimate !== undefined) {
    const scale = ws.get("teams", issues[0]?.teamId)?.estimates ?? "linear"
    return patch.estimate === null
      ? `Cleared the estimate of ${subject}`
      : `Estimated ${subject} at ${estimateName(scale, patch.estimate)}`
  }
  if (patch.dueDate !== undefined)
    return patch.dueDate
      ? `Set ${subject} due ${formatDate(patch.dueDate, toDate(ws.now()))}`
      : `Cleared the due date of ${subject}`
  if (patch.repeat !== undefined)
    return patch.repeat
      ? `Set ${subject} to repeat ${repeatName(patch.repeat).toLowerCase()}`
      : `Stopped repeating ${subject}`
  if (patch.cycleId !== undefined) {
    const cycle = ws.get("cycles", patch.cycleId)
    return cycle ? `Added ${subject} to ${cycleName(cycle)}` : `Removed ${subject} from its cycle`
  }
  if (patch.milestoneId !== undefined)
    return patch.milestoneId
      ? `Added ${subject} to ${ws.get("milestones", patch.milestoneId)?.name}`
      : `Removed ${subject} from its milestone`
  if (patch.projectId !== undefined) {
    return patch.projectId
      ? `Added ${subject} to ${ws.get("projects", patch.projectId)?.name}`
      : `Removed ${subject} from its project`
  }
  if (patch.parentId !== undefined) {
    const parent = ws.get("issues", patch.parentId)
    return parent ? `Made ${subject} a sub-issue of ${issueKey(ws, parent)}` : `Removed the parent of ${subject}`
  }
  if (patch.title !== undefined) return `Renamed ${subject}`
  if (patch.labelIds) return `Changed the labels of ${subject}`
  return `Edited ${subject}`
}

/** Adds the label to every issue, or removes it when they all have it. */
export function toggleLabel(ws: Workspace, ids: string[], labelId: string): void {
  const label = ws.get("labels", labelId)
  if (!label) return
  const issues = ids.flatMap((id) => ws.get("issues", id) ?? [])
  const remove = issues.every((issue) => issue.labelIds.includes(labelId))
  const subject = issues.length === 1 ? issueKey(ws, issues[0]!) : plural(issues.length, "issue")
  ws.transact(remove ? `Removed ${label.name} from ${subject}` : `Labeled ${subject} ${label.name}`, () => {
    for (const { id } of issues) {
      const issue = ws.get("issues", id)!
      const others = issue.labelIds.filter((id) => id !== labelId)
      patchIssue(ws, issue, { labelIds: remove ? others : [...others, labelId] })
    }
  })
}

/** Places an issue right after `previousId`, or right before `nextId` when it becomes the first one of its list. */
export function reorderIssue(ws: Workspace, id: string, previousId: string | null, nextId: string | null): void {
  const orderOf = (issueId: string | null) => ws.get("issues", issueId)?.sortOrder
  /** Halfway to the closest other issue, also to one that the list does not show, so that no two share a place. */
  const place = () => {
    const previous = orderOf(previousId)
    const at = previous ?? orderOf(nextId)!
    const orders = ws.all("issues").map((issue) => issue.sortOrder)
    const other =
      previous === undefined
        ? orders.reduce((max, order) => (order < at ? Math.max(max, order) : max), at - 2048)
        : orders.reduce((min, order) => (order > at ? Math.min(min, order) : min), at + 2048)
    return (at + other) / 2
  }
  const fits = (order: number) => order > (orderOf(previousId) ?? -Infinity) && order < (orderOf(nextId) ?? Infinity)
  ws.transact(`Moved ${issueKey(ws, ws.get("issues", id)!)}`, () => {
    // After many moves to the same place there is no number left between the neighbors.
    if (!fits(place()))
      ws.all("issues")
        .toSorted(compareIssues(ws, "manual"))
        .forEach((issue, i) => ws.update("issues", issue.id, { sortOrder: i * 1024 }))
    ws.update("issues", id, { sortOrder: place() })
  })
}

function eachIssue(ws: Workspace, ids: string[], verb: string, change: (issue: Issue) => void): void {
  const issues = ids.flatMap((id) => ws.get("issues", id) ?? [])
  ws.transact(`${verb} ${issues.length === 1 ? issueKey(ws, issues[0]!) : plural(issues.length, "issue")}`, () =>
    issues.forEach(({ id }) => change(ws.get("issues", id)!)),
  )
}

export function archiveIssues(ws: Workspace, ids: string[]): void {
  eachIssue(ws, ids, "Archived", (issue) => {
    ws.update("issues", issue.id, { archivedAt: ws.now() })
    recordActivity(ws, "issue", issue.id, "archived", null, null)
  })
}

/** Moves issues to the trash. `restoreIssues` brings them back. */
export function deleteIssues(ws: Workspace, ids: string[]): void {
  eachIssue(ws, ids, "Deleted", (issue) => ws.update("issues", issue.id, { deletedAt: ws.now() }))
}

export function restoreIssues(ws: Workspace, ids: string[]): void {
  eachIssue(ws, ids, "Restored", (issue) => {
    ws.update("issues", issue.id, { archivedAt: null, deletedAt: null })
    recordActivity(ws, "issue", issue.id, "restored", null, null)
  })
}

/** Deletes issues for good, with everything that belongs to them or points at them. This cannot be undone. */
export function purgeIssues(ws: Workspace, ids: string[]): void {
  const issues = ids.flatMap((id) => ws.get("issues", id) ?? [])
  const subject = issues.length === 1 ? issueKey(ws, issues[0]!) : plural(issues.length, "issue")
  ws.transact(
    `Deleted ${subject} for good`,
    () => {
      for (const { id } of issues) {
        for (const comment of ws.where("comments", "subjectId", id)) ws.remove("comments", comment.id)
        for (const field of ["issueId", "otherId"] as const)
          for (const relation of ws.where("relations", field, id)) ws.remove("relations", relation.id)
        for (const link of ws.where("links", "issueId", id)) ws.remove("links", link.id)
        // Other issues mention this one in their history as a parent or a relation.
        for (const field of ["subjectId", "from", "to"] as const)
          for (const activity of ws.where("activities", field, id)) ws.remove("activities", activity.id)
        for (const item of ws.where("notifications", "issueId", id)) ws.remove("notifications", item.id)
        for (const favorite of ws.where("favorites", "targetId", id)) ws.remove("favorites", favorite.id)
        for (const child of ws.where("issues", "parentId", id)) ws.update("issues", child.id, { parentId: null })
        for (const draft of ws.all("drafts"))
          if (draft.fields.parentId === id)
            ws.update("drafts", draft.id, { fields: { ...draft.fields, parentId: null } })
        ws.remove("issues", id)
      }
    },
    { undoable: false },
  )
}

export function setSubscribed(ws: Workspace, ids: string[], subscribed: boolean): void {
  const me = ws.actorId
  eachIssue(ws, ids, subscribed ? "Watching" : "Stopped watching", (issue) => {
    const others = issue.subscriberIds.filter((id) => id !== me)
    ws.update("issues", issue.id, { subscriberIds: subscribed ? [...others, me] : others })
  })
}

// Relations

/** Relates two issues, seen from `issueId`. Marking a duplicate also cancels it. */
export function relateIssues(ws: Workspace, issueId: string, side: RelationSide, otherId: string): Relation {
  if (issueId === otherId) throw new Error("An issue cannot be related to itself")
  const reversed = side === "blocked_by" || side === "duplicated_by"
  const type: RelationType =
    side === "blocked_by" || side === "blocks" ? "blocks" : side === "relates" ? "relates" : "duplicates"
  const [from, to] = reversed ? [otherId, issueId] : [issueId, otherId]
  const existing = ws
    .all("relations")
    .find(
      (relation) =>
        relation.type === type &&
        ((relation.issueId === from && relation.otherId === to) ||
          (type === "relates" && relation.issueId === to && relation.otherId === from)),
    )
  // A duplicate can be reopened, so marking it again still has to cancel it.
  if (existing && type !== "duplicates") return existing
  const key = (id: string) => issueKey(ws, ws.get("issues", id)!)
  const verb = { blocks: "blocks", relates: "relates to", duplicates: "duplicates" }[type]
  return ws.transact(`${key(from)} ${verb} ${key(to)}`, () => {
    const relation = existing ?? addRelation(ws, from, to, type)
    if (type === "duplicates") {
      const duplicate = ws.get("issues", from)!
      const canceled = duplicateStatus(ws, duplicate.teamId)
      if (canceled) patchIssue(ws, duplicate, { statusId: canceled.id })
    }
    if (type === "blocks") notifyIssue(ws, ws.get("issues", to)!, "blocked", key(from))
    return relation
  })
}

function addRelation(ws: Workspace, from: string, to: string, type: RelationType): Relation {
  const mirrored = type === "blocks" ? "blocked_by" : type === "duplicates" ? "duplicated_by" : "relates"
  recordActivity(ws, "issue", from, "relation", type, to)
  recordActivity(ws, "issue", to, "relation", mirrored, from)
  return ws.insert("relations", { id: newId("rel"), issueId: from, otherId: to, type, createdAt: ws.now() })
}

function duplicateStatus(ws: Workspace, teamId: string): Status | undefined {
  const canceled = teamStatuses(ws, teamId).filter((status) => status.category === "canceled")
  return canceled.find((status) => /duplicate/i.test(status.name)) ?? canceled.toSorted(compareStatus)[0]
}

export function removeRelation(ws: Workspace, relationId: string): void {
  const relation = ws.get("relations", relationId)
  if (!relation) return
  const key = (id: string) => issueKey(ws, ws.get("issues", id)!)
  const { issueId, otherId } = relation
  ws.transact(`Removed the relation between ${key(issueId)} and ${key(otherId)}`, () => {
    recordActivity(ws, "issue", issueId, "unrelated", otherId, null)
    recordActivity(ws, "issue", otherId, "unrelated", issueId, null)
    ws.remove("relations", relationId)
  })
}

// Triage

export function acceptIssues(ws: Workspace, ids: string[]): void {
  eachIssue(ws, ids, "Accepted", (issue) => patchIssue(ws, issue, { statusId: defaultStatus(ws, issue.teamId).id }))
}

export function declineIssues(ws: Workspace, ids: string[]): void {
  eachIssue(ws, ids, "Declined", (issue) => {
    const canceled = firstStatus(ws, issue.teamId, "canceled")
    if (canceled) patchIssue(ws, issue, { statusId: canceled.id })
  })
}

export function snoozeIssues(ws: Workspace, ids: string[], until: number | null): void {
  eachIssue(ws, ids, until ? "Snoozed" : "Unsnoozed", (issue) => ws.update("issues", issue.id, { snoozedUntil: until }))
}

/** Issues waiting for a decision in a team's triage, oldest snooze first, then newest. */
export function triageIssues(ws: Workspace, teamId: string, now: number): Issue[] {
  return ws
    .where("issues", "teamId", teamId)
    .filter(
      (issue) =>
        issue.archivedAt === null &&
        issue.deletedAt === null &&
        categoryOf(ws, issue) === "triage" &&
        (issue.snoozedUntil ?? 0) <= now,
    )
    .toSorted((a, b) => b.createdAt - a.createdAt)
}
