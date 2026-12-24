import { useState } from "react"
import { updateView } from "../../core/actions/organize.ts"
import type { View } from "../../core/schema.ts"
import { useClose, useServices, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "../kit/dialog.tsx"
import { Line, type Segs } from "../kit/line.tsx"
import { Picker } from "../kit/picker.tsx"
import { HuePicker } from "./hue-picker.tsx"

const PARTS = ["name", "description", "hue", "teamId"] as const
type Part = (typeof PARTS)[number]
type Draft = Pick<View, Part>

/** Changes how a view is described. Its filters and layout are changed in the view itself. */
export function EditView({ view }: { view: View }) {
  const { ws, ui } = useServices()
  const close = useClose()
  const [draft, setDraft] = useState<Draft>({
    name: view.name,
    description: view.description,
    hue: view.hue,
    teamId: view.teamId,
  })
  const [part, setPart] = useState<Part>("name")
  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  const step = (by: number) => setPart(PARTS[(PARTS.indexOf(part) + by + PARTS.length) % PARTS.length]!)
  const save = () => {
    const name = draft.name.trim()
    if (!name) return ui.toast("A view needs a name", { tone: "danger" })
    if (ui.perform(() => updateView(ws, view.id, { ...draft, name }))) close()
  }
  const choose = (target: Part) => {
    setPart(target)
    if (target === "hue")
      ui.open(<HuePicker title="Color of the view" current={draft.hue} onPick={(hue) => change({ hue })} />)
    if (target === "teamId") ui.open(<ScopePicker current={draft.teamId} onPick={(teamId) => change({ teamId })} />)
  }
  const choosing = part === "hue" || part === "teamId"
  useCommands(
    [
      { id: "form.next", title: "Next field", keys: ["tab", "down"], hint: "next", hidden: true, run: () => step(1) },
      { id: "form.previous", title: "Previous field", keys: ["shift+tab", "up"], hidden: true, run: () => step(-1) },
      { id: "form.save", title: "Save", keys: ["ctrl+s"], hint: "save", hidden: true, run: save },
    ],
    { typing: true },
  )
  useCommands([
    { id: "form.choose", title: "Choose", keys: ["return"], hidden: true, when: choosing, run: () => choose(part) },
  ])
  return (
    <Dialog
      title="Edit view"
      width={72}
      height={6}
      hints={[
        choosing ? ["enter", "choose"] : ["enter", "save"],
        ["tab", "next"],
        ...(choosing ? [["ctrl+s", "save"] as [string, string]] : []),
        ["esc", "cancel"],
      ]}
    >
      <Form draft={draft} part={part} onChange={change} onFocus={setPart} onChoose={choose} onSubmit={save} />
    </Dialog>
  )
}

interface FormProps {
  draft: Draft
  part: Part
  onChange: (patch: Partial<Draft>) => void
  onFocus: (part: Part) => void
  onChoose: (part: Part) => void
  onSubmit: () => void
}

const LABEL_WIDTH = 14

function Form({ draft, part, onChange, onFocus, onChoose, onSubmit }: FormProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const { width } = useSize()
  const team = ws.get("teams", draft.teamId)
  const label = (id: Part, name: string): Segs => [
    { text: part === id ? "▸ " : "  ", fg: theme.accent },
    { text: name, fg: part === id ? theme.text : theme.faint },
  ]
  const typed = (id: "name" | "description", name: string, placeholder: string) => (
    <box flexDirection="row" width={width} height={1}>
      <Line width={LABEL_WIDTH} segs={label(id, name)} onClick={() => onFocus(id)} />
      <Field
        value={draft[id]}
        onChange={(value) => onChange({ [id]: value })}
        onSubmit={onSubmit}
        placeholder={placeholder}
        width={width - LABEL_WIDTH}
        focused={part === id}
        onFocus={() => onFocus(id)}
        bg={theme.well}
      />
    </box>
  )
  const chosen = (id: "hue" | "teamId", name: string, value: Segs) => (
    <Line
      width={width}
      bg={part === id ? theme.cursor : undefined}
      onClick={() => onChoose(id)}
      segs={[
        ...label(id, name),
        { text: " ".repeat(LABEL_WIDTH - 2 - name.length) },
        ...value,
        { text: "", grow: true },
        { text: "▾ ", fg: theme.faint },
      ]}
    />
  )
  return (
    <>
      {typed("name", "Name", "Name of the view")}
      {typed("description", "Description", "What the view is for")}
      <Line width={width} segs={[]} />
      {chosen("hue", "Color", [
        { text: "◇ ", fg: theme.hues[draft.hue] },
        { text: draft.hue[0]!.toUpperCase() + draft.hue.slice(1) },
      ])}
      {chosen("teamId", "Team", [
        { text: "■ ", fg: team ? theme.hues[team.hue] : theme.edge },
        { text: team?.name ?? "All teams" },
      ])}
    </>
  )
}

const EVERY_TEAM = "all"

function ScopePicker({ current, onPick }: { current: string | null; onPick: (teamId: string | null) => void }) {
  const { ws } = useServices()
  const theme = useTheme()
  return (
    <Picker
      title="Issues of"
      width={40}
      items={[
        { id: EVERY_TEAM, name: "All teams", icon: [{ text: "■", fg: theme.edge }] },
        ...ws.all("teams").map((team) => ({
          id: team.id,
          name: team.name,
          icon: [{ text: "■", fg: theme.hues[team.hue] }],
          aside: [{ text: team.key, fg: theme.faint }],
        })),
      ]}
      checked={[current ?? EVERY_TEAM]}
      onPick={(id) => onPick(id === EVERY_TEAM ? null : id)}
    />
  )
}
