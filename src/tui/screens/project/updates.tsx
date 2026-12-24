import { postUpdate } from "../../../core/actions/projects.ts"
import { healthOf, updatesOf } from "../../../core/model.ts"
import type { Health, Project } from "../../../core/schema.ts"
import { NEW_UPDATE, NewUpdate, UpdateEditor, UpdateStop, newUpdateName, updateHeight } from "../../comments/update.tsx"
import { useNow, useServices, useSize, useWorkspace } from "../../context.tsx"
import { PROSE_WIDTH, useDraft, usePageEditor, type PageEditor } from "../../kit/editor.tsx"
import { Line } from "../../kit/line.tsx"
import { Page } from "../../kit/page.tsx"
import { Empty } from "../../kit/screen.tsx"
import { chosenHealth, updateOutline, updatesPage } from "./draft.tsx"

/** The status updates of a project, newest first, with their comments. */
export function ProjectUpdates({ project }: { project: Project }) {
  const ws = useWorkspace()
  const { width } = useSize()
  const page = usePageEditor(updatesPage(project.id))
  const name = newUpdateName(project.id)
  const draft = useDraft(name)
  const updates = updatesOf(ws, project.id)

  if (updates.length === 0 && page.editing !== name && draft.text === null) {
    return (
      <Empty
        title="No updates yet"
        text="An update says how the project is going, in a few words."
        keys={[["u", "write the first one"]]}
      />
    )
  }
  return (
    <Page id={updatesPage(project.id)}>
      <NewUpdate subjectId={project.id} onContinue={() => page.edit(name, NEW_UPDATE)}>
        {page.editing === name && <NewUpdateEditor project={project} page={page} />}
      </NewUpdate>
      {updates.map((update) => (
        <box key={update.id} flexDirection="column" flexShrink={0}>
          <UpdateStop page={page} update={update} />
          <Line width={width} segs={[]} />
        </box>
      ))}
    </Page>
  )
}

function NewUpdateEditor({ project, page }: { project: Project; page: PageEditor }) {
  const { ws, ui } = useServices()
  const now = useNow()
  const { width, height } = useSize()
  return (
    <UpdateEditor
      name={newUpdateName(project.id)}
      health={(ui.memory.get(chosenHealth(project.id)) as Health | undefined) ?? healthOf(ws, project.id) ?? "on_track"}
      saved={updateOutline(ws, project.id, now)}
      width={Math.min(width, PROSE_WIDTH)}
      height={updateHeight(height)}
      onSave={(health, body) => ui.perform(() => page.goTo(postUpdate(ws, "project", project.id, health, body).id))}
      onClose={page.close}
    />
  )
}
