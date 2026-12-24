import { useRef, useState } from "react"
import { shiftProject, updateProject } from "../../core/actions/projects.ts"
import { addDays, clamp, daysBetween, plural, weekStart } from "../../core/util.ts"
import {
  SizeProvider,
  useCurrentTeamId,
  useMemory,
  useServices,
  useSize,
  useTheme,
  useToday,
  useWorkspace,
} from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import type { Segs } from "../kit/line.tsx"
import { useTween } from "../kit/motion.ts"
import { Empty, Screen } from "../kit/screen.tsx"
import { EditProject } from "../overlays/edit-project.tsx"
import { RoadmapChart, dateText, type ChartRow, type Grab } from "./roadmap/chart.tsx"
import { openProjectDates } from "./roadmap/dates.tsx"
import { GROUPINGS, groupProjects, type Grouping } from "./roadmap/groups.ts"
import { ProjectPane } from "./roadmap/pane.tsx"
import { planOf, type Shift } from "./roadmap/plan.ts"
import { ZOOMS, dayNumber, type Zoom } from "./roadmap/scale.ts"

const ZOOM_IDS = Object.keys(ZOOMS) as Zoom[]
const SLIDE_MS = 200
const PANE_HEIGHT = 9
const EMPTY = {
  title: "Nothing to plan yet",
  text: "Projects show up here as bars on a timeline.",
  keys: [["c", "new project"]] as [string, string][],
}

interface Drag extends Shift {
  projectId: string
}

