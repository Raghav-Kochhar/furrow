import type { ReactNode } from "react"
import {
  activityByDay,
  breakdown,
  cycleTimes,
  throughput,
  workload,
  type BreakdownRow,
  type Dimension,
  type Measure,
  type Workload,
} from "../../core/insights.ts"
import { categoryOf, liveIssues } from "../../core/model.ts"
import { DEFAULT_DISPLAY } from "../../core/query.ts"
import { STATUS_CATEGORIES, type Display, type FilterRule, type StatusCategory } from "../../core/schema.ts"
import { clamp, formatDate, weekStart } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { BarChart, type Bar } from "../charts/bar-chart.tsx"
import { ColumnChart } from "../charts/column-chart.tsx"
import { DIMENSION_NAMES, facetIcon } from "../charts/facets.ts"
import { HEAT_MAP_HEIGHT, HeatMap } from "../charts/heat-map.tsx"
import { Histogram } from "../charts/histogram.tsx"
import { useReader } from "../charts/parts.tsx"
import { TILE_HEIGHT, Tile } from "../charts/tile.tsx"
import { SizeProvider, useMemory, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { avatarSeg } from "../kit/glyphs.ts"
import { Line, type Seg } from "../kit/line.tsx"
import { PAGE_EDGES, Page, Stop } from "../kit/page.tsx"
import { Picker } from "../kit/picker.tsx"
import { Screen } from "../kit/screen.tsx"
import type { UiStore } from "../state.ts"
import type { Theme } from "../theme/themes.ts"
import { insightTiles, type InsightTile } from "./insights/tiles.ts"

const OPEN: StatusCategory[] = ["backlog", "unstarted", "started"]
const SPLITS: Dimension[] = ["assignee", "project", "label", "priority", "status", "estimate", "team"]
/** A bar can only be cut into parts that have a fixed color each, so people, labels and projects are left out. */
const SEGMENTS = ["none", "category", "priority", "team"] as const
type SegmentBy = (typeof SEGMENTS)[number]

const WEEKS = 14
const HEAT_WEEKS = 26
const CYCLE_TIME_DAYS = 90
/** From this width on, two charts stand side by side. */
const TWO_COLUMNS = 104
const CHART_HEIGHT = 12

/** The color of a segment. It belongs to the value, so it stays the same when other values come and go. */
function segmentColor(ws: Workspace, theme: Theme, by: Exclude<SegmentBy, "none">, key: string): string {
  if (by === "category") return theme.series[STATUS_CATEGORIES.indexOf(key as StatusCategory)]!
  if (by === "priority") return [theme.edge, ...theme.ramp.slice(1).toReversed()][Number(key)]!
  const teams = ws.all("teams").toSorted((a, b) => a.position - b.position)
  return theme.series[teams.findIndex((team) => team.id === key) % theme.series.length]!
}

/** Opens all issues of a team with a filter, as if the user had set it there. */
function showIssues(ui: UiStore, teamId: string, rules: FilterRule[]): void {
  const list = `issues.${teamId}.all`
  ui.memory.set(`${list}.filter`, { match: "all", rules })
  ui.memory.delete(`${list}.find`)
  // The list must not hide any of the issues that the number counts.
  const display = (ui.memory.get(`${list}.display`) as Display | undefined) ?? DEFAULT_DISPLAY
  const completed = rules.some((rule) => rule.field === "completed") ? "all" : display.completed
  ui.memory.set(`${list}.display`, { ...display, subIssues: true, completed })
  ui.go({ name: "issues", teamId, tab: "all" })
}

/** The rule that finds the issues behind one row of the breakdown. */
function ruleFor(ws: Workspace, by: Dimension, key: string, teamId: string): FilterRule {
  const values =
    by === "status"
      ? ws
          .where("statuses", "teamId", teamId)
          .filter((status) => status.name.toLowerCase() === key)
          .map((status) => status.id)
      : [key]
  return { field: by, op: "is", values }
}

/** The work of each person in the current cycles of all given teams together. */
function mergedWorkload(ws: Workspace, now: number, teamIds: string[]): Workload[] {
  const people = new Map<string, Workload>()
  for (const load of teamIds.flatMap((id) => workload(ws, now, id))) {
    const other = people.get(load.user.id)
    people.set(
      load.user.id,
      other
        ? {
            user: load.user,
            started: other.started + load.started,
            unstarted: other.unstarted + load.unstarted,
            done: other.done + load.done,
            overdue: other.overdue + load.overdue,
          }
        : load,
    )
  }
  const total = (load: Workload) => load.done + load.started + load.unstarted
  return [...people.values()].toSorted((a, b) => total(b) - total(a))
}

export function InsightsScreen() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const today = useToday()
  const { width, height } = useSize()
  const [teamId, setTeamId] = useMemory<string | null>("insights.team", null)
  const [measure, setMeasure] = useMemory<Measure>("insights.measure", "points")
  const [split, setSplit] = useMemory<Dimension>("insights.split", "project")
  const [segment, setSegment] = useMemory<SegmentBy>("insights.segment", "priority")
  const [table, setTable] = useMemory("insights.table", false)

  const teams = ws.all("teams").toSorted((a, b) => a.position - b.position)
  const team = ws.get("teams", teamId)
  const teamIds = team ? [team.id] : teams.map((entry) => entry.id)
  const issues = liveIssues(ws).filter(
    (issue) => (!team || issue.teamId === team.id) && categoryOf(ws, issue) !== "triage",
  )
  const open = issues.filter((issue) => OPEN.includes(categoryOf(ws, issue)))
  const chooseTeam = () =>
    ui.open(
      <Picker
        title="Show insights for"
        checked={[teamId ?? "all"]}
        items={[
          { id: "all", name: "All teams", icon: [{ text: "≋", fg: theme.accent }] },
          ...teams.map((entry) => ({
            id: entry.id,
            name: entry.name,
            icon: [{ text: "■", fg: theme.hues[entry.hue] }],
            aside: [{ text: entry.key, fg: theme.faint }],
          })),
        ]}
        onPick={(id) => setTeamId(id === "all" ? null : id)}
      />,
    )
  const names = (by: SegmentBy) => (by === "none" ? "Nothing" : capital(DIMENSION_NAMES[by]))
  useCommands(
    [
      { id: "insights.team", title: "Choose the team", keys: ["a"], hint: "team", group: "Insights", run: chooseTeam },
      {
        id: "insights.measure",
        title: measure === "points" ? "Count issues" : "Count points",
        keys: ["m"],
        hint: measure === "points" ? "issues" : "points",
        group: "Insights",
        run: () => setMeasure(measure === "points" ? "issues" : "points"),
      },
      {
        id: "insights.split",
        title: "Split the open work by…",
        keys: ["y"],
        hint: "split",
        group: "Insights",
        run: () =>
          ui.open(
            <Picker
              title="Split the open work by"
              checked={[split]}
              items={SPLITS.map((id) => ({ id, name: capital(DIMENSION_NAMES[id]) }))}
              onPick={(id) => setSplit(id as Dimension)}
            />,
          ),
      },
      {
        id: "insights.segments",
        title: "Color the open work by…",
        keys: ["shift+y"],
        group: "Insights",
        run: () =>
          ui.open(
            <Picker
              title="Color the bars by"
              checked={[segment]}
              items={SEGMENTS.map((id) => ({ id, name: names(id) }))}
              onPick={(id) => setSegment(id as SegmentBy)}
            />,
          ),
      },
      {
        id: "insights.table",
        title: table ? "Show charts" : "Show tables",
        keys: ["t"],
        hint: table ? "charts" : "tables",
        group: "Insights",
        run: () => setTable(!table),
      },
    ],
    { priority: 1 },
  )

  const weeks = throughput(ws, issues, now, WEEKS, measure)
  const by = segment === "none" || segment === split ? null : segment
  const rows = breakdown(ws, open, split, by, measure)
  const loads = mergedWorkload(ws, now, teamIds)
  const openRow = (row: Pick<BreakdownRow, "key">) => {
    const target = split === "team" ? row.key : team!.id
    const rules: FilterRule[] = [{ field: "category", op: "is", values: OPEN }]
    showIssues(ui, target, split === "team" ? rules : [...rules, ruleFor(ws, split, row.key, target)])
  }

  // What each part of the page shows. The page decides how many stand side by side.
  const panels: {
    id: string
    title: string
    note: string
    /** The rows that the content fills, when that can be less than the space. */
    rows?: number
    chart: (props: PanelSize) => ReactNode
  }[] = [
    {
      id: "weeks",
      title: "Finished per week",
      note: measure,
      chart: (size) => (
        <ColumnChart
          {...size}
          noun="Week of"
          series={[
            { name: "Created", color: theme.ramp[0]! },
            { name: "Finished", color: theme.accent },
          ]}
          points={weeks.map(({ week, created, completed }) => ({
            label: week === weekStart(today) ? "now" : formatDate(week, week),
            title: size.table ? formatDate(week, today) : `Week of ${formatDate(week, today)}`,
            values: [created, completed],
          }))}
        />
      ),
    },
    {
      id: "breakdown",
      title: `Open work by ${DIMENSION_NAMES[split]}`,
      note: measure,
      rows: rows.length + 1,
      chart: (size) => (
        <BarChart
          key={`${split} ${segment}`}
          {...size}
          noun={capital(DIMENSION_NAMES[split])}
          series={
            by
              ? (rows[0]?.segments ?? []).map((part) => ({
                  name: part.name,
                  color: segmentColor(ws, theme, by, part.key),
                }))
              : [{ name: "Open", color: theme.accent }]
          }
          bars={rows.map((row): Bar => ({
            key: row.key,
            name: row.name,
            icon: facetIcon(ws, theme, split, row),
            total: row.total,
            values: by ? row.segments.map((part) => part.value) : [row.total],
          }))}
          onOpen={team || split === "team" ? openRow : undefined}
        />
      ),
    },
    {
      id: "times",
      title: "Days from start to finish",
      note: `last ${CYCLE_TIME_DAYS} days`,
      chart: (size) => (
        <Histogram {...size} days={cycleTimes(ws, issues, now, CYCLE_TIME_DAYS).map((entry) => entry.days)} />
      ),
    },
    {
      id: "workload",
      title: "Work in the current cycle",
      note: "points",
      rows: loads.length + 1,
      chart: (size) => (
        <BarChart
          {...size}
          noun="Person"
          series={[
            { name: "Done", color: theme.accent },
            { name: "Started", color: theme.ramp[1]! },
            { name: "Not started", color: theme.edge },
          ]}
          bars={loads.map(({ user, done, started, unstarted, overdue }) => ({
            key: user.id,
            name: user.name,
            icon: avatarSeg(theme, user),
            total: done + started + unstarted,
            values: [done, started, unstarted],
            ...(overdue > 0 ? { note: { text: `${overdue} overdue`, fg: theme.danger } } : {}),
          }))}
        />
      ),
    },
  ]
  const chartHeight = clamp(Math.floor(height / 2) - 3, 9, CHART_HEIGHT)
  const twoColumns = width >= TWO_COLUMNS
  const lines = twoColumns ? [panels.slice(0, 2), panels.slice(2)] : panels.map((panel) => [panel])
  return (
    <Screen
      title={[
        { text: "Insights  ", bold: true },
        team ? { text: "■ ", fg: theme.hues[team.hue] } : { text: "≋ ", fg: theme.accent },
        { text: team?.name ?? "All teams", onClick: chooseTeam },
      ]}
      meta={[{ text: formatDate(today, today), fg: theme.soft }]}
    >
      <Page id="insights" start="tiles">
        <Tiles
          key={teamId}
          tiles={insightTiles(ws, issues, now)}
          onOpen={team && ((tile) => showIssues(ui, team.id, tile.rules))}
        />
        <Line width={width - PAGE_EDGES} segs={[]} />
        {lines.map((line) => (
          <box key={line[0]!.id} flexDirection="row" flexShrink={0} marginBottom={1}>
            {line.map(({ id, title, note, rows: filled, chart }) => (
              <Panel
                key={`${id} ${teamId}`}
                id={id}
                title={title}
                note={note}
                width={twoColumns ? Math.floor((width - 1) / 2) - 3 : width - PAGE_EDGES}
                height={twoColumns || !filled ? chartHeight : Math.min(chartHeight, Math.max(2, filled))}
                table={table}
                chart={chart}
              />
            ))}
          </box>
        ))}
        <Panel
          id="activity"
          title="Changes and comments per day"
          note={team ? "all teams" : ""}
          width={width - PAGE_EDGES}
          height={HEAT_MAP_HEIGHT}
          table={table}
          chart={(size) => <HeatMap {...size} days={activityByDay(ws, now, HEAT_WEEKS, null)} today={today} />}
        />
      </Page>
    </Screen>
  )
}

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1)

