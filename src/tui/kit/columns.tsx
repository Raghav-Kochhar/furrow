import type { MouseEvent } from "@opentui/core"
import { useRef, useState, type ReactNode } from "react"
import { clamp } from "../../core/util.ts"
import { useSize, useTheme } from "../context.tsx"
import { Line, type Seg } from "./line.tsx"
import { VirtualList } from "./virtual-list.tsx"

const MIN_COLUMN = 30

export interface Column<T> {
  key: string
  icon: Seg
  name: string
  cards: T[]
  /** Quiet text after the number of cards, such as "14 pts". */
  note?: string
}

/** What a card gets from its board. It passes the clicks on to its lines. */
export interface CardProps {
  width: number
  cursor: boolean
  /** The mouse is dragging the card. */
  lifted: boolean
  onClick: () => void
  onDoubleClick: () => void
}

interface ColumnsProps<T> {
  columns: Column<T>[]
  /** The column and the card in it with the cursor. */
  column: number
  row: number
  /** Rows of cells per card. The board adds an empty one below each. */
  cardHeight: number
  card: (item: T, props: CardProps) => ReactNode
  onPoint: (column: number, row: number) => void
  onOpen: (item: T) => void
  /** Moves a card that was dragged onto another column. */
  onDrop: (item: T, column: number) => void
}

/** A board: cards in columns. It scrolls sideways to the column with the cursor, and each column on its own. */
export function Columns<T extends { id: string }>(props: ColumnsProps<T>) {
  const { columns, column, row, cardHeight, card, onPoint, onOpen, onDrop } = props
  const theme = useTheme()
  const { width, height } = useSize()
  const [drag, setDrag] = useState<{ item: T; over: number } | null>(null)
  // The mouse can move and let go before the next frame, so the last position is not only in the state.
  const dragged = useRef(drag)
  const first = useRef(0)
  const visible = clamp(Math.floor(width / MIN_COLUMN), 1, Math.max(1, columns.length))
  const columnWidth = Math.floor((width - 1) / visible)
  const inner = columnWidth - 1
  // The columns stay in place while the one with the cursor is among them, so a click never moves the board.
  first.current = clamp(first.current, column - visible + 1, column)
  first.current = clamp(first.current, 0, Math.max(0, columns.length - visible))
  const start = first.current
  const hidden = columns.length - start - visible

  const lift = (next: typeof drag) => {
    dragged.current = next
    setDrag(next)
  }
  const move = (event: MouseEvent) => {
    const board = event.currentTarget!
    const [x, y] = [event.x - board.x - 1, event.y - board.y]
    const inside = x >= 0 && x < visible * columnWidth && y >= 0 && y < height
    const over = inside ? start + Math.floor(x / columnWidth) : -1
    if (dragged.current && dragged.current.over !== over) lift({ ...dragged.current, over })
  }
  const drop = () => {
    const last = dragged.current
    lift(null)
    const target = last && columns[last.over]
    if (target && !target.cards.some((entry) => entry.id === last.item.id)) onDrop(last.item, last.over)
  }
  return (
    <box flexDirection="row" width={width} height={height} paddingLeft={1} onMouseDrag={move} onMouseDragEnd={drop}>
      {columns.slice(start, start + visible).map(({ key, icon, name, cards, note }, i) => {
        const index = start + i
        const on = index === column
        return (
          <box
            key={key}
            flexDirection="column"
            width={columnWidth}
            height={height}
            backgroundColor={drag?.over === index ? theme.marked : undefined}
          >
            <Line
              width={inner}
              segs={[
                i === 0 && start > 0 && { text: `◂ +${start}  `, fg: theme.accent },
                icon,
                { text: ` ${name}`, bold: true, fg: on ? theme.text : theme.soft, grow: true },
                { text: ` ${cards.length}`, fg: theme.faint },
                note !== undefined && { text: ` · ${note}`, fg: theme.faint, drop: 1 },
                i === visible - 1 && hidden > 0 && { text: `  +${hidden} ▸`, fg: theme.accent },
              ]}
            />
            <Line
              width={inner}
              segs={[{ text: on ? "━" : "─", grow: true, fill: true, fg: on ? theme.accent : theme.line }]}
            />
            <VirtualList
              count={cards.length}
              cursor={on ? row : -1}
              width={inner}
              height={height - 2}
              rowHeight={cardHeight + 1}
              render={(at, cardWidth) => {
                const item = cards[at]!
                return (
                  <box
                    width={cardWidth}
                    height={cardHeight + 1}
                    flexDirection="column"
                    onMouseDrag={() => (dragged.current ??= { item, over: -1 })}
                  >
                    {card(item, {
                      width: cardWidth,
                      cursor: on && at === row,
                      lifted: drag?.item.id === item.id,
                      onClick: () => onPoint(index, at),
                      onDoubleClick: () => onOpen(item),
                    })}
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
