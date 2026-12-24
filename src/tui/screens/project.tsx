import { updatesOf } from "../../core/model.ts"
import { isFavorite } from "../../core/actions/organize.ts"
import { useServices, useTheme, useWorkspace } from "../context.tsx"
import { IssueBrowser } from "../issues/browser.tsx"
import { useCommands } from "../keys.tsx"
import { projectGlyph } from "../kit/glyphs.ts"
import { Empty, Screen } from "../kit/screen.tsx"
import { CreateIssue } from "../overlays/create-issue.tsx"
import type { Route } from "../state.ts"
import { startUpdate } from "./project/draft.tsx"
import { ProjectOverview } from "./project/overview.tsx"
import { ProjectUpdates } from "./project/updates.tsx"
import { useProjectCommands } from "./projects/commands.tsx"
import { projectFacts, projectOrder } from "./projects/facts.ts"

type ProjectRoute = Extract<Route, { name: "project" }>

export function ProjectScreen({ route }: { route: ProjectRoute }) {
  const ws = useWorkspace()
  const services = useServices()
  const { ui } = services
  const theme = useTheme()
  const project = ws.get("projects", route.projectId)
  const { tab } = route

  // The issues tab gives these keys to the issue under the cursor.
  useProjectCommands(tab === "issues" ? undefined : project, { onArchived: () => ui.back() })
  const order = project ? projectOrder(ws, theme, ui.memory, project.id) : []
  const at = order.indexOf(route.projectId)
  const step = (by: number) => ui.replace({ ...route, projectId: order[(at + by + order.length) % order.length]! })
  const group = project?.name ?? "Project"
  useCommands(
    [
      {
        id: "project.next",
        title: "Next project",
        keys: ["]"],
        group,
        when: at >= 0 && order.length > 1,
        run: () => step(1),
      },
      {
        id: "project.previous",
        title: "Previous project",
        keys: ["["],
        group,
        when: at >= 0 && order.length > 1,
        run: () => step(-1),
      },
      {
        id: "project.update-here",
        title: "Write an update",
        keys: ["u"],
        group,
        when: project !== undefined && tab === "issues",
        run: () => startUpdate(services, route.projectId),
      },
      {
        id: "project.new-issue",
        title: "New issue in this project",
        keys: ["c"],
        hint: "new issue",
        group,
        when: project !== undefined && tab !== "issues",
        run: () => ui.open(<CreateIssue teamId={project!.teamIds[0]!} defaults={{ projectId: project!.id }} />),
      },
    ],
    { priority: 1 },
  )

  if (!project) return <Empty title="This project is gone" text="It was removed from the workspace." />
  return (
    <Screen
      title={[
        projectGlyph(theme, project),
        { text: ` ${project.name}`, bold: true },
        isFavorite(ws, project.id) && { text: " ★", fg: theme.accent },
        project.archivedAt !== null && { text: "  archived", fg: theme.warn },
      ]}
      tabs={[
        { id: "overview", name: "Overview" },
        { id: "issues", name: "Issues", count: projectFacts(ws, project).open },
        { id: "updates", name: "Updates", count: updatesOf(ws, project.id).length },
      ]}
      tab={tab}
      onTab={(next) => ui.replace({ ...route, tab: next as ProjectRoute["tab"] })}
      meta={
        at < 0
          ? []
          : [
              { text: "[", fg: theme.accent, bold: true, drop: 1, onClick: () => step(-1) },
              { text: ` ${at + 1} of ${order.length} `, fg: theme.faint, drop: 1 },
              { text: "]", fg: theme.accent, bold: true, drop: 1, onClick: () => step(1) },
            ]
      }
    >
      {tab === "overview" && <ProjectOverview project={project} />}
      {tab === "updates" && <ProjectUpdates project={project} />}
      {tab === "issues" && (
        <IssueBrowser
          id={`project.${project.id}.issues`}
          scope={[{ field: "project", op: "is", values: [project.id] }]}
          teamId={project.teamIds.length === 1 ? project.teamIds[0]! : null}
          display={{ groupBy: "milestone" }}
          defaults={{ projectId: project.id }}
          empty={{ title: "No issues yet", text: "Issues you create here belong to the project." }}
        />
      )}
    </Screen>
  )
}
