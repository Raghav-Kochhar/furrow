// The rows that every settings section is made of: the name on the left, the value in the middle, keys at the right.

import { clamp } from "../../../core/util.ts"
import { useSize, useTheme } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Line, textWidth, type Segs } from "../../kit/line.tsx"
import { VirtualList } from "../../kit/virtual-list.tsx"
import type { Theme } from "../../theme/themes.ts"

/** The keys that matter most on a row: [["enter", "rename"]]. */
export type Hints = [key: string, label: string][]

interface RowParts {
  icon?: Segs
  name: string
  /** May hold one growing segment. */
  value: Segs
  hints?: Hints
  /** Draws the name in the secondary color, for people who left and places without content. */
  quiet?: boolean
}

export type Row<T> =
  | { kind: "space" }
  | { kind: "heading"; name: string; note?: string }
  | ({ kind: "fact" } & RowParts)
  | ({ kind: "item"; id: string; data: T } & RowParts)

/** Everything on a row after its left edge. Keys only show on the row with the cursor. */
export function rowSegs(theme: Theme, parts: RowParts, on: boolean, nameWidth: number): Segs {
  const { icon = [], name, value, hints = [], quiet } = parts
  return [
    ...icon,
    icon.length > 0 && { text: " " },
    { text: name, width: nameWidth, bold: on, fg: quiet ? theme.faint : theme.text },
    ...value,
    !value.some((seg) => seg && seg.grow) && { text: "", grow: true },
    ...(on
      ? hints.flatMap(([key, label], i): Segs => [
          { text: `  ${key}`, fg: theme.soft, drop: 20 + i },
          { text: ` ${label}`, fg: theme.faint, drop: 20 + i },
        ])
      : []),
    { text: " " },
  ]
}

export function headingSegs(theme: Theme, name: string, note = ""): Segs {
  return [
    { text: `${name} `, bold: true, fg: theme.soft },
    note !== "" && { text: `${note} `, fg: theme.faint, drop: 1 },
    { text: "─", grow: true, fill: true, fg: theme.line },
    { text: " " },
  ]
}

/** Puts a blank row above every heading but the first when there is room for that without scrolling. */
export function roomy<T>(rows: Row<T>[], height: number): Row<T>[] {
  const spaced = rows.flatMap((row, i): Row<T>[] =>
    row.kind === "heading" && i > 0 ? [{ kind: "space" }, row] : [row],
  )
  return spaced.length <= height ? spaced : rows
}

/** Remembers the row by its id. The place is for when that row is gone. */
export interface Cursor {
  id: string
  index: number
}
export const START: Cursor = { id: "", index: 0 }

interface RowsState<T> {
  index: number
  row: Extract<Row<T>, { kind: "item" }> | undefined
  data: T | undefined
  point: (index: number) => void
}

/** The cursor of a list of rows, with the keys that move it. */
export function useRows<T>(
  rows: Row<T>[],
  [cursor, setCursor]: readonly [Cursor, (cursor: Cursor) => void],
  onPoint?: (data: T) => void,
): RowsState<T> {
  const items = rows.flatMap((row, i) => (row.kind === "item" ? [i] : []))
  const kept = items.findIndex((i) => (rows[i] as { id: string }).id === cursor.id)
  const place = kept >= 0 ? kept : clamp(cursor.index, 0, Math.max(0, items.length - 1))
  const index = items[place] ?? -1
  const found = rows[index]
  const row = found?.kind === "item" ? found : undefined

  const point = (to: number) => {
    const target = rows[to]
    if (target?.kind !== "item") return
    setCursor({ id: target.id, index: items.indexOf(to) })
    onPoint?.(target.data)
  }
  const move = (to: number) => point(items[clamp(to, 0, items.length - 1)] ?? -1)
  useCommands(
    [
      {
        id: "rows.down",
        title: "Down",
        keys: ["j", "down"],
        hint: "move",
        hidden: true,
        run: () => move(place + 1),
      },
      { id: "rows.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => move(place - 1) },
      { id: "rows.page-down", title: "Down", keys: ["ctrl+d", "pagedown"], hidden: true, run: () => move(place + 8) },
      { id: "rows.page-up", title: "Up", keys: ["ctrl+u", "pageup"], hidden: true, run: () => move(place - 8) },
      { id: "rows.top", title: "First", keys: ["home", "g g"], hidden: true, run: () => move(0) },
      { id: "rows.bottom", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => move(items.length - 1) },
    ],
    { priority: 1 },
  )
  return { index, row, data: row?.data, point }
}

interface RowListProps<T> {
  rows: Row<T>[]
  state: RowsState<T>
  height: number
  /** What enter does to the row with the cursor. A double click does the same. */
  onOpen: () => void
}

export function RowList<T>({ rows, state, height, onOpen }: RowListProps<T>) {
  const theme = useTheme()
  const { width } = useSize()
  const longest = rows.reduce((max, row) => ("value" in row ? Math.max(max, textWidth(row.name)) : max), 0)
  const nameWidth = Math.min(Math.max(12, longest) + 2, Math.floor(width * 0.4))
  return (
    <VirtualList
      count={rows.length}
      cursor={state.index}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]!
        if (row.kind === "space") return <Line width={inner} segs={[]} />
        if (row.kind === "heading")
          return <Line width={inner} segs={[{ text: " " }, ...headingSegs(theme, row.name, row.note)]} />
        const on = index === state.index
        return (
          <Line
            width={inner}
            bg={on ? theme.cursor : undefined}
            onClick={() => state.point(index)}
            onDoubleClick={() => row.kind === "item" && onOpen()}
            segs={[{ text: on ? " ▸ " : "   ", fg: theme.accent }, ...rowSegs(theme, row, on, nameWidth)]}
          />
        )
      }}
    />
  )
}

/** On or off as a word and a shape. */
export function switchSegs(theme: Theme, on: boolean): Segs {
  return on
    ? [{ text: "▰▰", fg: theme.accent }, { text: " On   " }]
    : [
        { text: "▱▱", fg: theme.edge },
        { text: " Off  ", fg: theme.soft },
      ]
}
