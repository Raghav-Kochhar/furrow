import { useState } from "react"
import { isOpen, issueKey, issueLabels, statusOf } from "../../core/model.ts"
import type { IssueGroup } from "../../core/query.ts"
import type { Display, Issue, IssueProp } from "../../core/schema.ts"
import { clamp, toDate } from "../../core/util.ts"
import { useNow, useServices, useSize, useTheme } from "../context.tsx"
import { avatarSeg, dueSeg, labelSegs, priorityBar, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../kit/line.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import { mix } from "../theme/color.ts"
import { groupIcon } from "./groups.ts"
import { useGlow } from "./list.tsx"
import { issueLinkSegs } from "./row.tsx"

const MIN_COLUMN = 30
/** Four rows of card and one of space. */
const CARD_ROWS = 5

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

export function Board({ groups, display, column, row, selected, onPoint, onOpen, onDrop }: BoardProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const [dragged, setDragged] = useState<Issue | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const visible = clamp(Math.floor(width / MIN_COLUMN), 1, Math.max(1, groups.length))
  const first = clamp(column - visible + 1, 0, Math.max(0, groups.length - visible))
  // Keep the first columns in place until the cursor moves past them.
  const start = column < visible ? 0 : first
  const columnWidth = Math.floor((width - 1) / visible)
  const finish = () => {
    setDragged(null)
    setTarget(null)
  }
  return (
    <box flexDirection="row" width={width} height={height} paddingLeft={1}>
      {groups.slice(start, start + visible).map((group, i) => {
        const index = start + i
        const on = index === column
        const more = i === visible - 1 && start + visible < groups.length ? groups.length - start - visible : 0
        return (
          <box
            key={group.key}
            flexDirection="column"
            width={columnWidth}
            height={height}
            backgroundColor={dragged && target === group.key ? theme.marked : undefined}
            onMouseOver={() => dragged && setTarget(group.key)}
            onMouseDrop={() => {
              if (dragged && !group.issues.includes(dragged)) onDrop(dragged, group)
              finish()
            }}
          >
            <Line
              width={columnWidth - 1}
              segs={[
                groupIcon(ws, theme, display.groupBy, group),
                { text: ` ${group.name}`, bold: true, fg: on ? theme.text : theme.soft, grow: true },
                { text: ` ${group.issues.length}`, fg: theme.faint },
                group.points > 0 && { text: ` · ${group.points} pts`, fg: theme.faint, drop: 1 },
                more > 0 && { text: ` +${more} ▸`, fg: theme.accent },
              ]}
            />
            <Line
              width={columnWidth - 1}
              segs={[{ text: on ? "━" : "─", grow: true, fill: true, fg: on ? theme.accent : theme.line }]}
            />
            <VirtualList
              count={group.issues.length}
              cursor={on ? row : -1}
              width={columnWidth - 1}
              height={height - 2}
              rowHeight={CARD_ROWS}
              render={(cardIndex, inner) => {
                const issue = group.issues[cardIndex]!
                return (
                  <box
                    flexDirection="column"
                    width={inner}
                    height={CARD_ROWS}
                    onMouseDrag={() => dragged?.id !== issue.id && setDragged(issue)}
                    onMouseDragEnd={finish}
                  >
                    <Card
                      issue={issue}
                      props={display.props}
                      width={inner}
                      cursor={on && cardIndex === row}
                      selected={selected.has(issue.id)}
                      lifted={dragged?.id === issue.id}
                      onClick={() => onPoint(index, cardIndex)}
                      onDoubleClick={() => onOpen(issue)}
                    />
                  </box>
                )
              }}
            />
          </box>
        )
      })}
    </box>
  )
}

interface CardProps {
  issue: Issue
  props: readonly IssueProp[]
  width: number
  cursor: boolean
  selected: boolean
  lifted: boolean
  onClick: () => void
  onDoubleClick: () => void
}

function Card({ issue, props, width, cursor, selected, lifted, onClick, onDoubleClick }: CardProps) {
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
      shows("estimate") && issue.estimate !== null && { text: ` ${issue.estimate}`, fg: theme.soft, drop: 1 },
      { text: " " },
    ],
  ]
  return rows.map((segs, i) => (
    <Line key={i} width={width} bg={bg} segs={segs} onClick={onClick} onDoubleClick={onDoubleClick} />
  ))
}
