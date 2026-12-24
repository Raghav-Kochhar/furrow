import { useState } from "react"
import { createInitiative, updateInitiative, type InitiativeInput } from "../../core/actions/projects.ts"
import { INITIATIVE_STATUSES, liveProjects } from "../../core/model.ts"
import type { Hue, Initiative, InitiativeStatus } from "../../core/schema.ts"
import { formatDate } from "../../core/util.ts"
import { useClose, useServices, useSize, useTheme, useToday } from "../context.tsx"
import { peopleItems } from "../issues/pickers.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "../kit/dialog.tsx"
import { avatarSeg, initiativeGlyph, projectGlyph } from "../kit/glyphs.ts"
import { Line, type Segs } from "../kit/line.tsx"
import { Picker } from "../kit/picker.tsx"
import { DatePicker } from "../screens/roadmap/dates.tsx"
import { HuePicker } from "./hue-picker.tsx"

type Draft = Required<Omit<InitiativeInput, "description">>

const LABEL = 11
/** The two text fields come before the properties. */
const TEXT_FIELDS = 2

/** The form for a new initiative, or for an existing one. */
export function EditInitiative({ initiative }: { initiative?: Initiative }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const close = useClose()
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
  const [focus, setFocus] = useState(0)
  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))

  const owner = ws.get("users", draft.ownerId)
  const projects = draft.projectIds.flatMap((id) => ws.get("projects", id) ?? [])
  const none = (text: string): Segs => [{ text, fg: theme.faint }]
  const properties: { label: string; value: Segs; edit: () => void }[] = [
    {
      label: "Status",
      value: [
        initiativeGlyph(theme, draft),
        { text: ` ${INITIATIVE_STATUSES.find((entry) => entry.value === draft.status)!.name}` },
      ],
      edit: () =>
        ui.open(<InitiativeStatusPicker title="Status" initiative={draft} onPick={(status) => change({ status })} />),
    },
    {
      label: "Owner",
      value: owner ? [avatarSeg(theme, owner), { text: ` ${owner.name}` }] : none("Nobody"),
      edit: () =>
        ui.open(<OwnerPicker title="Owner" ownerId={draft.ownerId} onPick={(ownerId) => change({ ownerId })} />),
    },
    {
      label: "Target",
      value: draft.targetDate ? [{ text: formatDate(draft.targetDate, today) }] : none("No date"),
      edit: () =>
        ui.open(
          <DatePicker title="Target date" value={draft.targetDate} onPick={(targetDate) => change({ targetDate })} />,
        ),
    },
    {
      label: "Color",
      value: [
        { text: "███", fg: theme.hues[draft.hue] },
        { text: ` ${draft.hue[0]!.toUpperCase()}${draft.hue.slice(1)}` },
      ],
      edit: () => ui.open(<HuePicker title="Color" current={draft.hue} onPick={(hue: Hue) => change({ hue })} />),
    },
    {
      label: "Projects",
      value:
        projects.length > 0
          ? projects.flatMap((project, i): Segs => [
              { ...projectGlyph(theme, project), drop: i + 1 },
              { text: ` ${project.name}  `, drop: i + 1 },
            ])
          : none("None yet"),
      edit: () =>
        ui.open(
          <ProjectsPicker
            title="Projects of the initiative"
            initial={draft.projectIds}
            onChange={(projectIds) => change({ projectIds })}
          />,
        ),
    },
  ]
  const count = TEXT_FIELDS + properties.length
  const step = (by: number) => setFocus((focus + by + count) % count)
  const save = () => {
    let id = initiative?.id
    const saved = ui.perform(() => {
      if (id) updateInitiative(ws, id, draft)
      else id = createInitiative(ws, draft).id
    })
    if (!saved) return setFocus(0)
    close()
    if (!initiative) ui.go({ name: "initiative", initiativeId: id! })
  }
  const property = properties[focus - TEXT_FIELDS]
  useCommands(
    [
      { id: "form.next", title: "Next field", keys: ["tab", "down"], hidden: true, run: () => step(1) },
      { id: "form.previous", title: "Previous field", keys: ["shift+tab", "up"], hidden: true, run: () => step(-1) },
      { id: "form.save", title: "Save", keys: ["ctrl+s"], hidden: true, run: save },
      {
        id: "form.change",
        title: "Change",
        keys: ["return", "space"],
        hidden: true,
        when: property !== undefined,
        run: () => property!.edit(),
      },
    ],
    { typing: true },
  )
  return (
    <Dialog
      title={initiative ? "Edit the initiative" : "New initiative"}
      width={76}
      height={TEXT_FIELDS + 1 + properties.length + 1}
      hints={[
        ["ctrl+s", initiative ? "save" : "create"],
        ["tab", "next"],
        ["enter", property ? "change" : "next"],
        ["esc", "cancel"],
      ]}
    >
      <FormRows
        focus={focus}
        onFocus={setFocus}
        texts={[
          {
            label: "Name",
            value: draft.name,
            placeholder: "What you want to reach",
            onChange: (name) => change({ name }),
          },
          {
            label: "Summary",
            value: draft.summary,
            placeholder: "Why it matters, in one sentence",
            onChange: (summary) => change({ summary }),
          },
        ]}
        properties={properties}
        onNext={() => step(1)}
      />
    </Dialog>
  )
}

interface FormRowsProps {
  focus: number
  onFocus: (index: number) => void
  texts: { label: string; value: string; placeholder: string; onChange: (value: string) => void }[]
  properties: { label: string; value: Segs; edit: () => void }[]
  onNext: () => void
}

function FormRows({ focus, onFocus, texts, properties, onNext }: FormRowsProps) {
  const theme = useTheme()
  const { width } = useSize()
  const label = (text: string, on: boolean): Segs => [
    { text: on ? "▸ " : "  ", fg: theme.accent },
    { text, width: LABEL, fg: on ? theme.text : theme.faint },
  ]
  return (
    <>
      {texts.map((field, i) => (
        <box key={field.label} flexDirection="row" width={width} height={1}>
          <Line width={LABEL + 2} segs={label(field.label, focus === i)} />
          <Field
            value={field.value}
            onChange={field.onChange}
            onSubmit={onNext}
            placeholder={field.placeholder}
            width={width - LABEL - 2}
            focused={focus === i}
            onFocus={() => onFocus(i)}
          />
        </box>
      ))}
      <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
      {properties.map((property, i) => {
        const index = i + TEXT_FIELDS
        const on = focus === index
        return (
          <Line
            key={property.label}
            width={width}
            bg={on ? theme.cursor : undefined}
            segs={[...label(property.label, on), ...property.value]}
            onClick={() => {
              onFocus(index)
              property.edit()
            }}
          />
        )
      })}
    </>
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
