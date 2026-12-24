import { useState } from "react"
import { createWorkspace } from "../../core/actions/organize.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useClose, useServices, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "../kit/dialog.tsx"
import { Line } from "../kit/line.tsx"

const FIELDS = [
  { id: "name", label: "Workspace", hint: "Harbor Works" },
  { id: "userName", label: "Your name", hint: "Sam Reyes" },
  { id: "teamName", label: "First team", hint: "Product" },
  { id: "teamKey", label: "Its key", hint: "PRO, the start of every issue key" },
] as const

type FieldId = (typeof FIELDS)[number]["id"]

/** Asks for the four things a new workspace needs. `prepare` runs first, for example to clear the old one. */
export function NewWorkspace({ prepare }: { prepare?: (ws: Workspace) => void }) {
  const { ws, ui } = useServices()
  const close = useClose()
  const [values, setValues] = useState<Record<FieldId, string>>({ name: "", userName: "", teamName: "", teamKey: "" })
  const [at, setAt] = useState(0)
  const complete = FIELDS.every(({ id }) => values[id].trim())

  const change = (id: FieldId, text: string) =>
    setValues((current) => {
      const next = { ...current, [id]: id === "teamKey" ? text.toUpperCase() : text }
      // The key follows the team name until the user writes their own.
      if (id === "teamName" && current.teamKey === suggestKey(current.teamName)) next.teamKey = suggestKey(text)
      return next
    })
  const create = () => {
    const missing = FIELDS.findIndex(({ id }) => !values[id].trim())
    if (missing >= 0) return setAt(missing)
    const done = ui.perform(() => {
      prepare?.(ws)
      createWorkspace(ws, values)
    })
    if (done) close()
  }
  const next = () => (at === FIELDS.length - 1 ? create() : setAt(at + 1))
  useCommands(
    [
      {
        id: "workspace.next",
        title: "Next field",
        keys: ["tab", "down"],
        hidden: true,
        run: () => setAt((at + 1) % FIELDS.length),
      },
      {
        id: "workspace.previous",
        title: "Previous field",
        keys: ["shift+tab", "up"],
        hidden: true,
        run: () => setAt((at + FIELDS.length - 1) % FIELDS.length),
      },
      { id: "workspace.create", title: "Create", keys: ["ctrl+s"], hidden: true, run: create },
    ],
    { typing: true },
  )
  return (
    <Dialog
      title="A new workspace"
      width={64}
      height={FIELDS.length * 2}
      hints={[
        ["enter", at === FIELDS.length - 1 ? "create" : "next"],
        ["esc", "back"],
      ]}
    >
      <NewWorkspaceFields values={values} at={at} onAt={setAt} onChange={change} onNext={next} ready={complete} />
    </Dialog>
  )
}

/** The first letters of the words, or the first three letters of a single word: "Boat Hub" is BH, "Product" is PRO. */
export function suggestKey(teamName: string): string {
  const words = teamName.toUpperCase().match(/[A-Z0-9]+/g) ?? []
  const key = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "").slice(0, 3)
  return key.replace(/^\d+/, "").slice(0, 7)
}

interface FieldsProps {
  values: Record<FieldId, string>
  at: number
  ready: boolean
  onAt: (index: number) => void
  onChange: (id: FieldId, text: string) => void
  onNext: () => void
}

function NewWorkspaceFields({ values, at, ready, onAt, onChange, onNext }: FieldsProps) {
  const theme = useTheme()
  const { width } = useSize()
  return FIELDS.map(({ id, label, hint }, i) => (
    <box key={id} flexDirection="column" width={width} height={2}>
      <box flexDirection="row" width={width} height={1}>
        <Line width={14} segs={[{ text: label, fg: i === at ? theme.accent : theme.soft, bold: i === at }]} />
        <Field
          value={values[id]}
          onChange={(text) => onChange(id, text)}
          onSubmit={onNext}
          placeholder={hint}
          width={width - 14}
          focused={i === at}
          onFocus={() => onAt(i)}
        />
      </box>
      <Line
        width={width}
        segs={[
          { text: "─", grow: true, fill: true, fg: i === at ? theme.edge : theme.line },
          i === FIELDS.length - 1 && ready && { text: " ready", fg: theme.ok },
        ]}
      />
    </box>
  ))
}
