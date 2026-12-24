// Writing Markdown in place. What is not saved yet waits in memory under a name, however the user leaves the editor.

import type { TextareaRenderable } from "@opentui/core"
import { useEffect, useRef, useState, type RefObject } from "react"
import type { User } from "../../core/schema.ts"
import { clamp } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useMemory, useServices, useSize, useTheme, useUi } from "../context.tsx"
import { useCommands, type Command } from "../keys.tsx"
import type { UiStore } from "../state.ts"
import type { Theme } from "../theme/themes.ts"
import { TextArea } from "./dialog.tsx"
import { avatarSeg } from "./glyphs.ts"
import { Line, textWidth, wrapText, type Segs } from "./line.tsx"
import { Markdown } from "./markdown.tsx"
import { Stop } from "./page.tsx"

/** Where a text is in memory while it is not saved. It is also there after a restart. */
export const draftKey = (name: string) => `draft.${name}`

/** The unsaved text with this name, outside of a component. */
export function draftOf(ui: UiStore, name: string): string | null {
  return (ui.memory.get(draftKey(name)) as string | null | undefined) ?? null
}

/** The setting with the texts that were not saved when the app was closed, by their name. */
const UNSAVED = "unsavedTexts"

/** Brings back the unsaved texts of the last time, and stores those of this time when the app closes. */
export function keepDrafts(ws: Workspace, ui: UiStore): void {
  const earlier = ws.setting<Record<string, string>>(UNSAVED, {})
  for (const [name, text] of Object.entries(earlier)) ui.memory.set(draftKey(name), text)
  ui.onQuit.add(() => {
    // Another window may have stored texts since then, so only what changed in this one is written. The transaction
    // also reads what a window stored that closed at the same moment.
    ws.transact(
      "Kept unsaved texts",
      () => {
        const stored = ws.setting<Record<string, string>>(UNSAVED, {})
        const texts = { ...stored }
        for (const [name, text] of Object.entries(earlier))
          if (draftOf(ui, name) === null && stored[name] === text) delete texts[name]
        const prefix = draftKey("")
        for (const [key, text] of ui.memory) {
          const name = key.slice(prefix.length)
          if (key.startsWith(prefix) && typeof text === "string" && text !== earlier[name]) texts[name] = text
        }
        if (!Bun.deepEquals(texts, stored)) ws.setSetting(UNSAVED, texts)
      },
      { undoable: false },
    )
  })
}

export interface Draft {
  /** What the user wrote and did not save, or null. */
  text: string | null
  /** Only available while there is unsaved text. */
  discard: Command
}

/** The unsaved text of the `MarkdownEditor` with this name. */
export function useDraft(name: string): Draft {
  const { ui } = useServices()
  const [, setText] = useMemory<string | null>(draftKey(name), null)
  // Also notices text that an editor in a dialog left behind.
  const text = useUi(() => draftOf(ui, name))
  return {
    text,
    discard: {
      id: "draft.discard",
      title: "Discard the unsaved text",
      keys: ["ctrl+x"],
      group: "Writing",
      when: text !== null,
      run: () => setText(null),
    },
  }
}

interface UnsavedLineProps {
  /** Its `discard` belongs to the commands of the part that shows this line. */
  draft: Draft
  width: number
  /** The key that opens the editor again, where there is one. */
  keys?: string
}

/** Says that a text was not saved. */
export function UnsavedLine({ draft, width, keys }: UnsavedLineProps) {
  const theme = useTheme()
  return (
    <Line
      width={width}
      segs={[
        { text: "Not saved yet", fg: theme.warn },
        keys !== undefined && { text: `   ${keys}`, fg: theme.accent, bold: true },
        keys !== undefined && { text: " continue", fg: theme.faint },
        { text: "   ctrl+x", fg: theme.accent, bold: true, onClick: draft.discard.run },
        { text: " discard", fg: theme.faint, onClick: draft.discard.run },
      ]}
    />
  )
}

