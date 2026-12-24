import type { CycleBurnup, ProjectBurnup } from "../../core/insights.ts"
import { formatDate } from "../../core/util.ts"
import { useTheme } from "../context.tsx"
import { useProgress } from "../kit/motion.ts"
import { textWidth } from "../kit/line.tsx"
import { mix } from "../theme/color.ts"
import type { Theme } from "../theme/themes.ts"
import {
  ChartTable,
  Legend,
  PlotArea,
  axisWidth,
  paintAxis,
  useReader,
  weekday,
  type ChartProps,
  type LegendKey,
} from "./parts.tsx"
import { Dots, Plot, fitLabels, formatValue, niceScale, spreadRows } from "./plot.ts"

type BurnData = CycleBurnup | ProjectBurnup

interface BurnChartProps extends ChartProps {
  data: BurnData
}

/** The index of the latest day or week that has happened. -1 before the start. */
const lastKnown = (data: BurnData) => data.scope.findLastIndex((value) => value !== null)

const columnOf = (index: number, count: number, width: number) =>
  count < 2 ? 0 : Math.round((index / (count - 1)) * (width * 2 - 1))

/** Draws the areas and lines. `grow` runs from 0 to 1 while the chart appears. */
export function burnPlot(data: BurnData, theme: Theme, width: number, height: number, top: number, grow = 1): Plot {
  const plot = new Plot(width, height, top)
  const count = data.scope.length
  const known = lastKnown(data)
  const colors = burnColors(theme)

  // The areas follow the straight line between two days, cell by cell.
  const area = (values: readonly (number | null)[], draw: (x: number, value: number) => void) => {
    for (let x = 0; known >= 0 && x <= columnOf(known, count, width) >> 1; x++) {
      const at = Math.min(known, count < 2 ? 0 : ((x * 2 + 0.5) / (width * 2 - 1)) * (count - 1))
      const [from, to] = [values[Math.floor(at)]!, values[Math.ceil(at)]!]
      draw(x, (from + (to - from) * (at % 1)) * grow)
    }
  }
  area(data.started, (x, value) => plot.column(x, 1, value, colors.started, 1))
  area(data.done, (x, value) => plot.wash(x, value, colors.done, colors.wash, 4))

  const dots = new Dots(width, height)
  const point = (index: number, value: number): [number, number] => [
    columnOf(index, count, width),
    plot.dotRow(value * grow),
  ]
  const line = (values: readonly (number | null)[], ink: Parameters<Dots["line"]>[1]) =>
    dots.line(
      values.flatMap((value, i) => (value === null ? [] : [point(i, value)])),
      ink,
    )
  line(data.target, { color: colors.target, rank: 1, every: 2 })
  line(data.scope, { color: colors.scope, rank: 3 })
  if (data.projected !== null && known >= 0 && known < count - 1)
    dots.line([point(known, data.done[known]!), point(count - 1, data.projected)], {
      color: colors.projected,
      rank: 2,
      every: 3,
    })
  plot.overlay(dots)
  return plot
}

function burnColors(theme: Theme) {
  return {
    scope: theme.text,
    started: theme.ramp[0]!,
    done: theme.accent,
    wash: mix(theme.accent, theme.bg, 0.45),
    target: theme.faint,
    projected: theme.accent,
  }
}

