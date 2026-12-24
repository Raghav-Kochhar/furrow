import { useState, type ReactNode } from "react"
import { useClose, useSize, useTheme } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Dialog, Field } from "../../kit/dialog.tsx"
import { Line, type Segs } from "../../kit/line.tsx"

export type FormField =
  | { label: string; value: string; onChange: (value: string) => void; placeholder?: string }
  /** A value that is chosen in a menu or edited elsewhere. */
  | { label: string; shown: Segs; onPick: () => void }

interface FormProps {
  title: string
  fields: FormField[]
  /** What saving does, in one word. */
  verb: string
  /** Returns false to keep the form open, for example after an error. */
  onSave: () => boolean
  /** More content under the fields. */
  below?: { height: number; content: ReactNode }
  /** The content below has the keyboard. */
  paused?: boolean
}

const LABEL_WIDTH = 15

/** A dialog with one row per field. tab moves on, enter does too and saves on the last text field. */
export function Form({ title, fields, verb, onSave, below, paused = false }: FormProps) {
  const close = useClose()
  const [index, setIndex] = useState(() => fields.findIndex((entry) => "value" in entry))
  const field = fields[index]!
  const step = (by: number) => setIndex((index + by + fields.length) % fields.length)
  const save = () => {
    if (onSave()) close()
  }
  const enter = () => {
    if ("onPick" in field) field.onPick()
    else if (index === fields.length - 1) save()
    else step(1)
  }
  useCommands(
    [
      { id: "form.next", title: "Next field", keys: ["tab", "down"], hidden: true, when: !paused, run: () => step(1) },
      {
        id: "form.previous",
        title: "Previous field",
        keys: ["shift+tab", "up"],
        hidden: true,
        when: !paused,
        run: () => step(-1),
      },
      { id: "form.enter", title: "Continue", keys: ["return"], hidden: true, when: !paused, run: enter },
      { id: "form.save", title: "Save", keys: ["ctrl+s"], hidden: true, when: !paused, run: save },
    ],
    { typing: true },
  )
  return (
    <Dialog
      title={title}
      width={76}
      height={fields.length + (below ? below.height + 1 : 0)}
      hints={
        paused
          ? []
          : [
              ["tab", "next"],
              ["enter", "onPick" in field ? "choose" : index === fields.length - 1 ? verb : "next"],
              ["ctrl+s", verb],
              ["esc", "cancel"],
            ]
      }
    >
      {fields.map((entry, i) => (
        <FormRow key={entry.label} field={entry} on={i === index && !paused} onFocus={() => setIndex(i)} />
      ))}
      {below && <Rule />}
      {below?.content}
    </Dialog>
  )
}

function FormRow({ field, on, onFocus }: { field: FormField; on: boolean; onFocus: () => void }) {
  const theme = useTheme()
  const { width } = useSize()
  const label: Segs = [
    { text: on ? "▸ " : "  ", fg: theme.accent },
    { text: field.label, width: LABEL_WIDTH - 2, fg: on ? theme.text : theme.faint, bold: on },
  ]
  if ("value" in field && on) {
    return (
      <box flexDirection="row" width={width} height={1} flexShrink={0} backgroundColor={theme.cursor}>
        <Line width={LABEL_WIDTH} segs={label} />
        <Field
          value={field.value}
          onChange={field.onChange}
          placeholder={field.placeholder}
          width={width - LABEL_WIDTH}
          focused
        />
      </box>
    )
  }
  const shown: Segs =
    "shown" in field
      ? field.shown
      : [{ text: field.value || (field.placeholder ?? ""), fg: field.value ? theme.text : theme.faint, grow: true }]
  const press = () => {
    onFocus()
    if ("onPick" in field) field.onPick()
  }
  return <Line width={width} bg={on ? theme.cursor : undefined} onClick={press} segs={[...label, ...shown]} />
}

function Rule() {
  const theme = useTheme()
  const { width } = useSize()
  return <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
}
