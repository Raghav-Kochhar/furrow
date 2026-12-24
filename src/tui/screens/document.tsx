import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core"
import { useRef } from "react"
import { updateDocument } from "../../core/actions/organize.ts"
import type { Document } from "../../core/schema.ts"
import { formatAge } from "../../core/util.ts"
import { SizeProvider, useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { MarkdownEditor } from "../kit/editor.tsx"
import { avatarSeg, initiativeGlyph, projectGlyph } from "../kit/glyphs.ts"
import { Line, wrapText, type Seg, type Segs } from "../kit/line.tsx"
import { Markdown } from "../kit/markdown.tsx"
import { Page, Stop } from "../kit/page.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { useDocumentCommands } from "./document/commands.tsx"
import { DocumentComments, WRITING_STOP, type Writing } from "./document/comments.tsx"
import { Outline, OutlineMenu } from "./document/outline.tsx"
import { readingMinutes, splitSections, type Section } from "./document/text.ts"

/** The memory key that says whether a document is open for editing. Set it before opening a new document. */
export const EDITING = (documentId: string) => `document.${documentId}.editing`

/** The widest that text stays comfortable to read. */
const TEXT_WIDTH = 92
/** What the page takes from its width for the cursor bar and the scrollbar. */
const PAGE_EDGES = 3
const OUTLINE_WIDTH = 30
/** The narrowest screen that shows the outline. */
const OUTLINE_MIN_WIDTH = 108

export function DocumentScreen({ documentId }: { documentId: string }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const { ui } = useServices()
  const document = ws.get("documents", documentId)
  if (!document) return <Empty title="This document is gone" text="It was deleted." />
  const project = ws.get("projects", document.projectId)
  const initiative = ws.get("initiatives", document.initiativeId)
  const team = ws.get("teams", document.teamId)
  const home: Seg[] = project
    ? [
        projectGlyph(theme, project),
        {
          text: ` ${project.name}`,
          fg: theme.soft,
          onClick: () => ui.go({ name: "project", projectId: project.id, tab: "overview" }),
        },
      ]
    : initiative
      ? [
          initiativeGlyph(theme, initiative),
          {
            text: ` ${initiative.name}`,
            fg: theme.soft,
            onClick: () => ui.go({ name: "initiative", initiativeId: initiative.id }),
          },
        ]
      : team
        ? [
            { text: "■", fg: theme.hues[team.hue] },
            { text: ` ${team.name}`, fg: theme.soft },
          ]
        : []
  return (
    <Screen
      title={[
        { text: "≡ ", fg: theme.hues[document.hue] },
        { text: document.title, bold: true },
      ]}
      meta={[document.archivedAt !== null && { text: "archived", fg: theme.warn }]}
    >
      <DocumentPage document={document} home={home} />
    </Screen>
  )
}

function DocumentPage({ document, home }: { document: Document; home: Seg[] }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const pageId = `document.${document.id}`
  const [editing, setEditing] = useMemory(EDITING(document.id), false)
  // Text that was not saved waits here until the user edits the document again.
  const [unsaved, setUnsaved] = useMemory<string | null>(`${pageId}.unsaved`, null)
  const [writing, setWriting] = useMemory<Writing>(`${pageId}.writing`, null)
  // The page keeps its cursor under this key, so changing it moves the cursor.
  const stopKey = `${pageId}.stop`
  const [, setStop] = useMemory(stopKey, "")
  const currentStop = () => (ui.memory.get(stopKey) as string | undefined) ?? ""
  const beforeWriting = useRef("")
  const frame = useRef<BoxRenderable>(null)
  const parts = useRef(new Map<string, BoxRenderable>())

  const sections = splitSections(document.body)
  const headings = sections.filter((section) => section.level > 0)
  const outlined = width >= OUTLINE_MIN_WIDTH && headings.length > 1
  const room = outlined ? width - OUTLINE_WIDTH : width
  const page = { width: Math.min(TEXT_WIDTH + PAGE_EDGES, room), height }
  const margin = Math.floor((room - page.width) / 2)

  const scroller = () => frame.current!.getChildren()[0] as ScrollBoxRenderable
  const jump = (sectionId: string) => {
    setStop(sectionId)
    scroller().scrollChildIntoView(parts.current.get(sectionId)!, { align: "start", inset: 1 })
  }
  /** Finds the section with the cursor, or the one at the top when the user scrolled away from the cursor. */
  const reading = () => {
    const { y, height: rows } = scroller().viewport
    const cursor = currentStop()
    const own = parts.current.get(cursor)
    const visible = own && own.y < y + rows && own.y + own.height > y
    const above = headings.findLast((section) => (parts.current.get(section.id)?.y ?? Infinity) <= y + 1)
    return visible ? cursor : (above?.id ?? "")
  }
  const write = (next: Writing) => {
    beforeWriting.current = currentStop()
    setWriting(next)
    setStop(WRITING_STOP)
  }
  const finishWriting = (addedId: string) => {
    setWriting(null)
    setStop(addedId || beforeWriting.current)
  }
  const save = (text: string) => {
    if (text !== document.body && !ui.perform(() => updateDocument(ws, document.id, { body: text }))) return false
    setUnsaved(null)
    setEditing(false)
  }
  const cancel = (text: string) => {
    const changed = text !== document.body
    setUnsaved(changed ? text : null)
    setEditing(false)
    if (changed) ui.toast("Kept what you wrote. Press e to go on")
  }

  useDocumentCommands(document)
  const group = "Document"
  useCommands(
    [
      {
        id: "document.edit",
        title: "Edit the text",
        keys: ["e", "return"],
        hint: "edit",
        group,
        run: () => setEditing(true),
      },
      {
        id: "document.discard",
        title: "Discard unsaved text",
        keys: ["shift+e"],
        group,
        when: unsaved !== null,
        run: () => {
          setUnsaved(null)
          ui.toast("Discarded the unsaved text")
        },
      },
      {
        id: "document.outline",
        title: "Jump to a heading",
        keys: ["o"],
        hint: "outline",
        group,
        when: headings.length > 0,
        run: () => ui.open(<OutlineMenu headings={headings} reading={reading()} onJump={jump} />),
      },
      {
        id: "document.comment",
        title: "Write a comment",
        keys: ["n"],
        hint: "comment",
        group,
        run: () => write({ kind: "new" }),
      },
    ],
    { priority: 1 },
  )

  const inner = page.width - PAGE_EDGES
  const head = <Heading document={document} home={home} unsaved={unsaved !== null} />
  if (editing) {
    const titleRows = wrapText(document.title, inner, 3).length
    return (
      <box flexDirection="column" marginLeft={margin} paddingLeft={PAGE_EDGES - 1} width={page.width} height={height}>
        <SizeProvider value={{ width: inner, height }}>{head}</SizeProvider>
        <MarkdownEditor
          initial={unsaved ?? document.body}
          placeholder="Write in Markdown. Start a line with # for a heading."
          width={inner}
          height={Math.max(3, height - titleRows - 5)}
          fileName="document.md"
          onSave={save}
          onCancel={cancel}
        />
      </box>
    )
  }
  return (
    <box flexDirection="row" width={width} height={height}>
      <box ref={frame} marginLeft={margin} width={page.width} height={height}>
        <SizeProvider value={page}>
          <Page id={pageId}>
            <Stop id="title">{head}</Stop>
            {sections.map((section) => (
              <Stop key={section.id} id={section.id}>
                <SectionText
                  section={section}
                  attach={(box) => {
                    if (box) parts.current.set(section.id, box)
                    else parts.current.delete(section.id)
                  }}
                />
              </Stop>
            ))}
            {sections.length === 0 && (
              <Stop id="empty">
                <Line
                  width={inner}
                  segs={[
                    { text: "Nothing written yet. Press ", fg: theme.faint },
                    { text: "e", fg: theme.accent, bold: true },
                    { text: " to start.", fg: theme.faint },
                  ]}
                />
              </Stop>
            )}
            <DocumentComments
              documentId={document.id}
              writing={writing}
              onWrite={write}
              onDone={finishWriting}
              onPoint={(id) => setStop(id ?? sections.at(-1)?.id ?? "title")}
            />
          </Page>
        </SizeProvider>
      </box>
      {outlined && (
        <box position="absolute" right={0} top={0} width={OUTLINE_WIDTH} height={height}>
          <SizeProvider value={{ width: OUTLINE_WIDTH, height }}>
            <Outline headings={headings} read={reading} onJump={jump} />
          </SizeProvider>
        </box>
      )}
    </box>
  )
}

function SectionText({ section, attach }: { section: Section; attach: (box: BoxRenderable | null) => void }) {
  const { width } = useSize()
  return (
    <box ref={attach} flexDirection="column" flexShrink={0} paddingBottom={1}>
      <Markdown text={section.text} width={width} />
    </box>
  )
}

/** The title with a quiet line about who wrote it, and a rule. */
function Heading({ document, home, unsaved }: { document: Document; home: Seg[]; unsaved: boolean }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width } = useSize()
  const author = ws.get("users", document.creatorId)
  const editor = ws.get("users", document.updatedById)
  const by = editor && editor !== author ? ` by ${editor.name}` : ""
  const facts: Segs = [
    avatarSeg(theme, author),
    { text: ` ${author?.name ?? "Someone"}`, fg: theme.soft },
    { text: "   " },
    ...home,
    { text: home.length > 0 ? "   " : "" },
    { text: `edited ${formatAge(document.updatedAt, now)} ago${by}`, fg: theme.faint, drop: 2 },
    { text: "", grow: true },
    unsaved && { text: "unsaved text  ", fg: theme.warn },
    { text: `${readingMinutes(document.body)} min read`, fg: theme.faint, drop: 1 },
  ]
  return (
    <box flexDirection="column" flexShrink={0}>
      <Line width={width} segs={[]} />
      {wrapText(document.title, width, 3).map((text, i) => (
        <Line key={i} width={width} segs={[{ text, bold: true, fg: theme.accent }]} />
      ))}
      <Line width={width} segs={facts} />
      <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
      <Line width={width} segs={[]} />
    </box>
  )
}
