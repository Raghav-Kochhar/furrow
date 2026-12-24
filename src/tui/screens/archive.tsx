import { purgeIssues, restoreIssues } from "../../core/actions/issues.ts"
import { restoreDocument } from "../../core/actions/organize.ts"
import { restoreProject } from "../../core/actions/projects.ts"
import { issueKey, statusOf } from "../../core/model.ts"
import type { Document, Issue, Project } from "../../core/schema.ts"
import { formatAge, plural } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../context.tsx"
import { IssuePreview } from "../issues/preview.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import { Confirm } from "../kit/dialog.tsx"
import { projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Line, wrapText, type Seg } from "../kit/line.tsx"
import { Markdown } from "../kit/markdown.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { Split } from "../kit/split.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import type { Theme } from "../theme/themes.ts"
import { DocumentPreview } from "./document/preview.tsx"

type TabId = "archived" | "trash"

type Item = { id: string; at: number } & (
  | { kind: "issue"; row: Issue }
  | { kind: "project"; row: Project }
  | { kind: "document"; row: Document }
)

const HEADINGS = { issue: "Issues", project: "Projects", document: "Documents" }

/** Issues, then projects, then documents, each with the latest first. */
function archivedItems(ws: Workspace): Item[] {
  const issues = ws
    .all("issues")
    .flatMap((row): Item[] =>
      row.archivedAt !== null && row.deletedAt === null ? [{ kind: "issue", id: row.id, at: row.archivedAt, row }] : [],
    )
  const projects = ws
    .all("projects")
    .flatMap((row): Item[] =>
      row.archivedAt === null ? [] : [{ kind: "project", id: row.id, at: row.archivedAt, row }],
    )
  const documents = ws
    .all("documents")
    .flatMap((row): Item[] =>
      row.archivedAt === null ? [] : [{ kind: "document", id: row.id, at: row.archivedAt, row }],
    )
  return [issues, projects, documents].flatMap((items) => items.toSorted((a, b) => b.at - a.at))
}

function trashedItems(ws: Workspace): Item[] {
  return ws
    .all("issues")
    .flatMap((row): Item[] => (row.deletedAt === null ? [] : [{ kind: "issue", id: row.id, at: row.deletedAt, row }]))
    .toSorted((a, b) => b.at - a.at)
}

function nameOf(ws: Workspace, item: Item): string {
  if (item.kind === "issue") return issueKey(ws, item.row)
  return item.kind === "project" ? item.row.name : item.row.title
}

/** Restores everything as one step, which one undo reverts. */
function restoreItems(ws: Workspace, items: Item[]): void {
  const what = items.length === 1 ? nameOf(ws, items[0]!) : plural(items.length, "item")
  ws.transact(`Restored ${what}`, () => {
    const issueIds = items.flatMap((item) => (item.kind === "issue" ? [item.id] : []))
    if (issueIds.length > 0) restoreIssues(ws, issueIds)
    for (const item of items) {
      if (item.kind === "project") restoreProject(ws, item.id)
      if (item.kind === "document") restoreDocument(ws, item.id)
    }
  })
}

export function ArchiveScreen() {
  const ws = useWorkspace()
  const theme = useTheme()
  const [tab, setTab] = useMemory<TabId>("archive.tab", "archived")
  const lists = { archived: archivedItems(ws), trash: trashedItems(ws) }
  return (
    <Screen
      title={[
        { text: "▨ ", fg: theme.accent },
        { text: "Archive", bold: true },
      ]}
      tabs={[
        { id: "archived", name: "Archived", count: lists.archived.length },
        { id: "trash", name: "Trash", count: lists.trash.length },
      ]}
      tab={tab}
      onTab={(id) => setTab(id as TabId)}
    >
      {lists[tab].length > 0 ? (
        <Items key={tab} tab={tab} items={lists[tab]} />
      ) : tab === "trash" ? (
        <Empty title="The trash is empty" text="Issues that you delete wait here until you remove them for good." />
      ) : (
        <Empty title="Nothing is archived" text="Press shift+x on an issue or a document to put it here." />
      )}
    </Screen>
  )
}

