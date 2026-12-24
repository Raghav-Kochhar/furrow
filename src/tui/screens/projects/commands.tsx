// What a user can do with a project, on the list, on the board and on its own page.

import { archiveProject, restoreProject, updateInitiative, updateProject } from "../../../core/actions/projects.ts"
import { isFavorite, toggleFavorite } from "../../../core/actions/organize.ts"
import type { Project } from "../../../core/schema.ts"
import { useServices, useTheme, useWorkspace, type Services } from "../../context.tsx"
import { useCommands, type Command } from "../../keys.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { initiativeGlyph } from "../../kit/glyphs.ts"
import { EditProject } from "../../overlays/edit-project.tsx"
import { startUpdate } from "../project/draft.tsx"
import { FieldMenu, SetPicker, type ProjectField } from "./fields.tsx"

/** Opens the menu for one property and saves the choice. */
export function openField({ ws, ui }: Services, project: Project, field: ProjectField): void {
  ui.open(
    <FieldMenu
      field={field}
      name={project.name}
      values={project}
      onChange={(patch) => ui.perform(() => updateProject(ws, project.id, patch))}
    />,
  )
}

export function InitiativesMenu({ project }: { project: Project }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const initiatives = ws.all("initiatives").toSorted((a, b) => a.position - b.position)
  const save = (ids: string[]) =>
    ui.perform(() => {
      for (const { id, projectIds } of initiatives) {
        if (ids.includes(id) === projectIds.includes(project.id)) continue
        const others = projectIds.filter((entry) => entry !== project.id)
        updateInitiative(ws, id, { projectIds: ids.includes(id) ? [...others, project.id] : others })
      }
    })
  return (
    <SetPicker
      title={`Initiatives of ${project.name}`}
      items={initiatives.map((entry) => ({ id: entry.id, name: entry.name, icon: [initiativeGlyph(theme, entry)] }))}
      start={initiatives.filter((entry) => entry.projectIds.includes(project.id)).map((entry) => entry.id)}
      onChange={save}
    />
  )
}

/** Registers the commands for one project. Nothing is registered without a project. */
export function useProjectCommands(project: Project | undefined, options: { onArchived?: () => void } = {}): void {
  const services = useServices()
  const { ws, ui } = services
  const field = (id: string, title: string, key: string, name: ProjectField, hint?: string) => ({
    id: `project.${id}`,
    title,
    keys: [key],
    ...(hint ? { hint } : {}),
    run: () => openField(services, project!, name),
  })
  const archived = project !== undefined && project.archivedAt !== null
  const commands: Command[] = [
    {
      id: "project.update",
      title: "Write an update",
      keys: ["u"],
      hint: "update",
      run: () => startUpdate(services, project!.id),
    },
    field("status", "Change status", "s", "status", "status"),
    field("priority", "Change priority", "p", "priority"),
    field("lead", "Choose the lead", "a", "leadId"),
    field("target", "Set target date", "d", "targetDate"),
    field("start", "Set start date", "shift+d", "startDate"),
    field("members", "Change members", "m", "memberIds"),
    field("teams", "Change teams", "shift+t", "teamIds"),
    {
      id: "project.initiatives",
      title: "Change initiatives",
      keys: ["i"],
      when: ws.all("initiatives").length > 0,
      run: () => ui.open(<InitiativesMenu project={project!} />),
    },
    {
      id: "project.rename",
      title: "Rename",
      keys: ["t"],
      run: () =>
        ui.open(
          <Prompt
            title={`Rename ${project!.name}`}
            initial={project!.name}
            onSubmit={(name) => ui.perform(() => updateProject(ws, project!.id, { name }))}
          />,
        ),
    },
    {
      id: "project.edit",
      title: "Edit all details",
      keys: ["e"],
      run: () => ui.open(<EditProject project={project!} />),
    },
    {
      id: "project.favorite",
      title: project && isFavorite(ws, project.id) ? "Remove from favorites" : "Add to favorites",
      keys: ["*"],
      run: () => ui.perform(() => toggleFavorite(ws, "project", project!.id)),
    },
    {
      id: "project.archive",
      title: archived ? "Restore from the archive" : "Archive",
      keys: ["shift+x"],
      run: () => {
        if (archived) ui.perform(() => restoreProject(ws, project!.id))
        else if (ui.perform(() => archiveProject(ws, project!.id))) options.onArchived?.()
      },
    },
  ]
  useCommands(
    commands.map((command) => ({
      ...command,
      group: project?.name ?? "Project",
      when: project !== undefined && command.when !== false,
    })),
    { priority: 1 },
  )
}