/** Scope, started and finished work over time, with the pace that would finish it. */
export function BurnChart({ data, width, height, focused = false, table = false }: BurnChartProps) {
  const theme = useTheme()
  const grow = useProgress(250)
  const weekly = "weeks" in data
  const dates = weekly ? data.weeks : data.days
  const count = dates.length
  const known = lastKnown(data)
  // An estimate reads as a whole number.
  const projected = data.projected === null ? null : Math.round(data.projected)
  const reader = useReader(count, Math.max(0, known), focused)
  const colors = burnColors(theme)

  if (table)
    return (
      <ChartTable
        width={width}
        height={height}
        reader={reader}
        columns={[weekly ? "Week of" : "Day", "Done", "Scope", "Started", "Target"]}
        rows={dates.map((date, i) => [
          weekly ? formatDate(date, date) : `${weekday(date, "short")} ${formatDate(date, date)}`,
          ...[data.done[i]!, data.scope[i]!, data.started[i]!, data.target[i]!].map((value) =>
            value === null ? "·" : formatValue(value),
          ),
        ])}
      />
    )

  const rows = Math.max(1, height - 2)
  const scale = niceScale(Math.max(...data.target, ...data.scope.map((value) => value ?? 0)), rows)
  const left = axisWidth(scale)
  // Each line ends in a label with its latest value.
  const ends = [
    { value: data.scope[known] ?? null, mark: "─", color: colors.scope },
    { value: known < count - 1 ? projected : null, mark: "·", color: colors.projected },
    { value: data.started[known] ?? null, mark: "■", color: colors.started },
    { value: data.done[known] ?? null, mark: "■", color: colors.done },
  ].flatMap(({ value, ...end }) => (value === null ? [] : [{ ...end, value, text: formatValue(value) }]))
  const right = ends.length > 0 && width >= 30 ? Math.max(...ends.map((end) => textWidth(end.text))) + 3 : 0
  const inner = Math.max(1, width - left - right)

  const { at } = reader
  const keys = (
    [
      ["■", colors.done, "Done", data.done],
      ["─", colors.scope, "Scope", data.scope],
      ["■", colors.started, "Started", data.started],
      ["┄", colors.target, "Target", data.target],
    ] as const
  ).flatMap(([mark, color, name, values]): LegendKey[] => {
    const value = at === null ? undefined : values[at]
    return value === null || values.every((entry) => entry === null)
      ? []
      : [{ mark, color, name, ...(value === undefined ? {} : { value: formatValue(value) }) }]
  })
  if (projected !== null && known < count - 1 && (at === null || at === count - 1))
    keys.push({
      mark: "··",
      color: colors.projected,
      name: "Projected",
      ...(at === null ? {} : { value: formatValue(projected) }),
    })
  const cellOf = (index: number) => columnOf(index, count, inner) >> 1
  const labels = fitLabels(
    dates.map((date, i) => ({
      x: cellOf(i),
      text: weekly ? formatDate(date, date) : `${weekday(date, "short")} ${Number(date.slice(8))}`,
    })),
    inner,
    known >= 0 && known < count - 1 ? { x: cellOf(known), text: weekly ? "this week" : "today" } : undefined,
  )
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      <Legend
        width={width}
        title={
          at === null
            ? undefined
            : `${weekly ? "Week of" : weekday(dates[at]!, "short")} ${formatDate(dates[at]!, dates[at]!)}`
        }
        keys={keys}
      />
      <PlotArea
        width={width}
        height={height - 1}
        onPoint={(cell) => {
          const x = cell ? cell.x - left : -1
          reader.point(x < 0 || x >= inner ? null : Math.round((x / Math.max(1, inner - 1)) * (count - 1)))
        }}
        draw={(painter) => {
          const plot = burnPlot(data, theme, inner, rows, scale.top, grow)
          if (at !== null) plot.rule(cellOf(at), "│", theme.text, 5)
          if (known >= 0 && known < count - 1) plot.rule(cellOf(known), "╎", theme.faint, 0)
          paintAxis(painter, theme, plot, scale, left, 0)
          plot.paint(painter, left, 0)
          for (const { x, text } of labels)
            painter.text(left + x, rows, text, text === "today" || text === "this week" ? theme.text : theme.faint)
          if (right === 0) return
          const shown = ends.slice(-rows).toSorted((a, b) => b.value - a.value)
          const at0 = spreadRows(
            shown.map((end) => plot.dotRow(end.value) >> 2),
            rows,
          )
          shown.forEach(({ mark, color, text }, i) => {
            painter.text(left + inner + 1, at0[i]!, mark, color)
            painter.text(left + inner + 3, at0[i]!, text, theme.text)
          })
        }}
      />
    </box>
  )
}
