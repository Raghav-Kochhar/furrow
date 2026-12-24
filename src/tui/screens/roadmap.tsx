import { useRef, useState } from "react"
import { shiftProject, updateProject } from "../../core/actions/projects.ts"
import { addDays, clamp, daysBetween, plural, weekStart } from "../../core/util.ts"
import { SizeProvider, useMemory, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import type { Segs } from "../kit/line.tsx"
import { useTween } from "../kit/motion.ts"
import { Empty, Screen } from "../kit/screen.tsx"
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
  keys: [["g p", "projects"]] as [string, string][],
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
  const { width, height } = useSize()
  const [zoom, setZoom] = useMemory<Zoom>("roadmap.zoom", "months")
  const [grouping, setGrouping] = useMemory<Grouping>("roadmap.grouping", "initiative")
  // The Monday that stands a third into the chart. Null follows today.
  const [focus, setFocus] = useMemory<number | null>("roadmap.focus", null)
  const [cursorId, setCursorId] = useMemory("roadmap.cursor", "")
  const [pane, setPane] = useMemory("roadmap.pane", false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const grab = useRef<Grab | null>(null)
  // The mouse can move and let go before the next frame, so the last position is not only in the state.
  const dragged = useRef<Drag | null>(null)

  const groups = groupProjects(ws, theme, grouping)
  const projects = groups.flatMap((group) => group.projects)
  const cursor = Math.max(
    0,
    projects.findIndex((project) => project.id === cursorId),
  )
  const project = projects[cursor]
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
  const move = (by: number) => {
    const next = projects[clamp(cursor + by, 0, projects.length - 1)]
    if (next) setCursorId(next.id)
  }
  const open = (projectId: string) => ui.go({ name: "project", projectId, tab: "overview" })
  const dated = project !== undefined && project.targetDate !== null
  const shiftBar = (projectId: string, days: number) => ui.perform(() => shiftProject(ws, projectId, days))
  const shiftTarget = (projectId: string, days: number) => {
    const entry = ws.get("projects", projectId)!
    const target = addDays(entry.targetDate!, days)
    if (entry.startDate && target < entry.startDate) return ui.toast("A project cannot end before it starts")
    ui.perform(() => updateProject(ws, projectId, { targetDate: target }))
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
  const group = "Roadmap"
  useCommands(
    [
      { id: "roadmap.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => move(1) },
      { id: "roadmap.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => move(-1) },
      { id: "roadmap.first", title: "First", keys: ["home", "g g"], hidden: true, run: () => move(-Infinity) },
      { id: "roadmap.last", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => move(Infinity) },
      {
        id: "roadmap.open",
        title: "Open the project",
        keys: ["return"],
        hint: "open",
        group,
        when: project !== undefined,
        run: () => open(project!.id),
      },
      {
        id: "roadmap.dates",
        title: "Set the project dates",
        keys: ["d"],
        hint: "dates",
        group,
        when: project !== undefined,
        run: () => openProjectDates(services, project!),
      },
      {
        id: "roadmap.later",
        title: "Project a week later",
        keys: ["shift+right"],
        hint: "reschedule",
        group,
        when: dated,
        run: () => shiftBar(project!.id, 7),
      },
      {
        id: "roadmap.earlier",
        title: "Project a week earlier",
        keys: ["shift+left"],
        group,
        when: dated,
        run: () => shiftBar(project!.id, -7),
      },
      {
        id: "roadmap.target-later",
        title: `Target ${amount} later`,
        keys: ["alt+right"],
        group,
        when: dated,
        run: () => shiftTarget(project!.id, days),
      },
      {
        id: "roadmap.target-earlier",
        title: `Target ${amount} earlier`,
        keys: ["alt+left"],
        group,
        when: dated,
        run: () => shiftTarget(project!.id, -days),
      },
      {
        id: "roadmap.pane",
        title: pane ? "Hide the project details" : "Show the project details",
        keys: ["space"],
        hint: "details",
        group,
        run: () => setPane(!pane),
      },
      {
        id: "roadmap.zoom-in",
        title: "Zoom in",
        keys: ["+", "="],
        hint: "zoom",
        group,
        when: zoomIndex > 0,
        run: () => setZoom(ZOOM_IDS[zoomIndex - 1]!),
      },
      {
        id: "roadmap.zoom-out",
        title: "Zoom out",
        keys: ["-"],
        group,
        when: zoomIndex < ZOOM_IDS.length - 1,
        run: () => setZoom(ZOOM_IDS[zoomIndex + 1]!),
      },
      { id: "roadmap.pan-left", title: `Show ${span} earlier`, keys: ["left"], group, run: () => pan(-1) },
      { id: "roadmap.pan-right", title: `Show ${span} later`, keys: ["right"], group, run: () => pan(1) },
      { id: "roadmap.today", title: "Back to today", keys: ["0"], group, run: () => setFocus(null) },
      {
        id: "roadmap.group",
        title: `Group by ${nextGrouping}`,
        keys: ["v"],
        hint: "group",
        group,
        run: () => setGrouping(nextGrouping),
      },
    ],
    { priority: 1 },
  )

  const meta: Segs = plan?.span
    ? [
        { text: `  ${plan.project.name}  `, fg: theme.faint, drop: 2 },
        { text: `${dateText(plan.span.start, today)} → ${dateText(plan.span.end - 1, today)}`, fg: theme.soft },
        { text: `  ${plural(Math.round((plan.span.end - plan.span.start) / 7), "week")}`, fg: theme.faint, drop: 1 },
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
              onPoint={setCursorId}
              onOpen={open}
              onGrab={(pressed) => {
                grab.current = pressed
                setCursorId(pressed.projectId)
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
