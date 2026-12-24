// What happened to an issue: comments, and history in plain words.

import { cycleName, estimateName, issueKey, priorityName } from "../../core/model.ts"
import { repeatName } from "../../core/repeat.ts"
import type { Activity, Issue, Priority, User } from "../../core/schema.ts"
import { MINUTE, formatAge, formatDate, plural, toDate } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { INDENT, shortName } from "../comments/entry.tsx"
import { threadsOf, type CommentThread } from "../comments/thread.tsx"
import { useNow, useTheme } from "../context.tsx"
import { Line, textWidth, wrapText } from "../kit/line.tsx"

/** Everything that one person did in one go. */
export interface HistoryEntry {
  id: string
  actor: User
  /** What the person did: "moved it from Ready to In progress and added the label Bug". */
  text: string
  createdAt: number
}

export type StreamItem =
  | { kind: "history"; id: string; entries: HistoryEntry[] }
  | { kind: "thread"; id: string; thread: CommentThread }

/** Changes by one person become one entry while no more than this lies between them. */
const JOIN_MS = 5 * MINUTE

/** Comments and history of an issue, oldest first. History without a comment in between is one item. */
export function activityStream(ws: Workspace, issue: Issue): StreamItem[] {
  const events = [
    ...ws.where("activities", "subjectId", issue.id).map((activity) => ({ at: activity.createdAt, activity })),
    ...threadsOf(ws, issue.id).map((thread) => ({ at: thread.root.createdAt, thread })),
  ].toSorted((a, b) => a.at - b.at)

  const items: StreamItem[] = []
  let run: Activity[] = []
  const endRun = () => {
    const entries = historyEntries(ws, issue, run)
    if (entries.length > 0) items.push({ kind: "history", id: `history.${entries[0]!.id}`, entries })
    run = []
  }
  for (const event of events) {
    if ("activity" in event) {
      run.push(event.activity)
      continue
    }
    endRun()
    items.push({ kind: "thread", id: event.thread.root.id, thread: event.thread })
  }
  endRun()
  return items
}

function historyEntries(ws: Workspace, issue: Issue, activities: Activity[]): HistoryEntry[] {
  const groups: Activity[][] = []
  for (const activity of activities) {
    const last = groups.at(-1)?.at(-1)
    if (last?.actorId === activity.actorId && activity.createdAt - last.createdAt <= JOIN_MS)
      groups.at(-1)!.push(activity)
    else groups.push([activity])
  }
  return groups.flatMap((group) => {
    const changes = netChanges(group)
    if (changes.length === 0) return []
    return [
      {
        id: group[0]!.id,
        actor: ws.get("users", group[0]!.actorId)!,
        text: listed(sentences(ws, issue, changes)),
        createdAt: group.at(-1)!.createdAt,
      },
    ]
  })
}

/** Leaves out steps in between, so that Ready to In progress to Done becomes Ready to Done, and detours. */
function netChanges(group: Activity[]): Activity[] {
  const changes: Activity[] = []
  for (const activity of group) {
    const { field, from, to } = activity
    if (field === "description" && changes.some((change) => change.field === field)) continue
    const before = from === null ? -1 : changes.findIndex((change) => change.field === field && change.to === from)
    if (before < 0) changes.push(activity)
    else if (changes[before]!.from === to) changes.splice(before, 1)
    else changes[before] = { ...changes[before]!, to }
  }
  return changes
}

const list = new Intl.ListFormat("en-GB")
const listed = (words: string[]) => list.format(words)

function sentences(ws: Workspace, issue: Issue, changes: Activity[]): string[] {
  const labels = (side: "from" | "to") =>
    changes.flatMap((change) => (change.field === "label" && change[side] ? [labelName(ws, change[side])] : []))
  const [added, removed] = [labels("to"), labels("from")]
  const label = (names: string[]) => `the label${names.length === 1 ? "" : "s"} ${listed(names)}`
  return [
    ...changes.filter((change) => change.field !== "label").map((change) => sentence(ws, issue, change)),
    ...(added.length > 0 ? [`added ${label(added)}`] : []),
    ...(removed.length > 0 ? [`removed ${label(removed)}`] : []),
  ]
}

