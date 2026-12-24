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
import { clamp, daysBetween, formatDate, parseDate, plural } from "../../core/util.ts"
import { ColumnChart } from "../charts/column-chart.tsx"
import { cyclePace, paceMark } from "../charts/pace.ts"
import { formatValue } from "../charts/plot.ts"
import { useClose, useMemory, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "../kit/dialog.tsx"
import { progressSegs } from "../kit/glyphs.ts"
import { Line, textWidth } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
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
  const cycles = teamCycles(ws, teamId).toReversed()
  const rows = PHASES.flatMap(({ phase, name }): Row[] => {
    const group = cycles.filter((cycle) => cyclePhase(cycle, today) === phase)
    if (group.length === 0) return []
    return [
      { kind: "heading", phase, name, count: group.length },
      ...group.map((cycle): Row => ({ kind: "cycle", cycle })),
    ]
  })
  const listed = rows.flatMap((row) => (row.kind === "cycle" ? [row.cycle] : []))
  const [chosen, setChosen] = useMemory(`cycles.${teamId}.cursor`, listed[0]?.id ?? "")
  const [table, setTable] = useMemory("cycles.table", false)
  const at = Math.max(
    0,
    listed.findIndex((cycle) => cycle.id === chosen),
  )
  const current = listed[at]
  const point = (index: number) => {
    const next = listed[clamp(index, 0, listed.length - 1)]
    if (next) setChosen(next.id)
  }
  const open = (cycle: Cycle) => ui.go({ name: "cycle", cycleId: cycle.id })

  const charted = height - 1 >= CHART_MIN_HEIGHT
  const page = Math.max(1, Math.floor(height / 2))
  useCommands(
    [
      { id: "cycles.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => point(at + 1) },
      { id: "cycles.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => point(at - 1) },
      {
        id: "cycles.page-down",
        title: "Half a page down",
        keys: ["ctrl+d", "pagedown"],
        hidden: true,
        run: () => point(at + page),
      },
      {
        id: "cycles.page-up",
        title: "Half a page up",
        keys: ["ctrl+u", "pageup"],
        hidden: true,
        run: () => point(at - page),
      },
      { id: "cycles.top", title: "First", keys: ["home", "g g"], hidden: true, run: () => point(0) },
      { id: "cycles.bottom", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => point(Infinity) },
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
        onClick={() => setChosen(cycle.id)}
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
                    { text: ` ${row.name}`, bold: true },
                    { text: `  ${row.count}  `, fg: theme.faint },
                    { text: "─", grow: true, fill: true, fg: theme.line },
                    ...(row.phase === "current" && pace
                      ? [{ text: " " }, paceMark(theme, pace.tone), { text: ` ${pace.text}` }]
                      : []),
                    { text: " " },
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

const FIELDS = ["name", "startDate", "endDate"] as const

function EditCycle({ cycle }: { cycle: Cycle }) {
  const { ws, ui } = useServices()
  const today = useToday()
  const theme = useTheme()
  const close = useClose()
  const [form, setForm] = useState({ name: cycle.name ?? "", startDate: cycle.startDate, endDate: cycle.endDate })
  const [focus, setFocus] = useState(0)
  const dates = { startDate: parseDate(form.startDate, today), endDate: parseDate(form.endDate, today) }
  const step = (by: number) => setFocus((focus + by + FIELDS.length) % FIELDS.length)
  const save = () => {
    const { startDate, endDate } = dates
    if (!startDate || !endDate) return ui.toast("Type a date such as 2027-01-12, jan 12 or fri", { tone: "danger" })
    if (ui.perform(() => updateCycle(ws, cycle.id, { name: form.name.trim() || null, startDate, endDate }))) close()
  }
  useCommands(
    [
      { id: "form.next", title: "Next field", keys: ["tab", "down"], hidden: true, run: () => step(1) },
      { id: "form.previous", title: "Previous field", keys: ["shift+tab", "up"], hidden: true, run: () => step(-1) },
      { id: "form.save", title: "Save", keys: ["ctrl+s", "return"], hidden: true, run: save },
    ],
    { typing: true },
  )
  const labels = { name: "Name", startDate: "First day", endDate: "Last day" }
  return (
    <Dialog
      title={`Edit ${cycleName(cycle)}`}
      width={60}
      height={3}
      hints={[
        ["enter", "save"],
        ["tab", "next field"],
        ["esc", "cancel"],
      ]}
    >
      {FIELDS.map((field, i) => {
        const date = field === "name" ? undefined : dates[field]
        return (
          <box key={field} flexDirection="row" height={1}>
            <Line width={12} segs={[{ text: labels[field], fg: i === focus ? theme.text : theme.faint }]} />
            <Field
              value={form[field]}
              onChange={(value) => setForm((old) => ({ ...old, [field]: value }))}
              placeholder={field === "name" ? `Cycle ${cycle.number}` : "2027-01-12, jan 12, fri"}
              width={26}
              focused={i === focus}
              onFocus={() => setFocus(i)}
            />
            {date !== undefined && (
              <Line
                width={16}
                segs={[
                  date === null
                    ? { text: "not a date", fg: theme.danger }
                    : { text: formatDate(date, today), fg: theme.faint },
                ]}
              />
            )}
          </box>
        )
      })}
    </Dialog>
  )
}
