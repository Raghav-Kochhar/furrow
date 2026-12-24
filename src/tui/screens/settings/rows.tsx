// The rows that every settings section is made of: the name on the left, the value in the middle, keys at the right.

import { useSize, useTheme } from "../../context.tsx"
import { useCursor, type CursorState } from "../../kit/cursor.ts"
import { Line, textWidth, type Segs } from "../../kit/line.tsx"
import { headingSegs } from "../../kit/screen.tsx"
import { VirtualList } from "../../kit/virtual-list.tsx"
import type { Theme } from "../../theme/themes.ts"

export { START } from "../../kit/cursor.ts"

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

/** Puts a blank row above every heading but the first when there is room for that without scrolling. */
export function roomy<T>(rows: Row<T>[], height: number): Row<T>[] {
  const spaced = rows.flatMap((row, i): Row<T>[] =>
    row.kind === "heading" && i > 0 ? [{ kind: "space" }, row] : [row],
  )
  return spaced.length <= height ? spaced : rows
}

interface RowsState<T> {
  /** The id of the row with the cursor. */
  id: string | undefined
  data: T | undefined
  point: (id: string) => void
}

/** The cursor of a list of rows. It only stops at items. */
export function useRows<T>(rows: Row<T>[], cursor: CursorState): RowsState<T> {
  const items = rows.filter((row) => row.kind === "item")
  const { id, index, point } = useCursor(
    items.map((item) => item.id),
    cursor,
  )
  return { id, data: items[index]?.data, point }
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
      cursor={rows.findIndex((row) => row.kind === "item" && row.id === state.id)}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]!
        if (row.kind === "space") return <Line width={inner} segs={[]} />
        if (row.kind === "heading")
          return <Line width={inner} segs={[{ text: " " }, ...headingSegs(theme, row.name, row.note)]} />
        const item = row.kind === "item" ? row : undefined
        const on = item !== undefined && item.id === state.id
        return (
          <Line
            width={inner}
            bg={on ? theme.cursor : undefined}
            onClick={() => item && state.point(item.id)}
            onDoubleClick={() => item && onOpen()}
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
