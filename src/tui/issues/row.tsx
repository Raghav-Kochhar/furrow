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
import { avatarSeg, dueSeg, linkSegs, priorityBar, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import type { Seg, Segs } from "../kit/line.tsx"
import type { Theme } from "../theme/themes.ts"

/** Pull requests of an issue, as short colored numbers. */
export function issueLinkSegs(ws: Workspace, theme: Theme, issue: Issue): Seg[] {
  const requests = ws.where("links", "issueId", issue.id).filter((link) => link.kind === "pr")
  return requests.slice(-1).flatMap((link) => linkSegs(theme, link))
}

/** Columns with a fixed width, and the narrowest list that has room for each. */
const COLUMN_MIN_WIDTH: Partial<Record<IssueProp, number>> = {
  due: 56,
  estimate: 64,
  cycle: 78,
  created: 84,
  updated: 84,
  project: 98,
  milestone: 130,
}

export interface RowLayout {
  /** The cell width of the longest key. */
  keyWidth: number
  projectWidth: number
  /** Leaves room for the mark of repeating issues. */
  repeats: boolean
  props: ReadonlySet<IssueProp>
}

/**
 * Decides once for a whole list which properties its rows show, so that columns line up. Columns that are empty in
 * every row, or that say the same in every row, are left out.
 */
export function rowLayout(
  ws: Workspace,
  issues: readonly Issue[],
  props: readonly IssueProp[],
  width: number,
): RowLayout {
  const useful: Partial<Record<IssueProp, () => boolean>> = {
    due: () => issues.some((issue) => issue.dueDate),
    estimate: () => issues.some((issue) => issue.estimate !== null),
    project: () => new Set(issues.map((issue) => issue.projectId)).size > 1,
    milestone: () => issues.some((issue) => issue.milestoneId),
    cycle: () => new Set(issues.map((issue) => issue.cycleId)).size > 1,
  }
  const shown = props.filter((prop) => width >= (COLUMN_MIN_WIDTH[prop] ?? 0) && (useful[prop]?.() ?? true))
  const longest = (text: (issue: Issue) => string) =>
    issues.reduce((max, issue) => Math.max(max, text(issue).length), 0)
  const projectName = (issue: Issue) => ws.get("projects", issue.projectId)?.name ?? ""
  return {
    keyWidth: longest((issue) => issueKey(ws, issue)),
    projectWidth: Math.min(longest(projectName), width >= 130 ? 24 : 16),
    repeats: shown.includes("due") && issues.some((issue) => issue.repeat !== null),
    props: new Set(shown),
  }
}

interface RowOptions {
  layout: RowLayout
  now: number
  selected: boolean
  cursor: boolean
  /** Runs when the user clicks the mark at the left edge. */
  onSelect: () => void
}

/** Labels as dots, with names while there is room for them. */
function labelColumn(ws: Workspace, theme: Theme, issue: Issue): Segs {
  return issueLabels(ws, issue).flatMap((label, i): Segs => [
    { text: "•", fg: theme.hues[label.hue], drop: 3 },
    { text: `${label.name} `, fg: theme.soft, drop: 10 + i },
  ])
}

/** One issue as a row. The title takes the space that the other properties leave. */
export function issueRow(
  ws: Workspace,
  theme: Theme,
  issue: Issue,
  { layout, now, selected, cursor, onSelect }: RowOptions,
): Segs {
  const shows = (prop: IssueProp) => layout.props.has(prop)
  const category = categoryOf(ws, issue)
  const open = isOpen(ws, issue)
  const team = ws.get("teams", issue.teamId)!
  const project = ws.get("projects", issue.projectId)
  const cycle = ws.get("cycles", issue.cycleId)
  const milestone = ws.get("milestones", issue.milestoneId)
  const parent = ws.get("issues", issue.parentId)
  const children = shows("subissues") ? subIssues(ws, issue.id) : []
  const finished = progressOf(
    ws,
    children.map((child) => ({ ...child, estimate: 1 })),
  )
  const links = shows("links") ? issueLinkSegs(ws, theme, issue) : []
  return [
    shows("priority") ? { ...priorityBar(theme, issue.priority), onClick: onSelect } : { text: " " },
    { text: selected ? "✓" : cursor ? "▸" : " ", fg: theme.accent, bold: true, onClick: onSelect },
    shows("id") && { text: issueKey(ws, issue), width: layout.keyWidth + 1, fg: theme.faint },
    shows("status") && statusSeg(ws, theme, statusOf(ws, issue)),
    { text: " " },
    {
      text: issue.title,
      grow: true,
      min: 60,
      bold: cursor,
      fg: category === "canceled" ? theme.faint : open ? theme.text : theme.soft,
      strike: category === "canceled",
    },
    { text: " " },
    parent !== undefined && shows("subissues") && { text: `↳${issueKey(ws, parent)} `, fg: theme.faint, drop: 9 },
    children.length > 0 && { text: `${finished.done}/${finished.total} `, fg: theme.faint, drop: 8 },
    ...(shows("labels") && issue.labelIds.length > 0 ? [...labelColumn(ws, theme, issue), { text: " ", drop: 3 }] : []),
    ...links.map((seg) => ({ ...seg, drop: 4 })),
    links.length > 0 && { text: " ", drop: 4 },
    ...(shows("project")
      ? [
          project ? projectGlyph(theme, project) : { text: " " },
          { text: project ? ` ${project.name}` : "", width: layout.projectWidth + 1, fg: theme.soft },
          { text: " " },
        ]
      : []),
    shows("milestone") && { text: milestone?.name ?? "", width: 17, fg: theme.faint },
    shows("cycle") && { text: cycle ? `C${cycle.number}` : "", width: 4, fg: theme.faint },
    shows("estimate") && {
      text: issue.estimate === null ? "" : estimateName(team.estimates, issue.estimate),
      width: 3,
      align: "right",
      fg: theme.soft,
    },
    shows("due") && {
      ...(issue.dueDate ? dueSeg(theme, issue.dueDate, toDate(now), open) : { text: "" }),
      width: 11,
      align: "right",
    },
    // It has a place of its own, so that the dates stay in line.
    layout.repeats && { text: issue.repeat ? " ↻" : "  ", fg: theme.faint },
    shows("created") && { text: formatAge(issue.createdAt, now), width: 5, align: "right", fg: theme.faint },
    shows("updated") && { text: formatAge(issue.updatedAt, now), width: 5, align: "right", fg: theme.faint },
    { text: "  " },
    shows("assignee") && avatarSeg(theme, ws.get("users", issue.assigneeId)),
    { text: " " },
  ]
}
