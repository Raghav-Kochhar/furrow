import { useEffect, useRef } from "react"
import { updateProject } from "../../core/actions/projects.ts"
import { liveProjects } from "../../core/model.ts"
import type { Project, ProjectStatus } from "../../core/schema.ts"
import { clamp } from "../../core/util.ts"
import { SizeProvider, useMemory, useServices, useSize, useTheme, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { useCurrentTeamId } from "../app.tsx"
import { EditProject } from "../overlays/edit-project.tsx"
import { ProjectBoard } from "./projects/board.tsx"
import { useProjectCommands } from "./projects/commands.tsx"
import {
  GROUPINGS,
  groupProjects,
  projectIsOpen,
  rememberOrder,
  type Grouping,
  type ProjectGroup,
} from "./projects/facts.ts"
import { ProjectList } from "./projects/list.tsx"
import { ProjectPreview } from "./projects/preview.tsx"

/** On a narrower screen the preview goes below the list. */
const PREVIEW_BESIDE_WIDTH = 100
const LIST_MIN_WIDTH = 72

export function ProjectsScreen({ teamId }: { teamId: string | null }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const team = ws.get("teams", teamId)
  const projects = liveProjects(ws).filter((project) => !teamId || project.teamIds.includes(teamId))
  const open = projects.filter(projectIsOpen).length
  return (
    <Screen
      title={[
        team ? { text: "■ ", fg: theme.hues[team.hue] } : null,
        { text: team ? `${team.name} projects` : "Projects", bold: true },
        { text: `  ${open}`, fg: theme.accent },
        { text: " open", fg: theme.faint },
        projects.length > open && { text: `, ${projects.length - open} closed`, fg: theme.faint },
      ]}
    >
      <Projects projects={projects} teamId={teamId} />
    </Screen>
  )
}

/** One project inside one group. A project can be in several initiatives. */
export interface Entry {
  key: string
  group: ProjectGroup
  project: Project
}

function Projects({ projects, teamId }: { projects: Project[]; teamId: string | null }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const currentTeam = useCurrentTeamId()
  const { width, height } = useSize()
  const id = `projects.${teamId ?? "all"}`
  const [grouping, setGrouping] = useMemory<Grouping>(`${id}.grouping`, "status")
  const [board, setBoard] = useMemory(`${id}.board`, false)
  const [preview, setPreview] = useMemory(`${id}.preview`, false)
  const [cursorKey, setCursorKey] = useMemory(`${id}.cursor`, "")
  const lastIndex = useRef(0)

  const by = board ? "status" : grouping
  const groups = groupProjects(ws, theme, projects, by, board)
  const entries = groups.flatMap((group) =>
    group.projects.map((project): Entry => ({ key: `${group.key}/${project.id}`, group, project })),
  )
  // The cursor stays on its project when the project moves to another group.
  const projectId = cursorKey.slice(cursorKey.indexOf("/") + 1)
  let cursor = entries.findIndex((entry) => entry.key === cursorKey)
  if (cursor < 0) cursor = entries.findIndex((entry) => entry.project.id === projectId)
  if (cursor < 0) cursor = clamp(lastIndex.current, 0, entries.length - 1)
  lastIndex.current = Math.max(0, cursor)
  const entry = entries[cursor]
  useEffect(() => {
    if (entry) ui.memory.set(`${id}.cursor`, entry.key)
    rememberOrder(
      ui.memory,
      entries.map((each) => each.project),
    )
  })
  useProjectCommands(entry?.project)

  const point = (index: number) => {
    const next = entries[clamp(index, 0, entries.length - 1)]
    if (next) setCursorKey(next.key)
  }
  const open = (project: Project) => ui.go({ name: "project", projectId: project.id, tab: "overview" })
  const create = () =>
    ui.open(
      <EditProject
        defaults={{
          teamIds: [teamId ?? currentTeam],
          ...(by === "status" && entry ? { status: entry.group.key as ProjectStatus } : {}),
        }}
        onCreated={(project) => setCursorKey(`/${project.id}`)}
      />,
    )

  // Board positions
  const column = groups.findIndex((group) => group === entry?.group)
  const row = entry ? groups[column]!.projects.indexOf(entry.project) : 0
  const pointCard = (group: ProjectGroup | undefined, at: number) => {
    const project = group?.projects[clamp(at, 0, group.projects.length - 1)]
    if (group && project) setCursorKey(`${group.key}/${project.id}`)
  }
  const stepColumn = (by: 1 | -1) => {
    const side = by > 0 ? groups.slice(column + 1) : groups.slice(0, Math.max(0, column)).toReversed()
    pointCard(
      side.find((group) => group.projects.length > 0),
      row,
    )
  }
  const moveTo = (project: Project, group: ProjectGroup | undefined) => {
    if (group) ui.perform(() => updateProject(ws, project.id, { status: group.key as ProjectStatus }))
  }
  const vertical = (by: number) => (board ? pointCard(entry?.group, Math.max(0, row + by)) : point(cursor + by))
  const page = Math.max(1, Math.floor(height / 4))
  const nextGrouping = GROUPINGS[(GROUPINGS.indexOf(grouping) + 1) % GROUPINGS.length]!
  const some = entry !== undefined

  useCommands(
    [
      { id: "projects.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => vertical(1) },
      { id: "projects.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => vertical(-1) },
      {
        id: "projects.open",
        title: "Open",
        keys: ["return"],
        hint: "open",
        hidden: true,
        when: some,
        run: () => open(entry!.project),
      },
      { id: "projects.create", title: "New project", keys: ["c"], hint: "new", group: "Projects", run: create },
      {
        id: "projects.preview",
        title: preview ? "Hide the preview" : "Preview",
        keys: ["space"],
        hint: "preview",
        group: "Projects",
        when: some,
        run: () => setPreview(!preview),
      },
      {
        id: "projects.group",
        title: `Group by ${nextGrouping}`,
        keys: ["v"],
        hint: "group",
        group: "Projects",
        when: some && !board,
        run: () => setGrouping(nextGrouping),
      },
      {
        id: "projects.layout",
        title: board ? "Show as a list" : "Show as a board",
        keys: ["shift+v"],
        hint: board ? "list" : "board",
        group: "Projects",
        when: some,
        run: () => setBoard(!board),
      },
      {
        id: "projects.left",
        title: "Previous column",
        keys: ["left"],
        hidden: true,
        when: board,
        run: () => stepColumn(-1),
      },
      {
        id: "projects.right",
        title: "Next column",
        keys: ["right"],
        hidden: true,
        when: board,
        run: () => stepColumn(1),
      },
      {
        id: "projects.move-left",
        title: "Move to the previous column",
        keys: ["shift+left"],
        group: "Projects",
        when: board && some,
        run: () => moveTo(entry!.project, groups[column - 1]),
      },
      {
        id: "projects.move-right",
        title: "Move to the next column",
        keys: ["shift+right"],
        group: "Projects",
        when: board && some,
        run: () => moveTo(entry!.project, groups[column + 1]),
      },
      {
        id: "projects.page-down",
        title: "Half a page down",
        keys: ["ctrl+d", "pagedown"],
        hidden: true,
        run: () => vertical(page),
      },
      {
        id: "projects.page-up",
        title: "Half a page up",
        keys: ["ctrl+u", "pageup"],
        hidden: true,
        run: () => vertical(-page),
      },
      { id: "projects.top", title: "First", keys: ["home", "g g"], hidden: true, run: () => vertical(-Infinity) },
      { id: "projects.bottom", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => vertical(Infinity) },
    ],
    { priority: 1 },
  )

  if (!entry) {
    return (
      <Empty
        title="No projects yet"
        text="A project groups issues that lead to one result."
        keys={[["c", "new project"]]}
      />
    )
  }
  const beside = width >= PREVIEW_BESIDE_WIDTH
  const main = !preview
    ? { width, height }
    : beside
      ? { width: Math.max(LIST_MIN_WIDTH, Math.floor(width * 0.55)), height }
      : { width, height: Math.floor(height / 2) }
  const pane = beside ? { width: width - main.width - 1, height } : { width, height: height - main.height - 1 }
  return (
    <box flexDirection={beside ? "row" : "column"} width={width} height={height}>
      <SizeProvider value={main}>
        {board ? (
          <ProjectBoard groups={groups} column={column} row={row} onPoint={pointCard} onOpen={open} onDrop={moveTo} />
        ) : (
          <ProjectList groups={groups} cursorKey={entry.key} onPoint={setCursorKey} onOpen={open} />
        )}
      </SizeProvider>
      {preview && (
        <box
          width={beside ? pane.width + 1 : pane.width}
          height={beside ? pane.height : pane.height + 1}
          border={[beside ? "left" : "top"]}
          borderColor={theme.line}
        >
          <SizeProvider value={pane}>
            <ProjectPreview project={entry.project} />
          </SizeProvider>
        </box>
      )}
    </box>
  )
}
