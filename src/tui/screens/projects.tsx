import { useEffect } from "react"
import { updateProject } from "../../core/actions/projects.ts"
import { liveProjects } from "../../core/model.ts"
import type { Project, ProjectStatus } from "../../core/schema.ts"
import { clamp } from "../../core/util.ts"
import { useCurrentTeamId, useMemory, useServices, useTheme, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import { Empty, Screen } from "../kit/screen.tsx"
import { Split } from "../kit/split.tsx"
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
  const id = `projects.${teamId ?? "all"}`
  const [grouping, setGrouping] = useMemory<Grouping>(`${id}.grouping`, "status")
  const [board, setBoard] = useMemory(`${id}.board`, false)
  const [preview, setPreview] = useMemory(`${id}.preview`, false)

  const by = board ? "status" : grouping
  const groups = groupProjects(ws, theme, projects, by, board)
  const entries = groups.flatMap((group) =>
    group.projects.map((project): Entry => ({ key: `${group.key}/${project.id}`, group, project })),
  )
  const columnKeys = (key: string) => {
    const { group } = entries.find((entry) => entry.key === key)!
    return group.projects.map((project) => `${group.key}/${project.id}`)
  }
  // The cursor stays on its project when the project moves to another group.
  const [remembered, setRemembered] = useMemory(`${id}.cursor`, START)
  const projectId = remembered.id.slice(remembered.id.indexOf("/") + 1)
  const kept =
    entries.find((entry) => entry.key === remembered.id) ?? entries.find((entry) => entry.project.id === projectId)
  const cursor = useCursor(
    entries.map((entry) => entry.key),
    [{ ...remembered, id: kept?.key ?? remembered.id }, setRemembered],
    { lane: board ? columnKeys : undefined },
  )
  const entry = entries[cursor.index]
  useEffect(() => {
    rememberOrder(
      ui.memory,
      entries.map((each) => each.project),
    )
  })
  useProjectCommands(entry?.project)

  const open = (project: Project) => ui.go({ name: "project", projectId: project.id, tab: "overview" })
  const create = () =>
    ui.open(
      <EditProject
        defaults={{
          teamIds: [teamId ?? currentTeam],
          ...(by === "status" && entry ? { status: entry.group.key as ProjectStatus } : {}),
        }}
        onCreated={(project) => cursor.point(`/${project.id}`)}
      />,
    )

  // Board positions
  const column = groups.findIndex((group) => group === entry?.group)
  const row = entry ? groups[column]!.projects.indexOf(entry.project) : 0
  const pointCard = (group: ProjectGroup | undefined, at: number) => {
    const project = group?.projects[clamp(at, 0, group.projects.length - 1)]
    if (group && project) cursor.point(`${group.key}/${project.id}`)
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
  const nextGrouping = GROUPINGS[(GROUPINGS.indexOf(grouping) + 1) % GROUPINGS.length]!
  const some = entry !== undefined

  useCommands(
    [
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
  return (
    <Split pane={preview && <ProjectPreview project={entry.project} />} from={100} share={0.55} min={72}>
      {board ? (
        <ProjectBoard groups={groups} column={column} row={row} onPoint={pointCard} onOpen={open} onDrop={moveTo} />
      ) : (
        <ProjectList groups={groups} cursorKey={entry.key} onPoint={cursor.point} onOpen={open} />
      )}
    </Split>
  )
}
