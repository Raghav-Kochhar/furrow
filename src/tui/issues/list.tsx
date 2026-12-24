import { useMemo } from "react"
import type { IssueGroup } from "../../core/query.ts"
import type { Display, Issue } from "../../core/schema.ts"
import { plural } from "../../core/util.ts"
import { useNow, useServices, useSize, useTheme, useUi } from "../context.tsx"
import { Line, type Segs } from "../kit/line.tsx"
import { useFrames } from "../kit/motion.ts"
import { VirtualList } from "../kit/virtual-list.tsx"
import { TOUCH_MS } from "../state.ts"
import { mix } from "../theme/color.ts"
import { groupIcon } from "./groups.ts"
import { issueRow, rowLayout } from "./row.tsx"

export type ListRow =
  | { kind: "group"; key: string; group: IssueGroup; parent?: IssueGroup; depth: number; collapsed: boolean }
  | { kind: "issue"; key: string; issue: Issue; group: IssueGroup; parent?: IssueGroup }

/** Flattens groups into the rows of a list. Collapsed groups keep only their heading. */
export function listRows(groups: IssueGroup[], display: Display, collapsed: ReadonlySet<string>): ListRow[] {
  const rows: ListRow[] = []
  const add = (group: IssueGroup, path: string, depth: number, parent?: IssueGroup) => {
    const key = `${path}${group.key}`
    const closed = collapsed.has(key)
    if (display.groupBy !== "none" || depth > 0)
      rows.push({ kind: "group", key, group, parent, depth, collapsed: closed })
    if (closed) return
    if (group.groups.length > 0) for (const child of group.groups) add(child, `${key}/`, depth + 1, group)
    else for (const issue of group.issues) rows.push({ kind: "issue", key: `${key}/${issue.id}`, issue, group, parent })
  }
  for (const group of groups) add(group, "", 0)
  return rows
}

interface IssueListProps {
  rows: ListRow[]
  display: Display
  cursor: number
  selected: ReadonlySet<string>
  onPoint: (index: number) => void
  onOpen: (index: number) => void
  onSelect: (issueId: string) => void
}

export function IssueList({ rows, display, cursor, selected, onPoint, onOpen, onSelect }: IssueListProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const glow = useGlow()
  const layout = useMemo(() => {
    const issues = rows.flatMap((row) => (row.kind === "issue" ? [row.issue] : []))
    return rowLayout(ws, issues, display.props, width)
  }, [ws, rows, display.props, width])
  return (
    <VirtualList
      count={rows.length}
      cursor={cursor}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]!
        const on = index === cursor
        if (row.kind === "group") {
          return (
            <Line
              width={inner}
              bg={on ? theme.cursor : undefined}
              onClick={() => onOpen(index)}
              segs={groupHeading(
                theme,
                row,
                groupIcon(ws, theme, row.depth === 0 ? display.groupBy : display.subGroupBy, row.group),
              )}
            />
          )
        }
        const { issue } = row
        const picked = selected.has(issue.id)
        const base = on ? theme.cursor : picked ? theme.marked : theme.bg
        const light = glow(issue.id)
        return (
          <Line
            width={inner}
            bg={light > 0 ? mix(base, theme.accent, light * 0.45) : base}
            onClick={() => onPoint(index)}
            onDoubleClick={() => onOpen(index)}
            segs={issueRow(ws, theme, issue, {
              layout,
              now,
              cursor: on,
              selected: picked,
              onSelect: () => onSelect(issue.id),
            })}
          />
        )
      }}
    />
  )
}

function groupHeading(
  theme: ReturnType<typeof useTheme>,
  row: Extract<ListRow, { kind: "group" }>,
  icon: Segs[number],
): Segs {
  const { group, depth, collapsed } = row
  return [
    { text: "  ".repeat(depth) },
    { text: collapsed ? " ▸ " : " ▾ ", fg: theme.faint },
    icon,
    { text: ` ${group.name}`, bold: true, fg: depth === 0 ? theme.text : theme.soft },
    { text: `  ${group.issues.length} `, fg: theme.faint },
    { text: depth === 0 ? "─" : " ", grow: true, fill: true, fg: theme.line },
    { text: ` ${plural(group.points, "pt")} `, fg: theme.faint, drop: 1 },
  ]
}

/** How brightly each row still glows after another process changed it, from 1 down to 0. */
export function useGlow(): (issueId: string) => number {
  const touched = useUi((state) => state.touched)
  const { ws } = useServices()
  const latest = Math.max(0, ...touched.values())
  const active = latest > 0 && ws.now() - latest < TOUCH_MS
  useFrames(15, active)
  const now = ws.now()
  return (issueId) => {
    const at = touched.get(issueId)
    return at === undefined ? 0 : Math.max(0, 1 - (now - at) / TOUCH_MS)
  }
}