/** The beginning of an unsaved text where its editor was. */
export function UnsavedText({ draft, width, onContinue }: { draft: Draft; width: number; onContinue: () => void }) {
  const theme = useTheme()
  return (
    <>
      {wrapText(draft.text ?? "", width - 2, 3).map((line, i) => (
        <Line
          key={i}
          width={width}
          bg={theme.well}
          onClick={onContinue}
          segs={[{ text: ` ${line}`, fg: theme.soft }]}
        />
      ))}
      <UnsavedLine draft={draft} width={width} keys="enter" />
    </>
  )
}

/** The editors of a `Page` and its cursor. */
export interface PageEditor {
  /** The name of the text whose editor is open. Only one is at a time, because it takes the keyboard. */
  editing: string | null
  /** Opens an editor and moves the cursor to the part of the page that holds it. */
  edit: (name: string, stop: string) => void
  close: () => void
  goTo: (stop: string) => void
  /** Moves the cursor from a part that disappears to the next one of `stops`, or to the one before. */
  leave: (gone: string, stops: string[]) => void
}

const editorKey = (pageId: string) => `${pageId}.editor`
const stopKey = (pageId: string) => `${pageId}.stop`

/** Use it in the component that draws the `Page` with this id. */
export function usePageEditor(pageId: string): PageEditor {
  const { ui } = useServices()
  const [editing, setEditing] = useMemory<string | null>(editorKey(pageId), null)
  const [, goTo] = useMemory(stopKey(pageId), "")
  // Coming back to a page shows what was not saved, and not an editor that takes the keyboard.
  useEffect(() => () => void ui.memory.delete(editorKey(pageId)), [ui, pageId])
  return {
    editing,
    edit: (name, stop) => {
      goTo(stop)
      setEditing(name)
    },
    close: () => setEditing(null),
    goTo,
    leave: (gone, stops) => {
      const at = stops.indexOf(gone)
      const next = stops[at + 1] ?? stops[at - 1]
      if (next) goTo(next)
    },
  }
}

/** Opens an editor on a page that the user goes to next. */
export function editOnPage(ui: UiStore, pageId: string, name: string, stop: string): void {
  ui.memory.set(editorKey(pageId), name)
  ui.memory.set(stopKey(pageId), stop)
}

