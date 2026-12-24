import type { TextareaRenderable } from "@opentui/core"
import { useRef, useState, type RefObject } from "react"
import type { User } from "../../core/schema.ts"
import { useServices, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import type { Theme } from "../theme/themes.ts"
import { TextArea } from "./dialog.tsx"
import { avatarSeg } from "./glyphs.ts"
import { Line, type Segs } from "./line.tsx"

/** Completes "@name" in a text area while it is active. Pass every change of the text to `track`. */
export function useMentions(area: RefObject<TextareaRenderable | null>, active: boolean) {
  const { ws } = useServices()
  const [mention, setMention] = useState<string | null>(null)
  const people = active && mention !== null ? matchPeople(ws.all("users"), mention) : []
  const complete = () => {
    // The typed text can be the start of the name instead of the handle, so it is replaced and not continued.
    for (let i = 0; i < mention!.length; i++) area.current?.deleteCharBackward()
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
  const track = (value: string) => {
    const cursor = area.current?.logicalCursor
    const before = cursor ? (value.split("\n")[cursor.row] ?? "").slice(0, cursor.col) : ""
    setMention(/(?:^|[\s(])@([a-z0-9._-]*)$/i.exec(before)?.[1] ?? null)
  }
  return { people, track }
}

/** The people that an unfinished @mention can mean. tab takes the first one. */
export function mentionSegs(theme: Theme, people: User[]): Segs {
  return [
    { text: "tab ", fg: theme.accent, bold: true },
    ...people.flatMap((user, i) => [
      avatarSeg(theme, user),
      { text: ` ${user.handle}   `, fg: i === 0 ? theme.text : theme.faint, drop: i },
    ]),
  ]
}

interface MarkdownEditorProps {
  initial: string
  placeholder?: string
  width: number
  /** Rows for the text. One more row below it shows hints and people. */
  height: number
  /** The name of the temporary file when the text is edited in another program: "NAV-12.md". */
  fileName: string
  /** Returns false to keep editing, for example after an error. */
  onSave: (text: string) => boolean | void
  /** Gets the unsaved text, so that the caller can keep it. */
  onCancel: (text: string) => void
}

/** A text field for Markdown that takes the keyboard. ctrl+s saves, escape cancels, tab completes an @mention. */
export function MarkdownEditor({
  initial,
  placeholder,
  width,
  height,
  fileName,
  onSave,
  onCancel,
}: MarkdownEditorProps) {
  const { ui, editText } = useServices()
  const theme = useTheme()
  const area = useRef<TextareaRenderable>(null)
  const [text, setText] = useState(initial)
  // The field only reads its text once, so text that comes back from another program needs a new field.
  const [round, setRound] = useState(0)
  const { people, track } = useMentions(area, true)

  const change = (value: string) => {
    setText(value)
    track(value)
  }
  const editElsewhere = async () => {
    const edited = await editText(text, fileName)
    if (edited === null) return ui.toast("The text did not change")
    setText(edited)
    setRound((n) => n + 1)
  }
  useCommands(
    [
      { id: "editor.save", title: "Save", keys: ["ctrl+s"], hint: "save", hidden: true, run: () => onSave(text) },
      {
        id: "editor.cancel",
        title: "Cancel",
        keys: ["escape"],
        hint: "cancel",
        hidden: true,
        run: () => onCancel(text),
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
                { text: " cancel ", fg: theme.faint },
              ]
        }
      />
    </box>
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
