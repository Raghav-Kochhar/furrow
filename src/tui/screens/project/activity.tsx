import {
  categoryOf,
  healthName,
  issueKey,
  priorityName,
  projectIssues,
  projectStatusName,
  statusOf,
} from "../../../core/model.ts"
import type { Activity, Priority, Project, ProjectStatus } from "../../../core/schema.ts"
import { formatAge, formatDate } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { useNow, useServices, useTheme, useToday, useWorkspace } from "../../context.tsx"
import { avatarSeg } from "../../kit/glyphs.ts"
import { Line } from "../../kit/line.tsx"

const SHOWN = 8

interface Event {
  id: string
  actorId: string
  at: number
  /** What the person did, after their name. */
  text: string
  issueId?: string
}

function describe(ws: Workspace, { field, from, to }: Activity, today: string): string {
  const date = (value: string | null) => (value ? formatDate(value, today) : "no date")
  const dateChange = (name: string) =>
    to === null
      ? `removed the ${name}`
      : from === null
        ? `set the ${name} to ${date(to)}`
        : `moved the ${name} from ${date(from)} to ${date(to)}`
  switch (field) {
    case "created":
      return "created the project"
    case "status":
      return `moved the project from ${projectStatusName(from as ProjectStatus)} to ${projectStatusName(to as ProjectStatus)}`
    case "name":
      return `renamed the project from ${from}`
    case "priority":
      return Number(to) === 0 ? "removed the priority" : `set the priority to ${priorityName(Number(to) as Priority)}`
    case "leadId":
      return to === null ? "removed the lead" : `made ${ws.get("users", to)?.name ?? "someone"} the lead`
    case "startDate":
      return dateChange("start date")
    case "targetDate":
      return dateChange("target date")
    default:
      return `changed the ${field}`
  }
}

/** Changes of the project, its updates and its finished issues, newest first. */
function recentEvents(ws: Workspace, project: Project, today: string): Event[] {
  const changes = ws.where("activities", "subjectId", project.id).map((entry): Event => ({
    id: entry.id,
    actorId: entry.actorId,
    at: entry.createdAt,
    text: describe(ws, entry, today),
  }))
  const updates = ws.where("updates", "subjectId", project.id).map((update): Event => ({
    id: update.id,
    actorId: update.authorId,
    at: update.createdAt,
    text: `wrote an update: ${healthName(update.health).toLowerCase()}`,
  }))
  const finished = projectIssues(ws, project.id)
    .filter((issue) => categoryOf(ws, issue) === "completed")
    .flatMap((issue): Event[] => {
      const move = ws
        .where("activities", "subjectId", issue.id)
        .findLast((entry) => entry.field === "statusId" && entry.to === statusOf(ws, issue).id)
      if (!move) return []
      const text = `finished ${issueKey(ws, issue)} ${issue.title}`
      return [{ id: move.id, actorId: move.actorId, at: move.createdAt, text, issueId: issue.id }]
    })
  return [...changes, ...updates, ...finished].toSorted((a, b) => b.at - a.at).slice(0, SHOWN)
}

export function ActivityLines({ project, width }: { project: Project; width: number }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const today = useToday()
  return recentEvents(ws, project, today).map(({ id, actorId, at, text, issueId }) => {
    const actor = ws.get("users", actorId)
    return (
      <Line
        key={id}
        width={width}
        onClick={issueId ? () => ui.go({ name: "issue", issueId }) : undefined}
        segs={[
          avatarSeg(theme, actor),
          { text: ` ${actor?.name ?? "Someone"}` },
          { text: ` ${text}`, fg: theme.soft, grow: true },
          { text: formatAge(at, now), width: 5, align: "right", fg: theme.faint },
        ]}
      />
    )
  })
}