/** Completes "@name" in a text area while it is active. Call `track` after every change of the text. */
export function useMentions(area: RefObject<TextareaRenderable | null>, active: boolean) {
  const { ws } = useServices()
  const [mention, setMention] = useState<string | null>(null)
  const people = active && mention !== null ? matchPeople(ws.all("users"), mention) : []
  const complete = () => {
    // The typed text can be the start of the name instead of the handle, so it is replaced and not continued.
    for (const _ of mention!) area.current?.deleteCharBackward()
    area.current?.insertText(`${people[0]!.handle} `)
    setMention(null)
  }
  useCommands(
    [
      {
        id: "editor.complete",
        title: "Complete the name",
        keys: ["tab"],
        hidden: true,
        when: people.length > 0,
        run: complete,
      },
    ],
    { typing: true, priority: 4 },
  )
  const track = () => {
    const before = area.current?.getTextRange(0, area.current.cursorOffset) ?? ""
    setMention(/(?:^|[\s(])@([\p{L}\p{N}._-]*)$/u.exec(before)?.[1] ?? null)
  }
  return { people, track }
}

/** The people that an unfinished @mention can mean. tab takes the first one. */
export function mentionSegs(theme: Theme, people: User[]): Segs {
  return [
    { text: "tab ", fg: theme.accent, bold: true },
    ...people.flatMap((user, i) => [
      { ...avatarSeg(theme, user), drop: i },
      { text: ` ${user.handle}   `, fg: i === 0 ? theme.text : theme.faint, drop: i },
    ]),
  ]
}

interface MarkdownEditorProps {
  /** Names the text in memory while it is not saved: "issue.<id>.description". */
  name: string
  /** The text as it is stored now, or what a new text starts with. */
  saved?: string
  placeholder: string
  width: number
  /** Rows for the text. One more row below it shows hints and people. */
  height: number
  /** The name of the temporary file when the text is edited in another program: "NAV-12.md". */
  fileName: string
  /** Returns false to keep editing, for example after an error. */
  onSave: (text: string) => boolean
  /** Runs after saving and on escape, which keeps the text in memory. */
  onClose: (saved: boolean) => void
}

/** A text field for Markdown that takes the keyboard. ctrl+s saves, escape leaves, tab completes an @mention. */
export function MarkdownEditor(props: MarkdownEditorProps) {
  const { name, saved = "", placeholder, width, height, fileName, onSave, onClose } = props
  const { ui, editText } = useServices()
  const theme = useTheme()
  const area = useRef<TextareaRenderable>(null)
  const [draft, setDraft] = useMemory<string | null>(draftKey(name), null)
  const text = draft ?? saved
  // The field only reads its text once, so text that comes back from another program needs a new field.
  const [round, setRound] = useState(0)
  const { people, track } = useMentions(area, true)

  const keep = (value: string) => setDraft(value.trim() === saved.trim() ? null : value)
  const change = (value: string) => {
    keep(value)
    track()
  }
  const save = () => {
    if (!onSave(text)) return
    setDraft(null)
    onClose(true)
  }
  const editElsewhere = async () => {
    const edited = await editText(text, fileName)
    if (edited === null) return ui.toast("The text did not change")
    keep(edited)
    setRound((n) => n + 1)
  }
  useCommands(
    [
      { id: "editor.save", title: "Save", keys: ["ctrl+s"], hint: "save", hidden: true, run: save },
      {
        id: "editor.close",
        title: "Close",
        keys: ["escape"],
        hint: "close",
        hidden: true,
        run: () => onClose(false),
      },
      {
        id: "editor.external",
        title: "Open in your editor",
        keys: ["ctrl+e"],
        hint: "editor",
        hidden: true,
        run: () => void editElsewhere(),
      },
    ],
    { typing: true, priority: 3 },
  )
  return (
    <box flexDirection="column" width={width} flexShrink={0} backgroundColor={theme.well}>
      <TextArea
        key={round}
        ref={area}
        initial={text}
        onChange={change}
        placeholder={placeholder}
        width={width}
        height={height}
        focused
      />
      <Line
        width={width}
        segs={
          people.length > 0
            ? mentionSegs(theme, people)
            : [
                { text: "", grow: true },
                { text: "Markdown  ", fg: theme.faint, drop: 2 },
                { text: "ctrl+s", fg: theme.accent, bold: true },
                { text: " save  ", fg: theme.faint },
                { text: "esc", fg: theme.accent, bold: true },
                { text: " close ", fg: theme.faint },
              ]
        }
      />
    </box>
  )
}

interface DescriptionStopProps {
  page: PageEditor
  name: string
  saved: string
  placeholder: string
  fileName: string
  /** The heading of its command in the help screen. */
  group: string
  onSave: (text: string) => boolean
}

/** Longer lines are hard to read. */
export const PROSE_WIDTH = 100

/** The part of a page with a description that is edited in place. */
export function DescriptionStop({ page, name, saved, group, ...editor }: DescriptionStopProps) {
  const theme = useTheme()
  const { width: room, height } = useSize()
  const width = Math.min(room, PROSE_WIDTH)
  const draft = useDraft(name)
  const text = draft.text ?? saved
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidth(line) / width)), 0)
  const edit = () => page.edit(name, "description")
  return (
    <Stop
      id="description"
      commands={[
        {
          id: "description.edit",
          title: "Edit the description",
          keys: ["return"],
          hint: text ? "edit" : "write",
          group,
          run: edit,
        },
        draft.discard,
      ]}
    >
      {page.editing === name ? (
        <MarkdownEditor
          {...editor}
          name={name}
          saved={saved}
          width={width}
          height={clamp(lines + 1, Math.min(8, height - 4), height - 4)}
          onClose={page.close}
        />
      ) : (
        <>
          {draft.text !== null && <UnsavedLine draft={draft} width={width} keys="enter" />}
          {text ? (
            <Markdown text={text} width={width} />
          ) : (
            <Line width={width} onDoubleClick={edit} segs={[{ text: "Write a description…", fg: theme.faint }]} />
          )}
        </>
      )}
    </Stop>
  )
}

function matchPeople(users: readonly User[], typed: string): User[] {
  const text = typed.toLowerCase()
  return users
    .filter(
      (user) => user.active && (user.handle.toLowerCase().startsWith(text) || user.name.toLowerCase().startsWith(text)),
    )
    .slice(0, 5)
}
