import {
  decodePasteBytes,
  type EditBufferRenderable,
  type MouseEvent,
  type PasteEvent,
  type TextareaRenderable,
} from "@opentui/core"
import { useRef, useState, type ReactNode, type Ref } from "react"
import { SizeProvider, useClose, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { keySeg } from "./glyphs.ts"
import { Line, wrapText, type Segs } from "./line.tsx"
import { useProgress } from "./motion.ts"

interface DialogProps {
  title: string
  /** Outer width. The dialog shrinks on small screens. */
  width: number
  /** Rows of content, without the title and the footer. */
  height: number
  /** Key hints in the bottom row: [["enter", "apply"]]. */
  hints?: [key: string, label: string][]
  /** Text at the right end of the title row. */
  aside?: Segs
  /** Runs instead of closing when the user presses escape or clicks outside. */
  onEscape?: () => void
  children: ReactNode
}

/** A panel in the upper middle of the screen. Its children get the inner size from useSize. */
export function Dialog({ title, width, height, hints = [], aside = [], onEscape, children }: DialogProps) {
  const theme = useTheme()
  const screen = useSize()
  const close = useClose()
  const appear = useProgress(140)
  const leave = onEscape ?? close
  useCommands([{ id: "dialog.close", title: "Close", keys: ["escape"], hidden: true, run: leave }], {
    typing: true,
    priority: -1,
  })

  const outer = Math.min(width, screen.width - 4)
  const inner = outer - 4
  const rows = Math.min(height, screen.height - 6)
  const top = Math.max(1, Math.floor((screen.height - rows - 4) * 0.3))
  const footer: Segs = hints.flatMap(([key, label]) => [keySeg(theme, key), { text: ` ${label}   `, fg: theme.faint }])
  return (
    <box position="absolute" left={0} top={0} width={screen.width} height={screen.height} onMouseDown={leave}>
      <box
        position="absolute"
        left={Math.floor((screen.width - outer) / 2)}
        top={top + Math.round((1 - appear) * 2)}
        width={outer}
        height={rows + 4}
        opacity={0.35 + appear * 0.65}
        backgroundColor={theme.raised}
        border
        borderStyle="rounded"
        borderColor={theme.edge}
        borderTopStyle="heavy"
        borderTopColor={theme.accent}
        paddingX={1}
        onMouseDown={(event: MouseEvent) => event.stopPropagation()}
      >
        <Line width={inner} segs={[{ text: title, bold: true, grow: true }, ...aside]} />
        <SizeProvider value={{ width: inner, height: rows }}>
          <box width={inner} height={rows} flexDirection="column" overflow="hidden">
            {children}
          </box>
        </SizeProvider>
        <Line width={inner} segs={footer} />
      </box>
    </box>
  )
}

interface FieldProps {
  value: string
  onChange: (value: string) => void
  onSubmit?: () => void
  placeholder?: string
  width: number
  focused: boolean
  /** Called when the field is clicked while it has no focus. */
  onFocus?: () => void
  /** Defaults to the background of the surface around it. */
  bg?: string
}

/** One line of editable text. */
export function Field({ value, onChange, onSubmit, placeholder = "", width, focused, onFocus, bg }: FieldProps) {
  const theme = useTheme()
  const background = bg ?? "transparent"
  /** Pasted lines become one, with a space where the field would only drop the break and join two words. */
  const paste = function (this: EditBufferRenderable, event: PasteEvent) {
    event.preventDefault()
    this.insertText(
      decodePasteBytes(event.bytes)
        .trim()
        .replace(/\s*[\r\n]+\s*/g, " "),
    )
  }
  return (
    <input
      onPaste={paste}
      width={width}
      flexShrink={0}
      value={value}
      placeholder={placeholder}
      placeholderColor={theme.faint}
      focused={focused}
      backgroundColor={background}
      focusedBackgroundColor={background}
      textColor={theme.text}
      focusedTextColor={theme.text}
      cursorColor={theme.accent}
      onInput={onChange}
      onSubmit={() => onSubmit?.()}
      onMouseDown={onFocus}
    />
  )
}

interface TextAreaProps {
  ref?: Ref<TextareaRenderable>
  /** The text at the start. Later changes come through onChange. */
  initial: string
  onChange: (value: string) => void
  placeholder?: string
  width: number
  height: number
  focused: boolean
  /** Called when the field is clicked while it has no focus. */
  onFocus?: () => void
}

/** Several lines of editable text. Register ctrl+s with useCommands and `typing` to save it. */
export function TextArea({ ref, initial, onChange, placeholder = "", width, height, focused, onFocus }: TextAreaProps) {
  const theme = useTheme()
  const own = useRef<TextareaRenderable>(null)
  const attach = (area: TextareaRenderable | null) => {
    own.current = area
    if (typeof ref === "function") ref(area)
    else if (ref) ref.current = area
  }
  return (
    <textarea
      ref={attach}
      width={width}
      height={height}
      flexShrink={0}
      initialValue={initial}
      placeholder={placeholder}
      placeholderColor={theme.faint}
      focused={focused}
      wrapMode="word"
      backgroundColor="transparent"
      focusedBackgroundColor="transparent"
      textColor={theme.text}
      focusedTextColor={theme.text}
      cursorColor={theme.accent}
      selectionBg={theme.cursor}
      onContentChange={() => onChange(own.current?.plainText ?? "")}
      onMouseDown={onFocus}
    />
  )
}

interface PromptProps {
  title: string
  initial?: string
  placeholder?: string
  /** Returns false to keep the dialog open, for example after an error. */
  onSubmit: (text: string) => boolean | void
}

/** Asks for one line of text. */
export function Prompt({ title, initial = "", placeholder, onSubmit }: PromptProps) {
  const close = useClose()
  const [text, setText] = useState(initial)
  const submit = () => {
    if (onSubmit(text.trim()) !== false) close()
  }
  return (
    <Dialog
      title={title}
      width={64}
      height={1}
      hints={[
        ["enter", "save"],
        ["esc", "cancel"],
      ]}
    >
      <PromptField text={text} onChange={setText} onSubmit={submit} placeholder={placeholder} />
    </Dialog>
  )
}

function PromptField(props: {
  text: string
  onChange: (text: string) => void
  onSubmit: () => void
  placeholder?: string
}) {
  const { width } = useSize()
  return (
    <Field
      value={props.text}
      onChange={props.onChange}
      onSubmit={props.onSubmit}
      placeholder={props.placeholder}
      width={width}
      focused
    />
  )
}

/** Asks before something that cannot be undone. */
export function Confirm({
  title,
  text,
  action,
  onConfirm,
}: {
  title: string
  text: string
  action: string
  onConfirm: () => void
}) {
  const theme = useTheme()
  const close = useClose()
  const width = Math.min(64, useSize().width - 4)
  const lines = wrapText(text, width - 4, 5)
  useCommands([
    {
      id: "confirm.yes",
      title: action,
      keys: ["return", "y"],
      hidden: true,
      run: () => {
        close()
        onConfirm()
      },
    },
  ])
  return (
    <Dialog
      title={title}
      width={width}
      height={lines.length}
      hints={[
        ["enter", action.toLowerCase()],
        ["esc", "cancel"],
      ]}
    >
      {lines.map((line, i) => (
        <Line key={i} width={width - 4} segs={[{ text: line, fg: theme.soft }]} />
      ))}
    </Dialog>
  )
}
