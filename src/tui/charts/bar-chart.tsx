import { clamp } from "../../core/util.ts"
import { useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Line, textWidth, type Seg } from "../kit/line.tsx"
import { useProgress } from "../kit/motion.ts"
import { VirtualList } from "../kit/virtual-list.tsx"
import { ChartTable, Legend, useReader, type ChartProps } from "./parts.tsx"
import { barSegs, formatValue } from "./plot.ts"

export interface Bar {
  key: string
  name: string
  /** Two cells wide. Either every bar has one or none. */
  icon?: Seg
  total: number
  /** One value per series. */
  values: number[]
  /** A short remark after the value, such as "2 overdue". */
  note?: Seg
}

interface BarChartProps extends ChartProps {
  bars: Bar[]
  /** The parts of every bar. One series needs no legend. */
  series: readonly { name: string; color: string }[]
  /** Heads the first column of the table. */
  noun: string
  /** What happens when the user chooses a bar. */
  onOpen?: (bar: Bar) => void
}

/** Ranked bars with their value at the end. Every bar can be split into the same series. */
export function BarChart({ bars, series, noun, onOpen, width, height, focused = false, table = false }: BarChartProps) {
  const theme = useTheme()
  const grow = useProgress(250)
  const reader = useReader(bars.length, 0, focused)
  const { at } = reader
  const current = at === null ? undefined : bars[at]
  useCommands(
    [
      {
        id: "chart.open",
        title: "Show the issues behind this bar",
        keys: ["return"],
        hint: "open",
        group: "Chart",
        when: focused && onOpen !== undefined && current !== undefined,
        run: () => onOpen!(current!),
      },
    ],
    { priority: 3 },
  )
  if (bars.length === 0) return <Line width={width} segs={[{ text: "Nothing to show here", fg: theme.faint }]} />
  const split = series.length > 1
  if (table)
    return (
      <ChartTable
        width={width}
        height={height}
        reader={reader}
        columns={[noun, "Total", ...(split ? series.map((entry) => entry.name) : [])]}
        rows={bars.map((bar) => [bar.name, formatValue(bar.total), ...(split ? bar.values.map(formatValue) : [])])}
      />
    )

  const max = Math.max(0, ...bars.map((bar) => bar.total))
  const names = clamp(Math.max(0, ...bars.map((bar) => textWidth(bar.name))), 4, Math.floor(width * 0.32))
  const icons = bars[0]?.icon ? 3 : 0
  const numbers = Math.max(1, ...bars.map((bar) => textWidth(formatValue(bar.total))))
  const notes = Math.max(0, ...bars.map((bar) => (bar.note ? textWidth(bar.note.text) + 2 : 0)))
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      {split && (
        <Legend
          width={width}
          title={current?.name}
          keys={series.map(({ name, color }, i) => ({
            mark: "■",
            color,
            name,
            ...(current ? { value: formatValue(current.values[i]!) } : {}),
          }))}
        />
      )}
      <VirtualList
        count={bars.length}
        cursor={reader.anchor}
        width={width}
        height={split ? height - 1 : height}
        render={(index, inner) => {
          const bar = bars[index]!
          const on = index === at
          const room = Math.max(1, inner - icons - names - numbers - notes - 3)
          return (
            <Line
              width={inner}
              bg={on ? theme.cursor : undefined}
              onClick={onOpen && (() => onOpen(bar))}
              onHover={(over) => reader.point(over ? index : null)}
              segs={[
                bar.icon && { ...bar.icon, width: 2 },
                bar.icon && { text: " " },
                { text: bar.name, width: names, bold: on, fg: bar.key === "none" ? theme.faint : theme.text },
                { text: "  " },
                ...barSegs(
                  bar.values.map((value, i) => ({ value: value * grow, color: series[i]!.color })),
                  max,
                  room,
                ),
                { text: ` ${formatValue(bar.total)}`, bold: on, fg: theme.text },
                bar.note && { ...bar.note, text: `  ${bar.note.text}` },
              ]}
            />
          )
        }}
      />
    </box>
  )
}
