import { addDays, daysBetween, formatDate, plural } from "../../core/util.ts"
import { useTheme } from "../context.tsx"
import { Line } from "../kit/line.tsx"
import { useProgress } from "../kit/motion.ts"
import { ChartTable, PlotArea, useReader, weekday, type ChartProps } from "./parts.tsx"
import { fitLabels, formatValue } from "./plot.ts"

interface HeatMapProps extends ChartProps {
  /** Whole weeks from Monday to Sunday, oldest first. */
  days: readonly { date: string; count: number }[]
  /** Later days stay empty. */
  today: string
}

/** The rows a heat map needs: a line of text, the months and seven days. */
export const HEAT_MAP_HEIGHT = 9
const DAY_LABELS = 4

/** The step of the color ramp for a count: 0 for nothing, then 1 to `steps`. */
export function heatLevel(count: number, max: number, steps: number): number {
  return count <= 0 ? 0 : Math.min(steps, Math.ceil((count / max) * steps))
}

/** Activity as a calendar: one column per week and one row per weekday. Old weeks that do not fit drop out. */
export function HeatMap({ days, today, width, height, focused = false, table = false }: HeatMapProps) {
  const theme = useTheme()
  const grow = useProgress(250)
  const total = days.length / 7
  const cell = Math.max(2, Math.min(5, Math.floor((width - DAY_LABELS) / Math.max(1, total))))
  const weeks = Math.min(total, Math.max(1, Math.floor((width - DAY_LABELS) / cell)))
  const shown = days.slice((total - weeks) * 7)
  const first = shown[0]?.date ?? today
  const past = shown.filter((day) => day.date <= today)
  const reader = useReader(past.length, past.length - 1, focused)
  if (table)
    return (
      <ChartTable
        width={width}
        height={height}
        reader={reader}
        columns={["Day", "Changes"]}
        rows={past.map(({ date, count }) => [
          `${weekday(date, "short")} ${formatDate(date, today)}`,
          formatValue(count),
        ])}
      />
    )

  const max = Math.max(1, ...past.map((day) => day.count))
  const sum = past.reduce((all, day) => all + day.count, 0)
  const { at } = reader
  const day = at === null ? undefined : past[at]
  const color = (level: number) => (level === 0 ? theme.line : theme.ramp[level - 1]!)
  // A month is named at the first week that starts in it.
  const months = fitLabels(
    Array.from({ length: weeks }, (_, i) => ({ x: i * cell, date: addDays(first, i * 7) }))
      .filter(({ date }, i) => i === 0 || Number(date.slice(8)) <= 7)
      .map(({ x, date }) => ({ x, text: formatDate(date, date).slice(0, 3) })),
    weeks * cell,
  )
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      <Line
        width={width}
        segs={[
          ...(day
            ? [
                { text: `${weekday(day.date, "long")}, ${formatDate(day.date, today)}   `, bold: true },
                { text: plural(day.count, "change"), fg: theme.soft },
              ]
            : [{ text: `${plural(sum, "change")} in ${plural(weeks, "week")}`, fg: theme.soft }]),
          { text: "", grow: true },
          { text: "less ", fg: theme.faint, drop: 1 },
          ...[0, 1, 2, 3, 4, 5].map((level) => ({ text: "▆▆", fg: color(level), drop: 1 })),
          { text: " more", fg: theme.faint, drop: 1 },
        ]}
      />
      <PlotArea
        width={width}
        height={height - 1}
        onPoint={(point) => {
          const week = point ? Math.floor((point.x - DAY_LABELS) / cell) : -1
          const row = point ? point.y - 1 : -1
          const index = week * 7 + row
          reader.point(week >= 0 && row >= 0 && row < 7 && index < past.length ? index : null)
        }}
        draw={(painter) => {
          for (const { x, text } of months) painter.text(DAY_LABELS + x, 0, text, theme.faint)
          for (const row of [0, 2, 4, 6]) painter.text(0, row + 1, weekday(addDays(first, row), "short"), theme.faint)
          for (const { date, count } of past) {
            const index = daysBetween(first, date)
            const week = Math.floor(index / 7)
            // The calendar fills up from the oldest week while it appears.
            if (week > grow * weeks) break
            const x = DAY_LABELS + week * cell
            const y = (index % 7) + 1
            const on = date === day?.date
            painter.text(
              x,
              y,
              (on ? "█" : "▆").repeat(Math.max(1, cell - 1)),
              on ? theme.text : color(heatLevel(count, max, theme.ramp.length)),
            )
          }
        }}
      />
    </box>
  )
}
