// What all charts share: the legend that turns into a readout, the table twin, and the marker that reads values.

import type { MouseEvent } from "@opentui/core"
import { useState, type ReactNode } from "react"
import { clamp, dateMs } from "../../core/util.ts"
import { useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import type { Draw, Painter } from "../kit/canvas.tsx"
import "../kit/canvas.tsx"
import { Line, textWidth, type Seg, type Segs } from "../kit/line.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import type { Theme } from "../theme/themes.ts"
import { formatValue, type Plot, type Scale } from "./plot.ts"

/** What every chart takes. */
export interface ChartProps {
  width: number
  height: number
  /** Gives the left and right keys to this chart, to read its values. */
  focused?: boolean
  /** Shows the same numbers as a table. */
  table?: boolean
}

export function weekday(date: string, style: "short" | "long"): string {
  return new Date(dateMs(date)).toLocaleDateString("en-US", { weekday: style })
}

export interface Reader {
  /** The value being read, or null. */
  at: number | null
  /** The value that a scrolling chart keeps in view. The mouse does not move it, or rows would slip away under it. */
  anchor: number
  point: (index: number | null) => void
}

/** Moves a marker over `count` values with the left and right keys or the mouse. The first press lands on `start`. */
export function useReader(count: number, start: number, focused: boolean): Reader {
  const [chosen, setChosen] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const at = hovered ?? (focused ? chosen : null)
  const step = (by: number) => {
    setHovered(null)
    setChosen(clamp(at === null ? start : at + by, 0, count - 1))
  }
  useCommands(
    [
      {
        id: "chart.next",
        title: "Read the next value",
        keys: ["right"],
        hint: "read",
        group: "Chart",
        when: focused && count > 0,
        run: () => step(1),
      },
      {
        id: "chart.previous",
        title: "Read the previous value",
        keys: ["left"],
        group: "Chart",
        when: focused && count > 0,
        run: () => step(-1),
      },
      {
        id: "chart.clear",
        title: "Stop reading values",
        keys: ["escape"],
        group: "Chart",
        when: at !== null && focused,
        run: () => {
          setChosen(null)
          setHovered(null)
        },
      },
    ],
    { priority: 3 },
  )
  return {
    at: at === null || count === 0 ? null : Math.min(at, count - 1),
    anchor: Math.min(chosen ?? start, count - 1),
    point: setHovered,
  }
}

export interface LegendKey {
  mark: string
  color: string
  name: string
  /** The value at the marker. */
  value?: string
}

/** The row above a chart. It explains the colors, and shows the exact values where the marker is. */
export function Legend({ width, title, keys }: { width: number; title?: string; keys: readonly LegendKey[] }) {
  const theme = useTheme()
  return (
    <Line
      width={width}
      segs={[
        title !== undefined && { text: `${title}   `, bold: true },
        ...keys.flatMap((key, i): Seg[] => [
          { text: `${key.mark} `, fg: key.color, drop: i + 1 },
          { text: `${key.name}${key.value === undefined ? "" : " "}`, fg: theme.soft, drop: i + 1 },
          { text: `${key.value ?? ""}  `, bold: true, drop: i + 1 },
        ]),
      ]}
    />
  )
}

/** Cells for the labels of an axis at the left, with one cell of space after them. */
export function axisWidth({ ticks }: Scale): number {
  return Math.max(...ticks.map((tick) => textWidth(formatValue(tick)))) + 1
}

/** Draws the grid and the labels of the left axis. The plot starts at (left, top), right after the labels. */
export function paintAxis(
  painter: Painter,
  theme: Theme,
  plot: Plot,
  { ticks }: Scale,
  left: number,
  top: number,
): void {
  plot.grid(ticks, theme.line)
  const used = new Set<number>()
  for (const tick of ticks.toReversed()) {
    const row = plot.tickRow(tick)
    if (used.has(row)) continue
    used.add(row)
    const label = formatValue(tick)
    painter.text(left - 1 - textWidth(label), top + row, label, theme.faint)
  }
}

// React's own types take <canvas> for the HTML element, which has no "draw".
const Canvas = "canvas" as unknown as (props: { width: number; height: number; draw: Draw }) => ReactNode

interface PlotAreaProps {
  width: number
  height: number
  draw: Draw
  /** The cell under the mouse, or null when the mouse leaves. */
  onPoint: (cell: { x: number; y: number } | null) => void
}

export function PlotArea({ width, height, draw, onPoint }: PlotAreaProps) {
  return (
    <box
      width={width}
      height={height}
      flexShrink={0}
      onMouseMove={(event: MouseEvent) =>
        onPoint({ x: event.x - event.currentTarget!.x, y: event.y - event.currentTarget!.y })
      }
      onMouseOut={() => onPoint(null)}
    >
      <Canvas width={width} height={height} draw={draw} />
    </box>
  )
}

interface ChartTableProps {
  width: number
  height: number
  /** The first column takes the leftover width. The others hold numbers. */
  columns: readonly string[]
  rows: readonly (readonly string[])[]
  reader: Reader
}

/** The table twin of a chart. */
export function ChartTable({ width, height, columns, rows, reader }: ChartTableProps) {
  const theme = useTheme()
  const widths = columns.map((name, i) => Math.max(textWidth(name), ...rows.map((row) => textWidth(row[i]!))) + 2)
  const cells = (row: readonly string[], style: Partial<Seg>): Segs =>
    row.map((text, i) =>
      i === 0
        ? { text, grow: true, ...style }
        : { text, width: widths[i]!, align: "right", drop: Math.max(0, i - 1), ...style },
    )
  const scrollbar = rows.length > height - 1 ? 1 : 0
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      <Line width={width - scrollbar} segs={cells(columns, { fg: theme.faint })} />
      <VirtualList
        count={rows.length}
        cursor={reader.anchor}
        width={width}
        height={height - 1}
        render={(index, inner) => (
          <Line
            width={inner}
            bg={index === reader.at ? theme.cursor : undefined}
            segs={cells(rows[index]!, { bold: index === reader.at })}
            onHover={(over) => reader.point(over ? index : null)}
          />
        )}
      />
    </box>
  )
}