/** Every project on one timeline. */
export function RoadmapScreen() {
  const ws = useWorkspace()
  const services = useServices()
  const { ui } = services
  const theme = useTheme()
  const today = useToday()
  const teamId = useCurrentTeamId()
  const { width, height } = useSize()
  const [zoom, setZoom] = useMemory<Zoom>("roadmap.zoom", "months")
  const [grouping, setGrouping] = useMemory<Grouping>("roadmap.grouping", "initiative")
  // The Monday that stands a third into the chart. Null follows today.
  const [focus, setFocus] = useMemory<number | null>("roadmap.focus", null)
  const [pane, setPane] = useMemory("roadmap.pane", false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const grab = useRef<Grab | null>(null)
  // The mouse can move and let go before the next frame, so the last position is not only in the state.
  const dragged = useRef<Drag | null>(null)

  const groups = groupProjects(ws, theme, grouping)
  const projects = groups.flatMap((group) => group.projects)
  const { index, point, move } = useCursor(
    projects.map((entry) => entry.id),
    useMemory("roadmap.cursor", START),
  )
  const project = projects[index]
  const rows = groups.flatMap(({ projects: own, ...group }): ChartRow[] => {
    const plans = own.map((entry) => planOf(ws, entry, today, drag?.projectId === entry.id ? drag : undefined))
    return [
      { kind: "group", ...group, plans },
      ...plans.map((plan): ChartRow => ({ kind: "project", id: plan.project.id, plan })),
    ]
  })
  const plan = rows.flatMap((row) => (row.kind === "project" && row.id === project?.id ? row.plan : []))[0]

  const side = clamp(Math.floor(width * 0.32), 26, 36)
  const paneHeight = pane ? Math.min(PANE_HEIGHT, Math.floor(height / 2)) : 0
  const chartHeight = height - 1 - paneHeight
  const taken = (lines: number) => 3 + groups.length + projects.length * lines
  const lines = taken(3) <= chartHeight ? 3 : chartHeight >= 26 || taken(2) <= chartHeight ? 2 : 1

  const home = dayNumber(weekStart(today))
  const shownFocus = useTween(focus ?? home, SLIDE_MS)
  const cells = useTween(ZOOMS[zoom].cells, SLIDE_MS)
  const scale = { cells, left: shownFocus - Math.round((width - side) / 3) / cells }

  const { step } = ZOOMS[zoom]
  const span = step === 7 ? "a week" : "four weeks"
  const zoomIndex = ZOOM_IDS.indexOf(zoom)
  const nextGrouping = GROUPINGS[(GROUPINGS.indexOf(grouping) + 1) % GROUPINGS.length]!
  const pan = (by: number) => setFocus((focus ?? home) + by * step)
  const open = (projectId: string) => ui.go({ name: "project", projectId, tab: "overview" })
  const dated = project !== undefined && project.targetDate !== null
  const shiftBar = (projectId: string, days: number) => ui.perform(() => shiftProject(ws, projectId, days))
  const shiftTarget = (projectId: string, days: number) => {
    const targetDate = addDays(ws.get("projects", projectId)!.targetDate!, days)
    ui.perform(() => updateProject(ws, projectId, { targetDate }))
  }

  const release = () => {
    const last = dragged.current
    grab.current = null
    dragged.current = null
    setDrag(null)
    if (!last || last.days === 0) return
    if (last.grip === "bar") shiftBar(last.projectId, last.days)
    else shiftTarget(last.projectId, last.days)
  }
  const dragTo = (x: number) => {
    const from = grab.current
    if (!from?.grip) return
    const { startDate, targetDate } = ws.get("projects", from.projectId)!
    const shortest = startDate && from.grip === "end" ? daysBetween(targetDate!, startDate) : -Infinity
    const days = Math.max(shortest, Math.round((x - from.x) / ZOOMS[zoom].cells))
    dragged.current = { projectId: from.projectId, grip: from.grip, days }
    setDrag(dragged.current)
  }

  const days = zoom === "weeks" ? 1 : 7
  const amount = days === 1 ? "a day" : "a week"
  useCommands(
    [
      {
        id: "roadmap.open",
        title: "Open the project",
        keys: ["return"],
        hint: "open",
        run: () => open(project!.id),
      },
      {
        id: "roadmap.dates",
        title: "Set the project dates",
        keys: ["d"],
        hint: "dates",
        run: () => openProjectDates(services, project!),
      },
      {
        id: "roadmap.later",
        title: "Project a week later",
        keys: ["shift+right"],
        hint: "reschedule",
        when: dated,
        run: () => shiftBar(project!.id, 7),
      },
      {
        id: "roadmap.earlier",
        title: "Project a week earlier",
        keys: ["shift+left"],
        when: dated,
        run: () => shiftBar(project!.id, -7),
      },
      {
        id: "roadmap.target-later",
        title: `Target ${amount} later`,
        keys: ["alt+right"],
        when: dated,
        run: () => shiftTarget(project!.id, days),
      },
      {
        id: "roadmap.target-earlier",
        title: `Target ${amount} earlier`,
        keys: ["alt+left"],
        when: dated,
        run: () => shiftTarget(project!.id, -days),
      },
      {
        id: "roadmap.pane",
        title: pane ? "Hide the project details" : "Show the project details",
        keys: ["space"],
        hint: "details",
        run: () => setPane(!pane),
      },
      {
        id: "roadmap.zoom-in",
        title: "Zoom in",
        keys: ["+", "="],
        hint: "zoom",
        when: zoomIndex > 0,
        run: () => setZoom(ZOOM_IDS[zoomIndex - 1]!),
      },
      {
        id: "roadmap.zoom-out",
        title: "Zoom out",
        keys: ["-"],
        when: zoomIndex < ZOOM_IDS.length - 1,
        run: () => setZoom(ZOOM_IDS[zoomIndex + 1]!),
      },
      { id: "roadmap.pan-left", title: `Show ${span} earlier`, keys: ["left"], run: () => pan(-1) },
      { id: "roadmap.pan-right", title: `Show ${span} later`, keys: ["right"], run: () => pan(1) },
      { id: "roadmap.today", title: "Back to today", keys: ["0"], run: () => setFocus(null) },
      {
        id: "roadmap.group",
        title: `Group by ${nextGrouping}`,
        keys: ["v"],
        hint: "group",
        run: () => setGrouping(nextGrouping),
      },
    ].map((command) => ({ ...command, group: "Roadmap", when: project !== undefined && command.when !== false })),
    { priority: 1 },
  )

  const create = () =>
    ui.open(<EditProject defaults={{ teamIds: [teamId] }} onCreated={(created) => point(created.id)} />)
  useCommands(
    [{ id: "roadmap.create", title: "New project", keys: ["c"], hint: "new", group: "Roadmap", run: create }],
    { priority: 1 },
  )

  const length = plan?.span ? plan.span.end - plan.span.start : 0
  const meta: Segs = plan?.span
    ? [
        { text: `  ${plan.project.name}  `, fg: theme.faint, drop: 2 },
        { text: `${dateText(plan.span.start, today)} → ${dateText(plan.span.end - 1, today)}`, fg: theme.soft },
        {
          text: `  ${length < 14 ? plural(length, "day") : plural(Math.round(length / 7), "week")}`,
          fg: theme.faint,
          drop: 1,
        },
      ]
    : []
  return (
    <Screen
      title={[{ text: "Roadmap", bold: true }]}
      tabs={ZOOM_IDS.map((id) => ({ id, name: ZOOMS[id].name }))}
      tab={zoom}
      onTab={(id) => setZoom(id as Zoom)}
      meta={meta}
    >
      {project ? (
        <>
          <SizeProvider value={{ width, height: chartHeight }}>
            <RoadmapChart
              rows={rows}
              lines={lines}
              scale={scale}
              side={side}
              corner={[
                { text: "by ", fg: theme.faint },
                { text: grouping, fg: theme.soft, onClick: () => setGrouping(nextGrouping) },
              ]}
              detail={grouping === "lead" ? "team" : "lead"}
              current={project.id}
              onPoint={point}
              onOpen={open}
              onGrab={(pressed) => {
                grab.current = pressed
                point(pressed.projectId)
              }}
              onDrag={dragTo}
              onRelease={release}
              onWheel={(direction) =>
                direction === "up" || direction === "down"
                  ? move(direction === "up" ? -1 : 1)
                  : pan(direction === "left" ? -1 : 1)
              }
            />
          </SizeProvider>
          {pane && (
            <SizeProvider value={{ width, height: paneHeight }}>
              <ProjectPane project={project} />
            </SizeProvider>
          )}
        </>
      ) : (
        <Empty {...EMPTY} />
      )}
    </Screen>
  )
}
