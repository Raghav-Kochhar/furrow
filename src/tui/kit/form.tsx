import { useState, type ReactNode } from "react"
import { useClose, useServices, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "./dialog.tsx"
import { Line, textWidth, type Seg, type Segs } from "./line.tsx"

export type FormField = {
  label: string
  /** Starts a group of fields: a blank row goes above it. */
  gap?: boolean
} & (
  | {
      value: string
      onChange: (value: string) => void
      placeholder?: string
      /** Why the text cannot be saved: "A view needs a name". Saving says it and puts the cursor here. */
      problem?: string | false
      /** What the app reads in the text, at the right end: the date that "fri" means. */
      aside?: Seg
    }
  /** A value that is chosen in a menu or edited elsewhere. */
  | { shown: Segs; onPick: () => void }
)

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

/** A dialog with one row per field. tab moves on, enter does too, and saves when the last field is a text. */
export function Form({ title, fields, verb, onSave, below, paused = false }: FormProps) {
  const { ui } = useServices()
  const close = useClose()
  const [index, setIndex] = useState(() => fields.findIndex((entry) => "value" in entry))
  const field = fields[index]!
  const step = (by: number) => setIndex((index + by + fields.length) % fields.length)
  const save = () => {
    for (const [i, entry] of fields.entries()) {
      if (!("value" in entry) || !entry.problem) continue
      setIndex(i)
      return ui.toast(entry.problem, { tone: "danger" })
    }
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
  const gaps = fields.filter((entry) => entry.gap).length
  return (
    <Dialog
      title={title}
      width={76}
      height={fields.length + gaps + (below ? below.height + 1 : 0)}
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
  const aside = "value" in field && field.aside
  const asideWidth = aside ? textWidth(aside.text) + 1 : 0
  const press = () => {
    onFocus()
    if ("onPick" in field) field.onPick()
  }
  return (
    <>
      {field.gap && <Line width={width} segs={[]} />}
      {"value" in field && on ? (
        <box flexDirection="row" width={width} height={1} flexShrink={0} backgroundColor={theme.cursor}>
          <Line width={LABEL_WIDTH} segs={label} />
          <Field
            value={field.value}
            onChange={field.onChange}
            placeholder={field.placeholder}
            width={width - LABEL_WIDTH - asideWidth}
            focused
          />
          {aside && <Line width={asideWidth} segs={[{ text: " " }, aside]} />}
        </box>
      ) : (
        <Line
          width={width}
          bg={on ? theme.cursor : undefined}
          onClick={press}
          segs={[
            ...label,
            ...("shown" in field
              ? field.shown
              : [
                  {
                    text: field.value || (field.placeholder ?? ""),
                    fg: field.value ? theme.text : theme.faint,
                    grow: true,
                  },
                  aside && { text: " " },
                  aside,
                ]),
          ]}
        />
      )}
    </>
  )
}

function Rule() {
  const theme = useTheme()
  const { width } = useSize()
  return <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
}
