import {
  categoryOf,
  estimateName,
  isOpen,
  issueKey,
  issueLabels,
  progressOf,
  statusOf,
  subIssues,
} from "../../core/model.ts"
import type { Issue, IssueProp } from "../../core/schema.ts"
import { formatAge, toDate } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { avatarSeg, dueSeg, labelSegs, linkSegs, priorityBar, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import type { Seg, Segs } from "../kit/line.tsx"
import type { Theme } from "../theme/themes.ts"

export interface RowOptions {
  props: readonly IssueProp[]
  now: number
  /** The cell width of the longest key in the list. */
  keyWidth: number
  selected?: boolean
  cursor?: boolean
  /** Runs when the user clicks the mark at the left edge. */
  onSelect?: () => void
}

/** Pull requests of an issue, as short colored numbers. */
export function issueLinkSegs(ws: Workspace, theme: Theme, issue: Issue): Seg[] {
  const requests = ws.where("links", "issueId", issue.id).filter((link) => link.kind === "pr")
  return requests.slice(-1).flatMap((link) => linkSegs(theme, link))
}

/** Tags a group of segments so that a narrow row drops them together. */
function optional(drop: number, ...segs: Segs): Segs {
  return segs.map((seg) => (seg ? { ...seg, drop } : seg))
}

/** One issue as a row. The title takes the space that the other properties leave. */
export function issueRow(ws: Workspace, theme: Theme, issue: Issue, options: RowOptions): Segs {
  const { now, selected = false, cursor = false } = options
  const shows = (prop: IssueProp) => options.props.includes(prop)
  const category = categoryOf(ws, issue)
  const open = isOpen(ws, issue)
  const team = ws.get("teams", issue.teamId)!
  const project = ws.get("projects", issue.projectId)
  const cycle = ws.get("cycles", issue.cycleId)
  const milestone = ws.get("milestones", issue.milestoneId)
  const parent = ws.get("issues", issue.parentId)
  const children = shows("subissues") ? subIssues(ws, issue.id) : []
  const childProgress = children.length > 0 ? progressOf(ws, children.map((child) => ({ ...child, estimate: 1 }))) : null
  const labels = shows("labels") ? issueLabels(ws, issue) : []
  const links = shows("links") ? issueLinkSegs(ws, theme, issue) : []
  const mark: Seg = selected
    ? { text: "✓", fg: theme.accent, bold: true, onClick: options.onSelect }
    : { text: cursor ? "▸" : " ", fg: theme.accent, onClick: options.onSelect }
  return [
    shows("priority") ? { ...priorityBar(theme, issue.priority), onClick: options.onSelect } : { text: " " },
    mark,
    shows("id") && { text: issueKey(ws, issue), width: options.keyWidth + 1, fg: theme.faint },
    shows("status") && statusSeg(ws, theme, statusOf(ws, issue)),
    { text: " " },
    {
      text: issue.title,
      grow: true,
      bold: cursor,
      fg: category === "canceled" ? theme.faint : open ? theme.text : theme.soft,
      strike: category === "canceled",
    },
    { text: " " },
    ...optional(7, parent && shows("subissues") && { text: `↳${issueKey(ws, parent)} `, fg: theme.faint }),
    ...optional(6, childProgress && { text: `${childProgress.done}/${childProgress.total} `, fg: theme.faint }),
    ...optional(5, ...labelSegs(theme, labels, 2)),
    ...optional(4, ...links, links.length > 0 && { text: " " }),
    ...(shows("project")
      ? optional(3, project ? projectGlyph(theme, project) : { text: " " }, { text: project ? ` ${project.name}` : "", width: 17, fg: theme.soft }, { text: " " })
      : []),
    ...optional(4, shows("milestone") && { text: milestone?.name ?? "", width: 16, fg: theme.faint }, shows("milestone") && { text: " " }),
    ...optional(4, shows("cycle") && { text: cycle ? `C${cycle.number}` : "", width: 4, fg: theme.faint }),
    ...optional(2, shows("estimate") && { text: issue.estimate === null ? "" : estimateName(team.estimates, issue.estimate), width: 3, align: "right", fg: theme.soft }),
    ...optional(1, shows("due") && { ...(issue.dueDate ? dueSeg(theme, issue.dueDate, toDate(now), open) : { text: "" }), width: 10, align: "right" }),
    ...optional(5, shows("created") && { text: formatAge(issue.createdAt, now), width: 5, align: "right", fg: theme.faint }),
    ...optional(5, shows("updated") && { text: formatAge(issue.updatedAt, now), width: 5, align: "right", fg: theme.faint }),
    { text: "  " },
    shows("assignee") && avatarSeg(theme, ws.get("users", issue.assigneeId)),
    { text: " " },
  ]
}

/** The widest issue key in a list, so that titles line up. */
export function widestKey(ws: Workspace, issues: readonly Issue[]): number {
  return issues.reduce((max, issue) => Math.max(max, issueKey(ws, issue).length), 0)
}