function Items({ tab, items }: { tab: TabId; items: Item[] }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const [selected, setSelected] = useMemory<ReadonlySet<string>>(`archive.${tab}.selected`, new Set())
  const [preview, setPreview] = useMemory("archive.preview", false)
  const cursor = useCursor(
    items.map((item) => item.id),
    useMemory(`archive.${tab}.cursor`, START),
  )
  const current = items.find((item) => item.id === cursor.id)!
  const picked = items.filter((item) => selected.has(item.id))
  const targets = picked.length > 0 ? picked : [current]
  const what = targets.length === 1 ? nameOf(ws, targets[0]!) : plural(targets.length, "item")
  const toggle = (id: string) =>
    setSelected((before) => {
      const next = new Set(before)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const open = (item: Item) =>
    ui.go(
      item.kind === "issue"
        ? { name: "issue", issueId: item.id }
        : item.kind === "project"
          ? { name: "project", projectId: item.id, tab: "overview" }
          : { name: "document", documentId: item.id },
    )
  const restore = () => {
    if (ui.perform(() => restoreItems(ws, targets))) setSelected(new Set())
  }
  const purge = () =>
    ui.open(
      <Confirm
        title={`Delete ${what} for good?`}
        text={`${targets.length === 1 ? "Its" : "Their"} comments and history go too. This cannot be undone.`}
        action="Delete for good"
        onConfirm={() => {
          purgeIssues(
            ws,
            targets.map((item) => item.id),
          )
          setSelected(new Set())
          // Not ui.perform, which would offer to undo this.
          ui.toast(`Deleted ${what} for good`)
        }}
      />,
    )
  const group = tab === "trash" ? "Trash" : "Archive"
  useCommands(
    [
      { id: "archive.open", title: "Open", keys: ["return"], hint: "open", group, run: () => open(current) },
      { id: "archive.restore", title: `Restore ${what}`, keys: ["r"], hint: "restore", group, run: restore },
      { id: "archive.select", title: "Select", keys: ["x"], hint: "select", group, run: () => toggle(current.id) },
      {
        id: "archive.select-down",
        title: "Select and move down",
        keys: ["shift+down", "shift+j"],
        group,
        run: () => {
          toggle(current.id)
          cursor.move(1)
        },
      },
      {
        id: "archive.select-all",
        title: "Select all",
        keys: ["ctrl+a"],
        group,
        run: () => setSelected(new Set(items.map((item) => item.id))),
      },
      {
        id: "archive.preview",
        title: preview ? "Hide the preview" : "Preview",
        keys: ["space"],
        hint: "preview",
        group,
        run: () => setPreview(!preview),
      },
      {
        id: "archive.purge",
        title: `Delete ${what} for good`,
        keys: ["shift+delete"],
        hint: "remove",
        group,
        when: tab === "trash",
        run: purge,
      },
      {
        id: "archive.escape",
        title: "Back",
        keys: ["escape"],
        hidden: true,
        run: () => (picked.length > 0 ? setSelected(new Set()) : ui.back()),
      },
    ],
    { priority: 1 },
  )
  return (
    <Split pane={preview && <ItemPreview item={current} />}>
      <ItemList
        tab={tab}
        items={items}
        cursor={current.id}
        selected={selected}
        onPoint={cursor.point}
        onOpen={open}
        onSelect={toggle}
      />
    </Split>
  )
}

interface ItemListProps {
  tab: TabId
  items: Item[]
  cursor: string
  selected: ReadonlySet<string>
  onPoint: (id: string) => void
  onOpen: (item: Item) => void
  onSelect: (id: string) => void
}

function ItemList({ tab, items, cursor, selected, onPoint, onOpen, onSelect }: ItemListProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  // Headings are for telling kinds apart, so a list with only issues has none.
  const headed = items.some((item) => item.kind !== "issue")
  const rows = items.flatMap((item, i): (Item | string)[] => {
    const starts = headed && item.kind !== items[i - 1]?.kind
    return starts ? [...(i > 0 ? [""] : []), HEADINGS[item.kind], item] : [item]
  })
  const keyWidth = Math.max(0, ...items.map((item) => (item.kind === "issue" ? nameOf(ws, item).length + 1 : 0)))
  const verb = tab === "trash" ? "deleted" : "archived"
  return (
    <VirtualList
      count={rows.length}
      cursor={rows.findIndex((row) => typeof row !== "string" && row.id === cursor)}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]!
        if (typeof row === "string") {
          return <Line width={inner} segs={[{ text: row && ` ${row}`, bold: true }]} />
        }
        const on = row.id === cursor
        const picked = selected.has(row.id)
        const age = formatAge(row.at, now)
        return (
          <Line
            width={inner}
            bg={on ? theme.cursor : picked ? theme.marked : undefined}
            onClick={() => onPoint(row.id)}
            onDoubleClick={() => onOpen(row)}
            segs={[
              { text: picked ? " ✓ " : on ? " ▸ " : "   ", fg: theme.accent, onClick: () => onSelect(row.id) },
              ...itemSegs(ws, theme, row, keyWidth, on),
              { text: "  " },
              { text: `${verb} `, fg: theme.faint, drop: 1 },
              { text: age === "now" ? "just now" : `${age} ago`, width: 9, align: "right", fg: theme.soft },
              { text: " " },
            ]}
          />
        )
      }}
    />
  )
}

function itemSegs(ws: Workspace, theme: Theme, item: Item, keyWidth: number, on: boolean): Seg[] {
  const name = (text: string): Seg => ({ text, grow: true, min: 40, bold: on })
  if (item.kind === "issue")
    return [
      { text: issueKey(ws, item.row), width: keyWidth, fg: theme.faint },
      statusSeg(ws, theme, statusOf(ws, item.row)),
      { text: " " },
      name(item.row.title),
    ]
  if (item.kind === "project") return [projectGlyph(theme, item.row), { text: " " }, name(item.row.name)]
  return [{ text: "≡ ", fg: theme.hues[item.row.hue] }, name(item.row.title)]
}

function ItemPreview({ item }: { item: Item }) {
  if (item.kind === "issue") return <IssuePreview issueId={item.id} />
  if (item.kind === "document") return <DocumentPreview document={item.row} />
  return <ProjectPreview project={item.row} />
}

function ProjectPreview({ project }: { project: Project }) {
  const { ws } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const inner = width - 3
  const issues = ws.where("issues", "projectId", project.id).length
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={2} overflow="hidden">
      <Line
        width={inner}
        segs={[
          projectGlyph(theme, project),
          { text: ` ${project.name}`, bold: true, grow: true },
          { text: plural(issues, "issue"), fg: theme.faint },
        ]}
      />
      {wrapText(project.summary, inner, 3).map((text, i) => (
        <Line key={i} width={inner} segs={[{ text, fg: theme.soft }]} />
      ))}
      <Line width={inner} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
      <Markdown text={project.description} width={inner} />
    </box>
  )
}