interface PanelSize {
  width: number
  height: number
  focused: boolean
  table: boolean
}

interface PanelProps extends Omit<PanelSize, "focused"> {
  id: string
  title: string
  note: string
  chart: (size: PanelSize) => ReactNode
}

/** A stop on the page with a heading and a chart. The keys for reading values go to the chart at the cursor. */
function Panel({ id, title, note, chart, width, height, table }: PanelProps) {
  const theme = useTheme()
  return (
    <SizeProvider value={{ width, height: height + 1 }}>
      <Stop id={id}>
        {(focused) => (
          <box flexDirection="column" width={width + 1} height={height + 1}>
            <Line
              width={width}
              segs={[
                { text: title, bold: true, fg: focused ? theme.accent : theme.text },
                { text: `   ${note}`, fg: theme.faint } satisfies Seg,
              ]}
            />
            {chart({ width, height, focused, table })}
          </box>
        )}
      </Stop>
    </SizeProvider>
  )
}

interface TilesProps {
  tiles: InsightTile[]
  /** Set when a list can show the issues behind a number. */
  onOpen?: (tile: InsightTile) => void
}

function Tiles(props: TilesProps) {
  return <Stop id="tiles">{(focused) => <TileRow {...props} focused={focused} />}</Stop>
}

function TileRow({ tiles, onOpen, focused }: TilesProps & { focused: boolean }) {
  const { width } = useSize()
  const reader = useReader(tiles.length, 0, focused && onOpen !== undefined)
  const { at } = reader
  const each = Math.floor((width + 2) / tiles.length)
  useCommands(
    [
      {
        id: "tiles.open",
        title: "Show the issues behind this number",
        keys: ["return"],
        hint: "open",
        group: "Insights",
        when: focused && onOpen !== undefined && at !== null,
        run: () => onOpen!(tiles[at!]!),
      },
    ],
    { priority: 3 },
  )
  return (
    <box flexDirection="row" height={TILE_HEIGHT}>
      {tiles.map((tile, i) => (
        <box
          key={tile.label}
          width={each}
          onMouseDown={() => onOpen?.(tile)}
          onMouseOver={() => onOpen && reader.point(i)}
          onMouseOut={() => reader.point(null)}
        >
          <Tile tile={tile} width={each - 2} active={i === at} />
        </box>
      ))}
    </box>
  )
}
