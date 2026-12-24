import { useTheme } from "../context.tsx"
import { useProgress } from "../kit/motion.ts"
import { ChartTable, Legend, PlotArea, axisWidth, paintAxis, useReader, type ChartProps } from "./parts.tsx"
import { Dots, Plot, fitLabels, formatValue, niceScale } from "./plot.ts"

export interface ColumnPoint {
  /** Under the axis. */
  label: string
  /** Next to the exact values. */
  title: string
  /** One value per series. */
  values: number[]
}

interface ColumnChartProps extends ChartProps {
  points: ColumnPoint[]
  /** The first series stands behind the story and the last one carries it. */
  series: readonly { name: string; color: string }[]
  /** A line across the chart. */
  average?: number
  /** Heads the first column of the table. */
  noun: string
}

const MAX_COLUMN = 3

/** Where the columns go: `group` cells for every point, of which each series takes `column`. */
export function columnLayout(points: number, series: number, width: number) {
  const shown = Math.min(points, Math.max(1, Math.floor(width / (series + 1))))
  const group = Math.max(1, Math.floor(width / Math.max(1, shown)))
  const column = Math.max(1, Math.min(MAX_COLUMN, Math.floor((group - 1) / series)))
  return { shown, group, column }
}

/** Columns over time, side by side for every series. Points that do not fit drop out at the old end. */
export function ColumnChart(props: ColumnChartProps) {
  const { points, series, average, noun, width, height, focused = false, table = false } = props
  const theme = useTheme()
  const grow = useProgress(250)
  const rows = Math.max(1, height - 2)
  const scale = niceScale(Math.max(0, ...points.flatMap((point) => point.values)), rows)
  const left = axisWidth(scale)
  const inner = Math.max(1, width - left)
  const { shown, group, column } = columnLayout(points.length, series.length, inner)
  const visible = table ? points : points.slice(points.length - shown)
  const reader = useReader(visible.length, visible.length - 1, focused)
  if (table)
    return (
      <ChartTable
        width={width}
        height={height}
        reader={reader}
        columns={[noun, ...series.map((entry) => entry.name)]}
        rows={points.map((point) => [point.title, ...point.values.map(formatValue)])}
      />
    )

  const { at } = reader
  const point = at === null ? undefined : visible[at]
  // The label of the point being read always shows, and otherwise the latest one.
  const pinned = at ?? visible.length - 1
  const labelOf = (i: number) => ({ x: i * group, text: visible[i]!.label })
  const labels = fitLabels(
    visible.map((_, i) => labelOf(i)),
    inner,
    visible.length > 0 ? labelOf(pinned) : undefined,
  )
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      <Legend
        width={width}
        title={point?.title}
        keys={[
          ...series
            .map(({ name, color }, i) => ({
              mark: "■",
              color,
              name,
              ...(point ? { value: formatValue(point.values[i]!) } : {}),
            }))
            .toReversed(),
          ...(average === undefined
            ? []
            : [{ mark: "┄", color: theme.text, name: "Average", value: formatValue(average) }]),
        ]}
      />
      <PlotArea
        width={width}
        height={height - 1}
        onPoint={(cell) => {
          const index = cell ? Math.floor((cell.x - left) / group) : -1
          reader.point(index >= 0 && index < visible.length ? index : null)
        }}
        draw={(painter) => {
          const plot = new Plot(inner, rows, scale.top)
          visible.forEach(({ values }, i) =>
            values.forEach((value, j) =>
              plot.column(i * group + j * column, column, value * grow, series[j]!.color, 1),
            ),
          )
          if (average !== undefined) {
            const dots = new Dots(inner, rows)
            const y = plot.dotRow(average)
            const end = (visible.length * group - 1) * 2
            dots.line(
              [
                [0, y],
                [end, y],
              ],
              { color: theme.text, rank: 0, every: 2 },
            )
            plot.overlay(dots)
          }
          paintAxis(painter, theme, plot, scale, left, 0)
          plot.paint(painter, left, 0)
          if (at !== null) painter.fill(left + at * group, rows, group, 1, theme.cursor)
          for (const { x, text } of labels)
            painter.text(left + x, rows, text, at !== null && x === at * group ? theme.accent : theme.faint)
        }}
      />
    </box>
  )
}
