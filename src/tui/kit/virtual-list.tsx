import type { MouseEvent } from "@opentui/core"
import { Fragment, useRef, useState, type ReactNode } from "react"
import { clamp } from "../../core/util.ts"
import { useTheme } from "../context.tsx"
import { Line } from "./line.tsx"

interface VirtualListProps {
  count: number
  /** The row that must stay visible. -1 when nothing is selected. */
  cursor: number
  width: number
  height: number
  /** Rows of cells per item. */
  rowHeight?: number
  /** Draws one item. `width` leaves room for the scrollbar. */
  render: (index: number, width: number) => ReactNode
}

/** Rows kept visible above and below the cursor. */
const MARGIN = 2

/** A list that only draws the items in view, so long lists stay fast. */
export function VirtualList({ count, cursor, width, height, rowHeight = 1, render }: VirtualListProps) {
  const [, redraw] = useState(0)
  const top = useRef(0)
  const seen = useRef({ cursor: -1, count, height })
  const visible = Math.max(1, Math.floor(height / rowHeight))
  const last = Math.max(0, count - visible)

  // Follow the cursor only when it moved or the list changed, so the wheel can scroll away from it.
  const moved = seen.current.cursor !== cursor || seen.current.count !== count || seen.current.height !== height
  if (moved && cursor >= 0) {
    const margin = Math.min(MARGIN, Math.floor((visible - 1) / 2))
    top.current = clamp(top.current, cursor - visible + 1 + margin, cursor - margin)
  }
  seen.current = { cursor, count, height }
  top.current = clamp(top.current, 0, last)

  const scroll = (event: MouseEvent) => {
    if (!event.scroll || (event.scroll.direction !== "up" && event.scroll.direction !== "down")) return
    const step = Math.max(1, Math.round(3 / rowHeight)) * (event.scroll.direction === "up" ? -1 : 1)
    const next = clamp(top.current + step, 0, last)
    // At its end the list passes the wheel on, so that the page around it scrolls.
    if (next === top.current) return
    event.stopPropagation()
    top.current = next
    redraw((n) => n + 1)
  }

  const scrollable = count > visible
  const inner = scrollable ? width - 1 : width
  const first = top.current
  return (
    <box flexDirection="row" width={width} height={height} onMouseScroll={scroll}>
      <box flexDirection="column" width={inner} height={height} overflow="hidden">
        {Array.from({ length: Math.min(visible, count - first) }, (_, i) => (
          <Fragment key={first + i}>{render(first + i, inner)}</Fragment>
        ))}
      </box>
      {scrollable && <Scrollbar height={height} first={first} visible={visible} count={count} />}
    </box>
  )
}

interface ScrollbarProps {
  height: number
  first: number
  visible: number
  count: number
}

/** Shows which part of `count` rows is in view. */
export function Scrollbar({ height, first, visible, count }: ScrollbarProps) {
  const theme = useTheme()
  const size = Math.max(1, Math.round((visible / count) * height))
  const start = Math.round((first / Math.max(1, count - visible)) * (height - size))
  return (
    <box flexDirection="column" width={1} height={height}>
      {Array.from({ length: height }, (_, y) => (
        <Line key={y} width={1} segs={[{ text: y >= start && y < start + size ? "▐" : " ", fg: theme.line }]} />
      ))}
    </box>
  )
}
