import type { IssuePatch } from "../../core/actions/issues.ts"
import type { IssueGroup } from "../../core/query.ts"
import type { GroupBy, Issue, Priority } from "../../core/schema.ts"
import type { Workspace } from "../../core/workspace.ts"
import { avatarSeg, priorityBar, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import type { Seg } from "../kit/line.tsx"
import type { Theme } from "../theme/themes.ts"

/** The symbol in front of a group's name. */
export function groupIcon(ws: Workspace, theme: Theme, by: GroupBy, group: IssueGroup): Seg {
  switch (by) {
    case "status": {
      const status = ws.all("statuses").find((entry) => entry.name.toLowerCase() === group.key)
      return status ? statusSeg(ws, theme, status) : { text: " " }
    }
    case "assignee":
      return avatarSeg(theme, ws.get("users", group.key))
    case "priority":
      return priorityBar(theme, Number(group.key) as Priority)
    case "project": {
      const project = ws.get("projects", group.key)
      return project ? projectGlyph(theme, project) : { text: "·", fg: theme.faint }
    }
    default:
      return { text: group.hue ? "■" : "·", fg: group.hue ? theme.hues[group.hue] : theme.faint }
  }
}

/** The change that moves an issue into a group, or null when a grouping cannot be assigned that way. */
export function groupPatch(ws: Workspace, by: GroupBy, group: IssueGroup, issue: Issue): IssuePatch | null {
  const id = group.key === "none" ? null : group.key
  switch (by) {
    case "status": {
      const status = ws
        .where("statuses", "teamId", issue.teamId)
        .find((entry) => entry.name.toLowerCase() === group.key)
      return status ? { statusId: status.id } : null
    }
    case "assignee":
      return { assigneeId: id }
    case "priority":
      return { priority: Number(group.key) as Priority }
    case "project":
      return { projectId: id }
    case "milestone":
      return { milestoneId: id }
    case "cycle":
      // Every team has its own cycles.
      return id === null || ws.get("cycles", id)!.teamId === issue.teamId ? { cycleId: id } : null
    case "parent":
      return { parentId: id }
    case "team":
      return id ? { teamId: id } : null
    case "label":
    case "none":
      return null
  }
}

/** What a new issue gets when it is created from inside a group. */
export function groupDefaults(ws: Workspace, by: GroupBy, group: IssueGroup | undefined, teamId: string): IssuePatch {
  if (!group) return {}
  if (by === "label") return ws.get("labels", group.key) ? { labelIds: [group.key] } : {}
  return groupPatch(ws, by, group, { teamId } as Issue) ?? {}
}
