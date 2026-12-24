import { useMemo, useState } from "react"
import { updateCycle } from "../../core/actions/cycles.ts"
import { cycleBurnup, velocity } from "../../core/insights.ts"
import {
  currentCycle,
  cycleIssues,
  cycleName,
  cyclePhase,
  progressOf,
  teamCycles,
  type CyclePhase,
} from "../../core/model.ts"
import type { Cycle } from "../../core/schema.ts"
import { daysBetween, formatDate, parseDate, plural } from "../../core/util.ts"
import { ColumnChart } from "../charts/column-chart.tsx"
import { cyclePace, paceMark } from "../charts/pace.ts"
import { formatValue } from "../charts/plot.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import { Form } from "../kit/form.tsx"
import { progressSegs } from "../kit/glyphs.ts"
import { Line, textWidth } from "../kit/line.tsx"
import { Empty, Screen, headingSegs } from "../kit/screen.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"

const PHASES: { phase: CyclePhase; name: string }[] = [
  { phase: "current", name: "Current" },
  { phase: "upcoming", name: "Upcoming" },
  { phase: "past", name: "Finished" },
]
/** Finished cycles in the chart and in its average. */
const CHART_CYCLES = 12
/** With fewer rows the list gets all the room. */
const CHART_MIN_HEIGHT = 20

type Row = { kind: "heading"; phase: CyclePhase; name: string; count: number } | { kind: "cycle"; cycle: Cycle }

