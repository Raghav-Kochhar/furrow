import { useState } from "react"
import { updateView } from "../../core/actions/organize.ts"
import type { View } from "../../core/schema.ts"
import { useServices, useTheme } from "../context.tsx"
import { Form } from "../kit/form.tsx"
import { Picker } from "../kit/picker.tsx"
import { HuePicker } from "./hue-picker.tsx"

/** Changes how a view is described. Its filters and layout are changed in the view itself. */
export function EditView({ view }: { view: View }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const [name, setName] = useState(view.name)
  const [description, setDescription] = useState(view.description)
  const [hue, setHue] = useState(view.hue)
  const [teamId, setTeamId] = useState(view.teamId)
  const team = ws.get("teams", teamId)
  return (
    <Form
      title="Edit view"
      verb="save"
      onSave={() => ui.perform(() => updateView(ws, view.id, { name: name.trim(), description, hue, teamId }))}
      fields={[
        {
          label: "Name",
          value: name,
          onChange: setName,
          placeholder: "Name of the view",
          problem: !name.trim() && "A view needs a name",
        },
        { label: "Description", value: description, onChange: setDescription, placeholder: "What the view is for" },
        {
          label: "Color",
          gap: true,
          shown: [{ text: "◇ ", fg: theme.hues[hue] }, { text: hue[0]!.toUpperCase() + hue.slice(1) }],
          onPick: () => ui.open(<HuePicker title="Color of the view" current={hue} onPick={setHue} />),
        },
        {
          label: "Team",
          shown: [{ text: "■ ", fg: team ? theme.hues[team.hue] : theme.edge }, { text: team?.name ?? "All teams" }],
          onPick: () => ui.open(<ScopePicker current={teamId} onPick={setTeamId} />),
        },
      ]}
    />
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
