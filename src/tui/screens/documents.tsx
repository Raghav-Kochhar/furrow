import { createDocument, isFavorite } from "../../core/actions/organize.ts"
import type { Document } from "../../core/schema.ts"
import { formatAge, plural } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Prompt } from "../kit/dialog.tsx"
import { avatarSeg, initiativeGlyph, projectGlyph } from "../kit/glyphs.ts"
import { Line, textWidth, type Seg } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import type { Theme } from "../theme/themes.ts"
import { useDocumentCommands } from "./document/commands.tsx"
import { EDITING } from "./document.tsx"
import { DocumentPreview } from "./document/preview.tsx"
import { excerpt } from "./document/text.ts"
import { WithPreview, useCursor } from "./views/list.tsx"

const GROUPINGS = ["project", "initiative", "team"] as const
type Grouping = (typeof GROUPINGS)[number]

interface DocumentGroup {
  /** Null for documents that belong to nothing of this kind. */
  id: string | null
  name: string
  icon: Seg
  documents: Document[]
}

/** The project, initiative or team that a document is listed under. A project's documents also belong to its initiative and team. */
function homeOf(ws: Workspace, document: Document, by: Grouping): string | null {
  if (by === "project") return document.projectId
  if (by === "team") return document.teamId ?? ws.get("projects", document.projectId)?.teamIds[0] ?? null
  return (
    document.initiativeId ??
    ws.all("initiatives").find((entry) => document.projectId && entry.projectIds.includes(document.projectId))?.id ??
    null
  )
}

function groupDocuments(ws: Workspace, theme: Theme, by: Grouping): DocumentGroup[] {
  const live = ws
    .all("documents")
    .filter((document) => document.archivedAt === null)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
  const groups = Map.groupBy(live, (document) => homeOf(ws, document, by))
  return [...groups]
    .map(([id, documents]): DocumentGroup => {
      const project = by === "project" ? ws.get("projects", id) : undefined
      const initiative = by === "initiative" ? ws.get("initiatives", id) : undefined
      const team = by === "team" ? ws.get("teams", id) : undefined
      const icon = project
        ? projectGlyph(theme, project)
        : initiative
          ? initiativeGlyph(theme, initiative)
          : { text: team ? "■" : "·", fg: team ? theme.hues[team.hue] : theme.faint }
      return { id, documents, icon, name: (project ?? initiative ?? team)?.name ?? `No ${by}` }
    })
    .toSorted((a, b) => Number(a.id === null) - Number(b.id === null) || a.name.localeCompare(b.name))
}

export function DocumentsScreen() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const [by, setBy] = useMemory<Grouping>("documents.grouping", "project")
  const [preview, setPreview] = useMemory("documents.preview", false)
  const groups = groupDocuments(ws, theme, by)
  const ids = groups.flatMap((group) => group.documents.map((document) => document.id))
  const cursor = useCursor("documents", ids)
  const current = ws.get("documents", cursor.id)
  useDocumentCommands(current)
  const open = (documentId: string) => ui.go({ name: "document", documentId })
  const nextGrouping = () => setBy(GROUPINGS[(GROUPINGS.indexOf(by) + 1) % GROUPINGS.length]!)
  const create = () => {
    // A new document joins the group around the cursor.
    const home = current && homeOf(ws, current, by)
    ui.open(
      <Prompt
        title="New document"
        placeholder="Title"
        onSubmit={(title) => {
          let id = ""
          const created = ui.perform(() => {
            id = createDocument(ws, { title, [`${by}Id`]: home ?? null }).id
          })
          if (!created) return false
          ui.memory.set(EDITING(id), true)
          open(id)
        }}
      />,
    )
  }
  const group = "Documents"
  useCommands(
    [
      {
        id: "documents.open",
        title: "Open the document",
        keys: ["return"],
        hint: "open",
        group,
        when: current !== undefined,
        run: () => open(current!.id),
      },
      { id: "documents.create", title: "New document", keys: ["c"], hint: "new", group, run: create },
      {
        id: "documents.preview",
        title: preview ? "Hide the preview" : "Preview",
        keys: ["space"],
        hint: "preview",
        group,
        run: () => setPreview(!preview),
      },
      {
        id: "documents.grouping",
        title: "Change the grouping",
        keys: ["v"],
        hint: "grouping",
        group,
        run: nextGrouping,
      },
    ],
    { priority: 1 },
  )
  return (
    <Screen
      title={[
        { text: "≡ ", fg: theme.accent },
        { text: "Documents", bold: true },
      ]}
      meta={[
        { text: `by ${by}`, fg: theme.soft, onClick: nextGrouping },
        { text: ` · ${plural(ids.length, "document")}`, fg: theme.faint },
      ]}
    >
      {current ? (
        <WithPreview preview={preview && <DocumentPreview document={current} />}>
          <DocumentList groups={groups} cursor={current.id} onPoint={cursor.point} onOpen={open} />
        </WithPreview>
      ) : (
        <Empty
          title="No documents yet"
          text="Keep plans, decisions and notes next to the work."
          keys={[["c", "new document"]]}
        />
      )}
    </Screen>
  )
}

/** A shorter piece of the first line says nothing. */
const EXCERPT_MIN_WIDTH = 14

interface DocumentListProps {
  groups: DocumentGroup[]
  cursor: string
  onPoint: (id: string) => void
  onOpen: (id: string) => void
}

function DocumentList({ groups, cursor, onPoint, onOpen }: DocumentListProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const rows = groups.flatMap((group, i) => [...(i > 0 ? [null] : []), group, ...group.documents])
  return (
    <VirtualList
      count={rows.length}
      cursor={rows.findIndex((row) => row?.id === cursor)}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]
        if (!row) return <Line width={inner} segs={[]} />
        if ("documents" in row) {
          return (
            <Line
              width={inner}
              segs={[
                { text: " " },
                row.icon,
                { text: ` ${row.name}`, bold: true },
                { text: `  ${row.documents.length} `, fg: theme.faint },
                { text: "─", grow: true, fill: true, fg: theme.line },
                { text: " " },
              ]}
            />
          )
        }
        const on = row.id === cursor
        const starred = isFavorite(ws, row.id)
        // The edges, the star, the author and the age take 17 cells.
        const room = inner - 17
        const titleWidth = Math.min(textWidth(row.title), room)
        return (
          <Line
            width={inner}
            bg={on ? theme.cursor : undefined}
            onClick={() => onPoint(row.id)}
            onDoubleClick={() => onOpen(row.id)}
            segs={[
              { text: on ? " ▸ " : "   ", fg: theme.accent },
              { text: "≡ ", fg: theme.hues[row.hue] },
              { text: row.title, width: titleWidth, bold: on },
              { text: starred ? " ★ " : "   ", fg: theme.accent },
              {
                text: room - titleWidth >= EXCERPT_MIN_WIDTH ? excerpt(row.body) : "",
                grow: true,
                min: 0,
                fg: theme.faint,
              },
              { text: " " },
              avatarSeg(theme, ws.get("users", row.creatorId)),
              { text: formatAge(row.updatedAt, now), width: 5, align: "right", fg: theme.faint },
              { text: " " },
            ]}
          />
        )
      }}
    />
  )
}
