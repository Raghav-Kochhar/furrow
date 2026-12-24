import { isOpen, issueKey, issueLabels, statusOf } from "../../core/model.ts"
import type { IssueGroup } from "../../core/query.ts"
import type { Display, Issue, IssueProp } from "../../core/schema.ts"
import { plural, toDate } from "../../core/util.ts"
import { useNow, useServices, useTheme } from "../context.tsx"
import { Columns, type CardProps } from "../kit/columns.tsx"
import { avatarSeg, dueSeg, labelSegs, priorityBar, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../kit/line.tsx"
import { mix } from "../theme/color.ts"
import { groupIcon } from "./groups.ts"
import { useGlow } from "./list.tsx"
import { issueLinkSegs } from "./row.tsx"

interface BoardProps {
  groups: IssueGroup[]
  display: Display
  column: number
  row: number
  selected: ReadonlySet<string>
  onPoint: (column: number, row: number) => void
  onOpen: (issue: Issue) => void
  /** Moves a card that was dragged onto another column. */
  onDrop: (issue: Issue, group: IssueGroup) => void
}

/** Issues as cards, with one column per group. */
export function Board({ groups, display, column, row, selected, onPoint, onOpen, onDrop }: BoardProps) {
  const { ws } = useServices()
  const theme = useTheme()
  return (
    <Columns
      columns={groups.map((group) => ({
        key: group.key,
        icon: groupIcon(ws, theme, display.groupBy, group),
        name: group.name,
        cards: group.issues,
        ...(group.points > 0 ? { note: plural(group.points, "pt") } : {}),
      }))}
      column={column}
      row={row}
      cardHeight={4}
      card={(issue, card) => <Card issue={issue} props={display.props} selected={selected.has(issue.id)} {...card} />}
      onPoint={onPoint}
      onOpen={onOpen}
      onDrop={(issue, to) => onDrop(issue, groups[to]!)}
    />
  )
}

interface IssueCardProps extends CardProps {
  issue: Issue
  props: readonly IssueProp[]
  selected: boolean
}

function Card({ issue, props, width, cursor, selected, lifted, onClick, onDoubleClick }: IssueCardProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const glow = useGlow()
  const shows = (prop: IssueProp) => props.includes(prop)
  const project = ws.get("projects", issue.projectId)
  const open = isOpen(ws, issue)
  const [first = "", second = ""] = wrapText(issue.title, width - 3, 2)
  const surface = cursor ? theme.cursor : selected ? theme.marked : lifted ? theme.hover : theme.raised
  const light = glow(issue.id)
  const bg = light > 0 ? mix(surface, theme.accent, light * 0.45) : surface
  const edge = { ...priorityBar(theme, issue.priority), bg }
  const ink = open ? theme.text : theme.soft
  const rows: Segs[] = [
    [
      edge,
      { text: selected ? "✓" : " ", fg: theme.accent, bold: true },
      { text: issueKey(ws, issue), fg: theme.faint },
      { text: " " },
      statusSeg(ws, theme, statusOf(ws, issue)),
      { text: "", grow: true },
      ...(shows("links") ? issueLinkSegs(ws, theme, issue) : []),
      { text: " " },
      shows("assignee") && avatarSeg(theme, ws.get("users", issue.assigneeId)),
      { text: " " },
    ],
    [edge, { text: " " }, { text: first, grow: true, bold: cursor, fg: ink }],
    [edge, { text: " " }, { text: second, grow: true, bold: cursor, fg: ink }],
    [
      edge,
      { text: " " },
      ...(shows("project") && project
        ? [projectGlyph(theme, project), { text: ` ${project.name}`, fg: theme.soft, grow: true }]
        : [{ text: "", grow: true }]),
      { text: " " },
      ...(shows("labels") ? labelSegs(theme, issueLabels(ws, issue), 1).map((seg) => ({ ...seg, drop: 2 })) : []),
      shows("due") && issue.dueDate !== null && dueSeg(theme, issue.dueDate, toDate(now), open),
      shows("due") && issue.repeat !== null && { text: " ↻", fg: theme.faint },
      shows("estimate") && issue.estimate !== null && { text: ` ${issue.estimate}`, fg: theme.soft, drop: 1 },
      { text: " " },
    ],
  ]
  return rows.map((segs, i) => (
    <Line key={i} width={width} bg={bg} segs={segs} onClick={onClick} onDoubleClick={onDoubleClick} />
  ))
}
