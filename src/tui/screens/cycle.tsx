import { updateCycle } from "../../core/actions/cycles.ts"
import { breakdown, cycleBurnup, type CycleBurnup, type Dimension } from "../../core/insights.ts"
import { categoryOf, cycleIssues, cycleName, cyclePhase, teamCycles } from "../../core/model.ts"
import { DEFAULT_DISPLAY } from "../../core/query.ts"
import type { Cycle, Issue } from "../../core/schema.ts"
import { daysBetween, formatDate, plural } from "../../core/util.ts"
import { BurnChart } from "../charts/burn-chart.tsx"
import { DIMENSION_NAMES, facetIcon } from "../charts/facets.ts"
import { cyclePace, paceMark, type Pace } from "../charts/pace.ts"
import { formatValue } from "../charts/plot.ts"
import { SizeProvider, useMemory, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { IssueBrowser } from "../issues/browser.tsx"
import { useCommands } from "../keys.tsx"
import { Prompt } from "../kit/dialog.tsx"
import { progressSegs } from "../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"

/** The band with the chart needs this many rows of content, which a terminal with 24 rows has. */
const BAND_MIN_HEIGHT = 22
const SPLITS = ["assignee", "label", "priority", "project"] as const satisfies Dimension[]
const DISPLAY = { completed: "all", props: DEFAULT_DISPLAY.props.filter((prop) => prop !== "cycle") } as const

export function CycleScreen({ cycleId }: { cycleId: string }) {
  const cycle = useWorkspace().get("cycles", cycleId)
  return cycle ? <CycleView cycle={cycle} /> : <Empty title="This cycle is gone" text="It was deleted." />
}

function CycleView({ cycle }: { cycle: Cycle }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const now = useNow()
  const { height } = useSize()
  const [showBand, setShowBand] = useMemory("cycle.band", true)
  const [split, setSplit] = useMemory<(typeof SPLITS)[number]>("cycle.split", "assignee")
  const [reading, setReading] = useMemory("cycle.reading", false)
  const [table, setTable] = useMemory("cycle.table", false)

  const team = ws.get("teams", cycle.teamId)!
  const cycles = teamCycles(ws, team.id)
  const at = cycles.findIndex((entry) => entry.id === cycle.id)
  const phase = cyclePhase(cycle, today)
  const data = cycleBurnup(ws, cycle, now, "points")
  const pace = cyclePace(cycle, data, today)
  const fits = height - 1 >= BAND_MIN_HEIGHT
  const band = fits && showBand
  const focused = band && reading
  const go = (to: Cycle | undefined) => to && ui.replace({ name: "cycle", cycleId: to.id })

  useCommands(
    [
      {
        id: "cycle.next",
        title: "Next cycle",
        keys: ["]"],
        hint: "next",
        group: "Cycle",
        when: at < cycles.length - 1,
        run: () => go(cycles[at + 1]),
      },
      {
        id: "cycle.previous",
        title: "Previous cycle",
        keys: ["["],
        group: "Cycle",
        when: at > 0,
        run: () => go(cycles[at - 1]),
      },
      {
        id: "cycle.all",
        title: `All cycles of ${team.name}`,
        group: "Cycle",
        run: () => ui.go({ name: "cycles", teamId: team.id }),
      },
      {
        id: "cycle.rename",
        title: "Rename the cycle",
        keys: ["shift+n"],
        group: "Cycle",
        run: () =>
          ui.open(
            <Prompt
              title={`Rename ${cycleName(cycle)}`}
              initial={cycle.name ?? ""}
              placeholder={`Cycle ${cycle.number}`}
              onSubmit={(name) => ui.perform(() => updateCycle(ws, cycle.id, { name: name || null }))}
            />,
          ),
      },
      {
        id: "cycle.band",
        title: showBand ? "Hide the chart" : "Show the chart",
        keys: ["i"],
        ...(showBand ? {} : { hint: "chart" }),
        group: "Cycle",
        when: fits,
        run: () => setShowBand(!showBand),
      },
      {
        id: "cycle.split",
        title: "Change the breakdown",
        keys: ["shift+i"],
        group: "Cycle",
        when: band,
        run: () => setSplit(SPLITS[(SPLITS.indexOf(split) + 1) % SPLITS.length]!),
      },
    ],
    { priority: 2 },
  )
  // The list keeps its own keys until the user steps into the chart.
  useCommands(
    [
      {
        id: "cycle.read",
        title: focused ? "Back to the issues" : "Read the chart",
        keys: focused ? ["tab", "escape"] : ["tab"],
        hint: focused ? "issues" : "chart",
        group: "Cycle",
        when: band,
        run: () => setReading(!reading),
      },
      {
        id: "cycle.table",
        title: table ? "Show the chart as a chart" : "Show the chart as a table",
        keys: ["t"],
        hint: table ? "chart" : "table",
        group: "Cycle",
        when: focused,
        run: () => setTable(!table),
      },
    ],
    { priority: 2 },
  )

  const { width } = useSize()
  const days = daysBetween(today, cycle.endDate) + 1
  const bandHeight = Math.max(7, Math.round((height - 1) / 3))
  const topRows = band ? bandHeight + 1 : 1
  return (
    <Screen
      title={[
        { text: "■ ", fg: theme.hues[team.hue] },
        { text: `${team.name}  `, fg: theme.soft, drop: 2, onClick: () => ui.go({ name: "cycles", teamId: team.id }) },
        { text: cycleName(cycle), bold: true },
        {
          text: `   ${formatDate(cycle.startDate, today)} to ${formatDate(cycle.endDate, today)}`,
          fg: theme.soft,
          drop: 1,
        },
      ]}
      meta={[
        {
          text: phase === "current" ? `${plural(days, "day")} left` : phase === "past" ? "Finished" : "Upcoming",
          fg: theme.soft,
        },
      ]}
    >
      {band ? (
        <>
          <Band {...{ data, cycle, pace, split, focused, table }} width={width} height={bandHeight} />
          <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
        </>
      ) : (
        <Line width={width} segs={[{ text: " " }, paceMark(theme, pace.tone), { text: ` ${pace.text}` }]} />
      )}
      <SizeProvider value={{ width, height: height - 1 - topRows }}>
        <IssueBrowser
          id={`cycle.${cycle.id}`}
          base={(issue) => issue.cycleId === cycle.id}
          teamId={team.id}
          display={DISPLAY}
          defaults={{ cycleId: cycle.id }}
          empty={{ title: "Nothing planned yet", text: `Issues in ${cycleName(cycle)} show up here.` }}
        />
      </SizeProvider>
    </Screen>
  )
}

interface BandProps {
  data: CycleBurnup
  cycle: Cycle
  pace: Pace
  split: (typeof SPLITS)[number]
  focused: boolean
  table: boolean
  width: number
  height: number
}

/** The chart, and next to it what it means. */
function Band({ data, cycle, pace, split, focused, table, width, height }: BandProps) {
  const theme = useTheme()
  const side = Math.min(52, Math.floor(width * 0.4))
  return (
    <box flexDirection="row" width={width} height={height}>
      <box
        border={["left"]}
        borderStyle="heavy"
        borderColor={focused ? theme.accent : theme.bg}
        paddingLeft={1}
        height={height}
      >
        <BurnChart data={data} width={width - side - 4} height={height} focused={focused} table={table} />
      </box>
      <box border={["left"]} borderColor={theme.line} marginLeft={1} paddingLeft={1} width={side + 1} height={height}>
        <Summary {...{ data, cycle, pace, split, height }} width={side - 2} />
      </box>
    </box>
  )
}

type SummaryProps = Omit<BandProps, "focused" | "table">

function Summary({ data, cycle, pace, split, width, height }: SummaryProps) {
  const ws = useWorkspace()
  const theme = useTheme()
  const last = data.scope.findLastIndex((value) => value !== null)
  const issues = cycleIssues(ws, cycle.id).filter((issue: Issue) => categoryOf(ws, issue) !== "canceled")
  const planned = data.scope[last] ?? issues.reduce((sum, issue) => sum + (issue.estimate ?? 1), 0)
  const fact = (name: string, value: number | null | undefined, drop: number): Segs =>
    value === null || value === undefined
      ? []
      : [
          { text: `${name} `, fg: theme.faint, drop },
          { text: `${formatValue(value)}   `, bold: true, drop },
        ]
  const sentence = wrapText(pace.text, width - 2, 2)
  const above = sentence.length + 2 + (height > 9 ? 1 : 0)
  const rows = breakdown(ws, issues, split, "category", "points")
  const room = Math.max(0, height - above)
  const shown = rows.length > room ? rows.slice(0, room - 1) : rows
  const number = Math.max(...rows.map((row) => formatValue(row.total).length), 1)
  return (
    <>
      {sentence.map((text, i) => (
        <Line
          key={i}
          width={width}
          segs={[i === 0 ? paceMark(theme, pace.tone) : { text: " " }, { text: ` ${text}`, bold: true }]}
        />
      ))}
      <Line
        width={width}
        segs={[
          ...fact("Scope", planned, 1),
          ...fact("Done", data.done[last], 2),
          ...(last < data.days.length - 1 ? fact("Projected", data.projected && Math.round(data.projected), 3) : []),
        ]}
      />
      {height > 9 && <Line width={width} segs={[]} />}
      <Line
        width={width}
        segs={[
          { text: `${last < 0 ? "Planned" : "Done"} by ${DIMENSION_NAMES[split]}`, fg: theme.soft, grow: true },
          { text: "shift+i", fg: theme.faint, drop: 1 },
        ]}
      />
      {shown.map((row) => {
        const amount = (category: string) => row.segments.find((segment) => segment.key === category)?.value ?? 0
        const progress = { total: row.total, done: amount("completed"), started: amount("started"), issues: 0 }
        return (
          <Line
            key={row.key}
            width={width}
            segs={[
              facetIcon(ws, theme, split, row),
              { text: ` ${row.name}`, grow: true, fg: row.key === "none" ? theme.faint : theme.text },
              { text: " " },
              ...progressSegs(theme, progress, width < 36 ? 6 : 10),
              { text: formatValue(progress.done), width: number + 1, align: "right", bold: true },
              { text: ` / ${formatValue(row.total).padStart(number)}`, fg: theme.faint },
            ]}
          />
        )
      })}
      {shown.length < rows.length && (
        <Line width={width} segs={[{ text: `   and ${rows.length - shown.length} more`, fg: theme.faint }]} />
      )}
    </>
  )
}
