import {
  archiveDocument,
  isFavorite,
  restoreDocument,
  toggleFavorite,
  updateDocument,
} from "../../../core/actions/organize.ts"
import { liveProjects } from "../../../core/model.ts"
import type { Document } from "../../../core/schema.ts"
import { useServices, useTheme } from "../../context.tsx"
import { copyText } from "../../issues/commands.tsx"
import { useCommands } from "../../keys.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { projectGlyph } from "../../kit/glyphs.ts"
import { Picker } from "../../kit/picker.tsx"

/** What a user can do with a document, in the list of documents and on its own page. */
export function useDocumentCommands(document: Document | undefined): void {
  const services = useServices()
  const { ws, ui } = services
  const some = document !== undefined
  const archived = some && document.archivedAt !== null
  useCommands(
    [
      {
        id: "document.rename",
        title: "Rename",
        keys: ["t"],
        hint: "rename",
        run: () =>
          ui.open(
            <Prompt
              title="Rename the document"
              initial={document!.title}
              onSubmit={(title) => {
                if (title) return ui.perform(() => updateDocument(ws, document!.id, { title }))
                ui.toast("A document needs a title", { tone: "danger" })
                return false
              }}
            />,
          ),
      },
      {
        id: "document.project",
        title: "Link to a project",
        keys: ["shift+p"],
        run: () => ui.open(<DocumentProjectPicker document={document!} />),
      },
      {
        id: "document.favorite",
        title: some && isFavorite(ws, document.id) ? "Remove from favorites" : "Add to favorites",
        keys: ["*"],
        run: () => ui.perform(() => toggleFavorite(ws, "document", document!.id)),
      },
      {
        id: "document.copy",
        title: "Copy as Markdown",
        keys: ["y"],
        run: () => void copyText(services, `# ${document!.title}\n\n${document!.body}`, "the document"),
      },
      {
        id: "document.archive",
        title: archived ? "Restore from the archive" : "Archive",
        keys: ["shift+x"],
        run: () => ui.perform(() => (archived ? restoreDocument : archiveDocument)(ws, document!.id)),
      },
    ].map((command) => ({ ...command, group: "Document", when: some })),
    { priority: 1 },
  )
}

const NO_PROJECT = "none"

function DocumentProjectPicker({ document }: { document: Document }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  return (
    <Picker
      title="Link to a project"
      items={[
        { id: NO_PROJECT, name: "No project", icon: [{ text: "·", fg: theme.faint }] },
        ...liveProjects(ws).map((project) => ({
          id: project.id,
          name: project.name,
          icon: [projectGlyph(theme, project)],
        })),
      ]}
      checked={[document.projectId ?? NO_PROJECT]}
      onPick={(id) => ui.perform(() => updateDocument(ws, document.id, { projectId: id === NO_PROJECT ? null : id }))}
    />
  )
}
