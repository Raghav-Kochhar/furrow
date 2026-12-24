import { useState } from "react"
import { createInitiative, updateInitiative, type InitiativeInput } from "../../core/actions/projects.ts"
import { INITIATIVE_STATUSES, liveProjects } from "../../core/model.ts"
import type { Hue, Initiative, InitiativeStatus } from "../../core/schema.ts"
import { formatDate } from "../../core/util.ts"
import { useServices, useTheme, useToday } from "../context.tsx"
import { peopleItems } from "../issues/pickers.tsx"
import { Form } from "../kit/form.tsx"
import { avatarSeg, initiativeGlyph, projectGlyph } from "../kit/glyphs.ts"
import type { Segs } from "../kit/line.tsx"
import { Picker } from "../kit/picker.tsx"
import { DatePicker } from "../screens/roadmap/dates.tsx"
import { HuePicker } from "./hue-picker.tsx"

type Draft = Required<Omit<InitiativeInput, "description">>

/** The form for a new initiative, or for an existing one. */
export function EditInitiative({ initiative }: { initiative?: Initiative }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const [draft, setDraft] = useState<Draft>(() => {
    const { name, summary, status, ownerId, targetDate, hue, projectIds } = initiative ?? {
      name: "",
      summary: "",
      status: "planned",
      ownerId: ws.me.id,
      targetDate: null,
      hue: "teal",
      projectIds: [],
    }
    return { name, summary, status, ownerId, targetDate, hue, projectIds }
  })
  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))

  const owner = ws.get("users", draft.ownerId)
  const projects = draft.projectIds.flatMap((id) => ws.get("projects", id) ?? [])
  const none = (text: string): Segs => [{ text, fg: theme.faint }]
  const save = () =>
    ui.perform(() => {
      if (initiative) updateInitiative(ws, initiative.id, { ...draft, name: draft.name.trim() })
      else ui.go({ name: "initiative", initiativeId: createInitiative(ws, draft).id })
    })
  return (
    <Form
      title={initiative ? "Edit the initiative" : "New initiative"}
      verb={initiative ? "save" : "create"}
      onSave={save}
      fields={[
        {
          label: "Name",
          value: draft.name,
          onChange: (name) => change({ name }),
          placeholder: "What you want to reach",
          problem: !draft.name.trim() && "An initiative needs a name",
        },
        {
          label: "Summary",
          value: draft.summary,
          onChange: (summary) => change({ summary }),
          placeholder: "Why it matters, in one sentence",
        },
        {
          label: "Status",
          gap: true,
          shown: [
            initiativeGlyph(theme, draft),
            { text: ` ${INITIATIVE_STATUSES.find((entry) => entry.value === draft.status)!.name}` },
          ],
          onPick: () =>
            ui.open(
              <InitiativeStatusPicker title="Status" initiative={draft} onPick={(status) => change({ status })} />,
            ),
        },
        {
          label: "Owner",
          shown: owner ? [avatarSeg(theme, owner), { text: ` ${owner.name}` }] : none("Nobody"),
          onPick: () =>
            ui.open(<OwnerPicker title="Owner" ownerId={draft.ownerId} onPick={(ownerId) => change({ ownerId })} />),
        },
        {
          label: "Target",
          shown: draft.targetDate ? [{ text: formatDate(draft.targetDate, today) }] : none("No date"),
          onPick: () =>
            ui.open(
              <DatePicker
                title="Target date"
                value={draft.targetDate}
                onPick={(targetDate) => change({ targetDate })}
              />,
            ),
        },
        {
          label: "Color",
          shown: [
            { text: "███", fg: theme.hues[draft.hue] },
            { text: ` ${draft.hue[0]!.toUpperCase()}${draft.hue.slice(1)}` },
          ],
          onPick: () => ui.open(<HuePicker title="Color" current={draft.hue} onPick={(hue: Hue) => change({ hue })} />),
        },
        {
          label: "Projects",
          shown:
            projects.length > 0
              ? projects.flatMap((project, i): Segs => [
                  { ...projectGlyph(theme, project), drop: i + 1 },
                  { text: ` ${project.name}  `, drop: i + 1 },
                ])
              : none("None yet"),
          onPick: () =>
            ui.open(
              <ProjectsPicker
                title="Projects of the initiative"
                initial={draft.projectIds}
                onChange={(projectIds) => change({ projectIds })}
              />,
            ),
        },
      ]}
    />
  )
}

export function InitiativeStatusPicker({
  title,
  initiative,
  onPick,
}: {
  title: string
  initiative: Pick<Initiative, "status" | "hue">
  onPick: (status: InitiativeStatus) => void
}) {
  const theme = useTheme()
  return (
    <Picker
      title={title}
      items={INITIATIVE_STATUSES.map(({ value, name }) => ({
        id: value,
        name,
        icon: [initiativeGlyph(theme, { status: value, hue: initiative.hue })],
      }))}
      checked={[initiative.status]}
      onPick={(id) => onPick(id as InitiativeStatus)}
    />
  )
}

export function OwnerPicker({
  title,
  ownerId,
  onPick,
}: {
  title: string
  ownerId: string | null
  onPick: (ownerId: string | null) => void
}) {
  const { ws } = useServices()
  const theme = useTheme()
  const nobody = { id: "none", name: "Nobody", icon: [avatarSeg(theme, undefined)] }
  return (
    <Picker
      title={title}
      items={[nobody, ...peopleItems(ws, theme)]}
      checked={[ownerId ?? nobody.id]}
      onPick={(id) => onPick(id === nobody.id ? null : id)}
    />
  )
}

/** Chooses projects one by one. Every change is reported at once. `adding` leaves out those that are there already. */
export function ProjectsPicker({
  title,
  initial,
  adding = false,
  onChange,
}: {
  title: string
  initial: string[]
  adding?: boolean
  onChange: (projectIds: string[]) => void
}) {
  const { ws } = useServices()
  const theme = useTheme()
  const [chosen, setChosen] = useState(initial)
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((entry) => entry !== id) : [...chosen, id]
    setChosen(next)
    onChange(next)
  }
  return (
    <Picker
      multi
      title={title}
      items={liveProjects(ws)
        .filter((project) => !adding || !initial.includes(project.id))
        .toSorted((a, b) => a.sortOrder - b.sortOrder)
        .map((project) => ({
          id: project.id,
          name: project.name,
          icon: [projectGlyph(theme, project)],
          aside: [{ text: ws.get("teams", project.teamIds[0])?.name ?? "", fg: theme.faint }],
        }))}
      checked={chosen}
      onPick={toggle}
    />
  )
}