export function CyclesScreen({ teamId }: { teamId: string }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const now = useNow()
  const { width, height } = useSize()
  const team = ws.get("teams", teamId)!
  const cycles = teamCycles(ws, teamId)
  const rows = PHASES.flatMap(({ phase, name }): Row[] => {
    const group = cycles.filter((cycle) => cyclePhase(cycle, today) === phase)
    // The nearest first: what comes next, and what was finished last.
    if (phase === "past") group.reverse()
    if (group.length === 0) return []
    return [
      { kind: "heading", phase, name, count: group.length },
      ...group.map((cycle): Row => ({ kind: "cycle", cycle })),
    ]
  })
  const listed = rows.flatMap((row) => (row.kind === "cycle" ? [row.cycle] : []))
  const [table, setTable] = useMemory("cycles.table", false)
  const cursor = useCursor(
    listed.map((cycle) => cycle.id),
    useMemory(`cycles.${teamId}.cursor`, START),
  )
  const current = ws.get("cycles", cursor.id)
  const open = (cycle: Cycle) => ui.go({ name: "cycle", cycleId: cycle.id })

  const charted = height - 1 >= CHART_MIN_HEIGHT
  useCommands(
    [
      {
        id: "cycles.open",
        title: "Open the cycle",
        keys: ["return"],
        hint: "open",
        group: "Cycles",
        when: current !== undefined,
        run: () => open(current!),
      },
      {
        id: "cycles.edit",
        title: "Edit name and dates",
        keys: ["e"],
        hint: "edit",
        group: "Cycles",
        when: current !== undefined,
        run: () => ui.open(<EditCycle cycle={current!} />),
      },
      {
        id: "cycles.table",
        title: table ? "Show the chart as a chart" : "Show the chart as a table",
        keys: ["t"],
        hint: table ? "chart" : "table",
        group: "Cycles",
        when: charted,
        run: () => setTable(!table),
      },
    ],
    { priority: 1 },
  )

  const speeds = velocity(ws, teamId, now, cycles.length)
  const finished = speeds.filter(({ cycle }) => cyclePhase(cycle, today) === "past").slice(-CHART_CYCLES)
  const average = finished.reduce((sum, speed) => sum + speed.done, 0) / Math.max(1, finished.length)
  const chartHeight = charted ? Math.max(8, Math.round((height - 1) / 3)) : 0
  // The work that a finished cycle held on its last day. Unfinished issues have moved on since.
  const held = useMemo(
    () => new Map(finished.map(({ cycle }) => [cycle.id, cycleBurnup(ws, cycle, now, "points").scope.at(-1)!])),
    [ws, ws.version, teamId, today],
  )

  const datesOf = (cycle: Cycle) => `${formatDate(cycle.startDate, today)} to ${formatDate(cycle.endDate, today)}`
  const names = Math.max(8, ...cycles.map((cycle) => Math.min(24, textWidth(cycleName(cycle))))) + 2
  const dates = Math.max(0, ...cycles.map((cycle) => textWidth(datesOf(cycle)))) + 2
  const roomy = width >= names + dates + 58
  const bar = roomy ? 16 : 12

  const cycleRow = (cycle: Cycle, inner: number) => {
    const on = cycle.id === current?.id
    const phase = cyclePhase(cycle, today)
    const speed = speeds.find((entry) => entry.cycle.id === cycle.id)
    const progress = progressOf(ws, cycleIssues(ws, cycle.id))
    const before = held.get(cycle.id)
    const total = before ?? progress.total
    return (
      <Line
        width={inner}
        bg={on ? theme.cursor : undefined}
        onClick={() => cursor.point(cycle.id)}
        onDoubleClick={() => open(cycle)}
        segs={[
          { text: on ? " ▸ " : "   ", fg: theme.accent },
          { text: cycleName(cycle), width: names, bold: on },
          { text: datesOf(cycle), fg: theme.soft, width: dates },
          ...progressSegs(theme, { ...progress, total }, bar),
          { text: formatValue(speed?.planned ?? progress.total), width: 9, align: "right", fg: theme.soft },
          { text: formatValue(total), width: 8, align: "right", fg: theme.soft },
          speed
            ? { text: formatValue(speed.done), width: 7, align: "right", bold: true }
            : { text: "·", width: 7, align: "right", fg: theme.faint },
          phase === "upcoming" &&
            roomy && { text: `   in ${plural(daysBetween(today, cycle.startDate), "day")}`, fg: theme.faint },
        ]}
      />
    )
  }
  const running = currentCycle(ws, teamId, today)
  const pace = running && cyclePace(running, cycleBurnup(ws, running, now, "points"), today)

  return (
    <Screen
      title={[
        { text: "■ ", fg: theme.hues[team.hue] },
        { text: team.name, fg: theme.soft },
        { text: "  Cycles", bold: true },
      ]}
      meta={[{ text: `${plural(team.cycleWeeks, "week")} each`, fg: theme.soft }]}
    >
      {cycles.length === 0 ? (
        <Empty title="No cycles yet" text={`${team.name} does not plan its work in cycles.`} />
      ) : (
        <>
          {charted && (
            <>
              <box paddingLeft={1} width={width} height={chartHeight}>
                <ColumnChart
                  width={width - 2}
                  height={chartHeight}
                  focused
                  table={table}
                  noun="Cycle"
                  average={average}
                  series={[
                    { name: "Planned", color: theme.ramp[0]! },
                    { name: "Done", color: theme.accent },
                  ]}
                  points={speeds.slice(-CHART_CYCLES - 1).map(({ cycle, planned, done }) => ({
                    label: cyclePhase(cycle, today) === "current" ? "now" : String(cycle.number),
                    title: cycleName(cycle),
                    values: [planned, done],
                  }))}
                />
              </box>
              <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
            </>
          )}
          <Line
            width={width}
            segs={[
              { text: "", width: names + 3 },
              { text: "Dates", width: dates, fg: theme.faint },
              { text: "Progress", width: bar, fg: theme.faint },
              { text: "Planned", width: 9, align: "right", fg: theme.faint },
              { text: "Total", width: 8, align: "right", fg: theme.faint },
              { text: "Done", width: 7, align: "right", fg: theme.faint },
            ]}
          />
          <VirtualList
            count={rows.length}
            cursor={rows.findIndex((row) => row.kind === "cycle" && row.cycle.id === current?.id)}
            width={width}
            height={height - 2 - (charted ? chartHeight + 1 : 0)}
            render={(index, inner) => {
              const row = rows[index]!
              return row.kind === "cycle" ? (
                cycleRow(row.cycle, inner)
              ) : (
                <Line
                  width={inner}
                  segs={[
                    { text: " " },
                    ...headingSegs(theme, row.name, row.count),
                    ...(row.phase === "current" && pace
                      ? [paceMark(theme, pace.tone), { text: ` ${pace.text} ` }]
                      : []),
                  ]}
                />
              )
            }}
          />
        </>
      )}
    </Screen>
  )
}

function EditCycle({ cycle }: { cycle: Cycle }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const [name, setName] = useState(cycle.name ?? "")
  const [startText, setStartText] = useState(cycle.startDate)
  const [endText, setEndText] = useState(cycle.endDate)
  const startDate = parseDate(startText, today)
  const endDate = parseDate(endText, today)
  const dateField = (label: string, value: string, date: string | null, onChange: (value: string) => void) => ({
    label,
    value,
    onChange,
    placeholder: "2027-01-12, jan 12, fri",
    problem: !date && "Type a date such as 2027-01-12, jan 12 or fri",
    aside: date ? { text: formatDate(date, today), fg: theme.faint } : { text: "not a date", fg: theme.danger },
  })
  return (
    <Form
      title={`Edit ${cycleName(cycle)}`}
      verb="save"
      onSave={() =>
        ui.perform(() =>
          updateCycle(ws, cycle.id, { name: name.trim() || null, startDate: startDate!, endDate: endDate! }),
        )
      }
      fields={[
        { label: "Name", value: name, onChange: setName, placeholder: `Cycle ${cycle.number}` },
        dateField("First day", startText, startDate, setStartText),
        dateField("Last day", endText, endDate, setEndText),
      ]}
    />
  )
}
