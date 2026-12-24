import { percentiles } from "../../core/insights.ts"
import { plural } from "../../core/util.ts"
import { useTheme } from "../context.tsx"
import { Line } from "../kit/line.tsx"
import { useProgress } from "../kit/motion.ts"
import { ChartTable, PlotArea, axisWidth, paintAxis, useReader, type ChartProps } from "./parts.tsx"
import { Plot, fitLabels, formatValue, niceScale } from "./plot.ts"

interface HistogramProps extends ChartProps {
  /** Durations in days. */
  days: readonly number[]
}

export interface Bins {
  /** Days per bin. */
  step: number
  /** The last bin also holds everything beyond it when `open` is true. */
  counts: number[]
  open: boolean
}

const BIN_STEPS = [0.5, 1, 2, 3, 5, 7, 14, 30, 60, 90, 180, 365]

/** Sorts durations into bins of a round size. A few very long ones share the last bin instead of squeezing the rest. */
export function binDays(days: readonly number[], maxBins: number): Bins {
  const marks = percentiles(days)
  if (!marks) return { step: 1, counts: [], open: false }
  const longest = Math.max(...days)
  const end = Math.min(longest, marks.p95 * 1.5)
  const step = BIN_STEPS.find((size) => Math.floor(end / size) < maxBins) ?? Math.ceil((end + 1) / maxBins)
  const counts = Array.from({ length: Math.floor(end / step) + 1 }, () => 0)
  for (const value of days) counts[Math.min(counts.length - 1, Math.floor(value / step))]!++
  return { step, counts, open: longest >= counts.length * step }
}

/** How long things took: the share of each duration, and the days that 50, 85 and 95 percent stay under. */
export function Histogram({ days, width, height, focused = false, table = false }: HistogramProps) {
  const theme = useTheme()
  const grow = useProgress(250)
  // The names of the marks have their own row above the plot.
  const rows = Math.max(1, height - 3)
  const bins = binDays(days, Math.max(2, Math.min(20, Math.floor((width - 6) / 3))))
  const { counts, step } = bins
  const reader = useReader(counts.length, 0, focused)
  const marks = percentiles(days)
  const scale = niceScale(Math.max(0, ...counts), rows)
  const left = axisWidth(scale)
  const inner = Math.max(1, width - left)
  const cell = Math.max(1, Math.floor(inner / Math.max(1, counts.length)))
  const range = (i: number) =>
    bins.open && i === counts.length - 1
      ? `${formatValue(i * step)} days or more`
      : `${formatValue(i * step)} to ${formatValue((i + 1) * step)} days`
  const share = (count: number) => {
    const percent = (count / days.length) * 100
    return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`
  }

  if (table)
    return (
      <ChartTable
        width={width}
        height={height}
        reader={reader}
        columns={["Time", "Issues", "Share"]}
        rows={counts.map((count, i) => [range(i), formatValue(count), share(count)])}
      />
    )
  const { at } = reader
  const round = (value: number) => formatValue(Math.round(value * 10) / 10)
  const lines = marks
    ? ([marks.p50, marks.p85, marks.p95] as const).map((value, i) => ({
        x: Math.min(counts.length * cell - 1, Math.floor((value / step) * cell)),
        text: ["50%", "85%", "95%"][i]!,
      }))
    : []
  const labels = fitLabels(
    counts.map((_, i) => ({
      x: i * cell,
      text: `${formatValue(i * step)}${bins.open && i === counts.length - 1 ? "+" : ""}`,
    })),
    inner,
  )
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      <Line
        width={width}
        segs={
          at !== null
            ? [
                { text: `${range(at)}   `, bold: true },
                { text: `${plural(counts[at]!, "issue")}, ${share(counts[at]!)}`, fg: theme.soft },
              ]
            : marks
              ? [
                  { text: "Half within ", fg: theme.soft },
                  { text: `${round(marks.p50)} days`, bold: true },
                  { text: "   85% within ", fg: theme.soft, drop: 1 },
                  { text: round(marks.p85), bold: true, drop: 1 },
                  { text: "   95% within ", fg: theme.soft, drop: 2 },
                  { text: round(marks.p95), bold: true, drop: 2 },
                ]
              : [{ text: "Nothing was finished in this time", fg: theme.faint }]
        }
      />
      <PlotArea
        width={width}
        height={height - 1}
        onPoint={(point) => {
          const index = point ? Math.floor((point.x - left) / cell) : -1
          reader.point(index >= 0 && index < counts.length ? index : null)
        }}
        draw={(painter) => {
          const plot = new Plot(inner, rows, scale.top)
          counts.forEach((count, i) =>
            plot.column(i * cell, Math.max(1, cell - 1), count * grow, i === at ? theme.accent : theme.ramp[2]!, 1),
          )
          for (const { x } of lines) plot.rule(x, "┊", theme.text, 0)
          paintAxis(painter, theme, plot, scale, left, 1)
          let free = 0
          for (const { x, text } of lines) {
            const start = Math.max(free, Math.min(x, inner - text.length))
            if (start > x) continue
            painter.text(left + start, 0, text, theme.soft)
            free = start + text.length + 1
          }
          plot.paint(painter, left, 1)
          for (const { x, text } of labels) painter.text(left + x, rows + 1, text, theme.faint)
        }}
      />
    </box>
  )
}