const labelName = (ws: Workspace, id: string) => ws.get("labels", id)?.name ?? "that was deleted"

function sentence(ws: Workspace, issue: Issue, { field, from, to, actorId, createdAt }: Activity): string {
  const status = (id: string | null) => ws.get("statuses", id)?.name ?? "a deleted status"
  const project = (id: string | null) => ws.get("projects", id)?.name ?? "that was deleted"
  const milestone = (id: string | null) => ws.get("milestones", id)?.name ?? "that was deleted"
  const cycle = (id: string | null) => {
    const row = ws.get("cycles", id)
    return row ? cycleName(row) : "a deleted cycle"
  }
  const person = (id: string | null) => ws.get("users", id)?.name ?? "someone who left"
  const other = (id: string | null) => {
    const row = ws.get("issues", id)
    return row ? issueKey(ws, row) : "a deleted issue"
  }
  switch (field) {
    case "created":
      return "created it"
    case "archived":
      return "archived it"
    case "restored":
      return "restored it"
    case "title":
      return `renamed it from "${from}" to "${to}"`
    case "description":
      return "edited the description"
    case "statusId":
      return `moved it from ${status(from)} to ${status(to)}`
    case "priority":
      return to === "0" ? "removed the priority" : `set the priority to ${priorityName(Number(to) as Priority)}`
    case "assigneeId":
      return to === null ? `unassigned ${person(from)}` : `assigned it to ${to === actorId ? "themselves" : person(to)}`
    case "estimate": {
      const scale = ws.get("teams", issue.teamId)!.estimates
      if (to === null) return "removed the estimate"
      return `estimated it at ${scale === "shirt" ? estimateName(scale, Number(to)) : plural(Number(to), "point")}`
    }
    case "dueDate":
      return to === null ? "removed the due date" : `set it due ${formatDate(to, toDate(createdAt))}`
    case "repeat":
      return to === null ? "stopped repeating it" : `set it to repeat ${repeatName(to).toLowerCase()}`
    case "repeated":
      return `continued with ${other(to)}`
    case "cycleId":
      return to === null ? `took it out of ${cycle(from)}` : `moved it to ${cycle(to)}`
    case "projectId":
      return to === null ? `took it out of the project ${project(from)}` : `moved it to the project ${project(to)}`
    case "milestoneId":
      return to === null
        ? `took it out of the milestone ${milestone(from)}`
        : `moved it to the milestone ${milestone(to)}`
    case "teamId":
      return `moved it to the team ${ws.get("teams", to)?.name ?? "that was deleted"}`
    case "parentId":
      return to === null ? `took it out of ${other(from)}` : `made it a sub-issue of ${other(to)}`
    case "link":
      return `linked ${to}`
    case "unrelated":
      return `removed the relation to ${other(from)}`
    case "relation":
      return {
        blocks: `marked it as blocking ${other(to)}`,
        blocked_by: `marked it as blocked by ${other(to)}`,
        relates: `related it to ${other(to)}`,
        duplicates: `marked it as a duplicate of ${other(to)}`,
        duplicated_by: `marked ${other(to)} as its duplicate`,
      }[from as string]!
    default:
      return `changed the ${field}`
  }
}

/** One entry of the history, over as many lines as its text needs. */
export function HistoryLine({ entry, width }: { entry: HistoryEntry; width: number }) {
  const theme = useTheme()
  const now = useNow()
  const name = shortName(entry.actor)
  const age = `  ${formatAge(entry.createdAt, now)}`
  const lines = wrapText(`${name} ${entry.text}`, width - INDENT - textWidth(age), 4)
  return lines.map((line, i) => (
    <Line
      key={i}
      width={width}
      segs={[
        { text: i === 0 ? "·" : "", width: INDENT, fg: theme.faint },
        i === 0 && { text: name, fg: theme.soft },
        { text: i === 0 ? line.slice(name.length) : line, fg: theme.faint },
        i === lines.length - 1 && { text: age, fg: theme.faint },
      ]}
    />
  ))
}

/** "3h ago", or "just now". */
export function ago(ms: number, now: number): string {
  const age = formatAge(ms, now)
  return age === "now" ? "just now" : `${age} ago`
}
