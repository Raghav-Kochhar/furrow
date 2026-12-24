// A status update of a project or an initiative as a part of a Page, with its comments, and the editor for one.

import { useEffect, useState, type ReactNode } from "react"
import { deleteUpdate, editUpdate } from "../../core/actions/projects.ts"
import { HEALTH } from "../../core/model.ts"
import type { Health, Update } from "../../core/schema.ts"
import { clamp } from "../../core/util.ts"
import { SizeProvider, useNow, useServices, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import {
  MarkdownEditor,
  PROSE_WIDTH,
  UnsavedLine,
  UnsavedText,
  draftKey,
  draftOf,
  useDraft,
  type PageEditor,
} from "../kit/editor.tsx"
import { healthSegs } from "../kit/glyphs.ts"
import { Line, type Seg } from "../kit/line.tsx"
import { Markdown } from "../kit/markdown.tsx"
import { Stop } from "../kit/page.tsx"
import { INDENT, Reactions, authorSegs, useEntryCommands } from "./entry.tsx"
import { CommentField, Thread, commentName, threadsOf } from "./thread.tsx"

/** A status update: health, author and age in one row, then the text and the reactions. */
export function UpdateView({ update, width }: { update: Update; width: number }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  return (
    <>
      <Line
        width={width}
        segs={[
          ...healthSegs(theme, update.health).map((seg) => ({ ...seg, bold: true })),
          { text: "   " },
          ...authorSegs(ws, theme, update, now),
        ]}
      />
      <Markdown text={update.body} width={Math.min(width, PROSE_WIDTH)} />
      <Reactions entry={update} width={width} />
    </>
  )
}

/** An update with its comments. */
export function UpdateStop({ page, update }: { page: PageEditor; update: Update }) {
  const { ws, ui } = useServices()
  const { width: room, height } = useSize()
  const width = Math.min(room, PROSE_WIDTH)
  const name = `update.${update.id}`
  const draft = useDraft(name)
  const commands = useEntryCommands(
    update,
    () => page.edit(name, update.id),
    () => ui.perform(() => deleteUpdate(ws, update.id)),
  )
  const inner = { width: width - INDENT, height }
  return (
    <>
      <Stop
        id={update.id}
        commands={[
          {
            id: "update.comment",
            title: "Comment on the update",
            keys: ["return"],
            hint: "comment",
            group: "Update",
            run: () => page.edit(commentName(update.id), commentName(update.id)),
          },
          ...commands,
          draft.discard,
        ]}
      >
        {page.editing === name ? (
          <UpdateEditor
            name={name}
            health={update.health}
            saved={update.body}
            width={width}
            height={updateHeight(height)}
            onSave={(health, text) => ui.perform(() => editUpdate(ws, update.id, health, text))}
            onClose={page.close}
          />
        ) : (
          <>
            <UpdateView update={update} width={width} />
            {draft.text !== null && <UnsavedLine draft={draft} width={width} keys="e" />}
          </>
        )}
      </Stop>
      <box flexDirection="column" flexShrink={0} paddingLeft={INDENT}>
        <SizeProvider value={inner}>
          {threadsOf(ws, update.id).map((thread) => (
            <box key={thread.root.id} flexDirection="column" flexShrink={0}>
              <Line width={inner.width} segs={[]} />
              <Thread page={page} {...thread} />
            </box>
          ))}
          <CommentField page={page} subject="update" subjectId={update.id} quiet />
        </SizeProvider>
      </box>
    </>
  )
}

/** Rows for the text of an update on a page of this height. */
export const updateHeight = (pageHeight: number) => clamp(pageHeight - 6, 4, 18)

/** The part of a page with a new update. */
export const NEW_UPDATE = "new-update"
export const newUpdateName = (subjectId: string) => `update.new.${subjectId}`

interface NewUpdateProps {
  subjectId: string
  /** Opens the editor again. */
  onContinue: () => void
  /** The editor, where it is part of the page and open. */
  children?: ReactNode
}

/** A new update that is being written or was not finished. Nothing without one. */
export function NewUpdate({ subjectId, onContinue, children }: NewUpdateProps) {
  const { width: room } = useSize()
  const width = Math.min(room, PROSE_WIDTH)
  const draft = useDraft(newUpdateName(subjectId))
  if (!children && draft.text === null) return null
  return (
    <>
      <Stop
        id={NEW_UPDATE}
        commands={[
          {
            id: "update.continue",
            title: "Continue the update",
            keys: ["return"],
            hint: "write",
            group: "Update",
            run: onContinue,
          },
          draft.discard,
        ]}
      >
        <Line width={width} segs={[{ text: "New update", bold: true }]} />
        {children || <UnsavedText draft={draft} width={width} onContinue={onContinue} />}
      </Stop>
      <Line width={width} segs={[]} />
    </>
  )
}

interface UpdateEditorProps {
  /** Names the text in memory while it is not saved. */
  name: string
  /** The health to start with. */
  health: Health
  saved?: string
  width: number
  height: number
  /** Returns false to keep editing, for example after an error. */
  onSave: (health: Health, text: string) => boolean
  onClose: () => void
}

/** The health as a row of choices, and the text below it. The chosen health waits together with unsaved text. */
export function UpdateEditor({ name, health: start, saved, width, height, onSave, onClose }: UpdateEditorProps) {
  const { ui } = useServices()
  const theme = useTheme()
  const memoryKey = draftKey(`${name}.health`)
  const [health, setHealth] = useState(
    () => (draftOf(ui, name) === null ? undefined : (ui.memory.get(memoryKey) as Health | undefined)) ?? start,
  )
  useEffect(() => {
    ui.memory.set(memoryKey, health)
    return () => {
      if (draftOf(ui, name) === null) ui.memory.delete(memoryKey)
    }
  }, [ui, name, memoryKey, health])
  const step = (by: number) => {
    const at = HEALTH.findIndex((entry) => entry.value === health)
    setHealth(HEALTH[(at + by + HEALTH.length) % HEALTH.length]!.value)
  }
  useCommands(
    [
      { id: "update.health", title: "Next health", keys: ["tab"], hint: "health", hidden: true, run: () => step(1) },
      { id: "update.health-back", title: "Previous health", keys: ["shift+tab"], hidden: true, run: () => step(-1) },
    ],
    { typing: true, priority: 3 },
  )
  return (
    <>
      <Line
        width={width}
        segs={[
          ...HEALTH.flatMap(({ value }): Seg[] => {
            const on = value === health
            const surface = { bg: on ? theme.cursor : undefined, bold: on, onClick: () => setHealth(value) }
            const [mark, name] = healthSegs(theme, value) as [Seg, Seg]
            return [
              { ...mark, text: ` ${mark.text}`, ...surface },
              { ...name, text: `${name.text} `, fg: on ? theme.text : theme.faint, ...surface },
              { text: "  " },
            ]
          }),
          { text: "", grow: true },
          { text: "tab", fg: theme.accent, bold: true, drop: 1 },
          { text: " health ", fg: theme.faint, drop: 1 },
        ]}
      />
      <MarkdownEditor
        name={name}
        saved={saved}
        placeholder="What changed, what is next, and what is in the way"
        width={width}
        height={height}
        fileName="update.md"
        onSave={(text) => onSave(health, text)}
        onClose={onClose}
      />
    </>
  )
}
