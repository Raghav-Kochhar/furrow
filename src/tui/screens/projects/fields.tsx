// The properties of a project: how each one looks, and the menu that changes it. The form for a project works on
// values that are not saved yet, so both take the values and not a row.

import { useState } from "react"
import { PRIORITIES, PROJECT_STATUSES, projectStatusName } from "../../../core/model.ts"
import type { Priority, Project, ProjectStatus } from "../../../core/schema.ts"
import { formatDate } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { useServices, useTheme, useToday } from "../../context.tsx"
import { dateItems, peopleItems } from "../../issues/pickers.tsx"
import { avatarSeg, dueSeg, priorityBar, prioritySegs, projectGlyph } from "../../kit/glyphs.ts"
import type { Seg, Segs } from "../../kit/line.tsx"
import { Picker, type PickerItem } from "../../kit/picker.tsx"
import { HuePicker } from "../../overlays/hue-picker.tsx"
import type { Theme } from "../../theme/themes.ts"
import { projectIsOpen } from "./facts.ts"

export type ProjectValues = Pick<
  Project,
  "teamIds" | "status" | "priority" | "leadId" | "memberIds" | "startDate" | "targetDate" | "hue"
>
export type ProjectField = keyof ProjectValues

export const FIELD_NAMES: Record<ProjectField, string> = {
  teamIds: "Teams",
  status: "Status",
  priority: "Priority",
  leadId: "Lead",
  memberIds: "Members",
  startDate: "Start",
  targetDate: "Target",
  hue: "Color",
}

const MAX_FACES = 4

export function fieldSegs(
  ws: Workspace,
  theme: Theme,
  today: string,
  field: ProjectField,
  values: ProjectValues,
): Segs {
  const missing = (text: string): Seg => ({ text, fg: theme.faint })
  switch (field) {
    case "status":
      return [projectGlyph(theme, values), { text: ` ${projectStatusName(values.status)}` }]
    case "priority":
      return prioritySegs(theme, values.priority)
    case "leadId": {
      const lead = ws.get("users", values.leadId)
      return lead ? [avatarSeg(theme, lead), { text: ` ${lead.name}` }] : [missing("No lead")]
    }
    case "memberIds": {
      const faces = values.memberIds.slice(0, MAX_FACES)
      const rest = values.memberIds.length - faces.length
      if (faces.length === 0) return [missing("Nobody")]
      return [
        ...faces.flatMap((id) => [avatarSeg(theme, ws.get("users", id)), { text: " " }]),
        rest > 0 && missing(`+${rest}`),
      ]
    }
    case "teamIds": {
      const teams = values.teamIds.flatMap((id) => ws.get("teams", id) ?? [])
      if (teams.length === 0) return [missing("No team")]
      return teams.flatMap((team) => [
        { text: "■ ", fg: theme.hues[team.hue] },
        { text: teams.length === 1 ? team.name : `${team.key} ` },
      ])
    }
    case "startDate":
      return [values.startDate ? { text: formatDate(values.startDate, today) } : missing("No date")]
    case "targetDate":
      return [values.targetDate ? targetSeg(theme, today, values) : missing("No date")]
    case "hue":
      return [
        { text: "███", fg: theme.hues[values.hue] },
        { text: ` ${values.hue[0]!.toUpperCase()}${values.hue.slice(1)}` },
      ]
  }
}

/** The target date, red once it has passed while the project is open. Empty without a date. */
export function targetSeg(theme: Theme, today: string, project: Pick<Project, "targetDate" | "status">): Seg {
  return project.targetDate ? dueSeg(theme, project.targetDate, today, projectIsOpen(project)) : { text: "" }
}

const NONE = "none"

interface FieldMenuProps {
  field: ProjectField
  /** Names the project in the title: "Offline routing". */
  name: string
  values: ProjectValues
  /** Returns false when the change was refused. */
  onChange: (patch: Partial<ProjectValues>) => boolean | void
}

export function FieldMenu({ field, name, values, onChange }: FieldMenuProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const title = `${FIELD_NAMES[field]} of ${name}`
  switch (field) {
    case "status":
      return (
        <Picker
          title={title}
          items={PROJECT_STATUSES.map((entry) => ({
            id: entry.value,
            name: entry.name,
            icon: [projectGlyph(theme, { status: entry.value, hue: entry.hue })],
          }))}
          checked={[values.status]}
          onPick={(status) => onChange({ status: status as ProjectStatus })}
        />
      )
    case "priority":
      return (
        <Picker
          title={title}
          items={PRIORITIES.map((entry) => ({
            id: String(entry.value),
            name: entry.name,
            icon: [priorityBar(theme, entry.value)],
          }))}
          checked={[String(values.priority)]}
          onPick={(value) => onChange({ priority: Number(value) as Priority })}
        />
      )
    case "leadId":
      return (
        <Picker
          title={title}
          items={[{ id: NONE, name: "No lead", icon: [avatarSeg(theme, undefined)] }, ...peopleItems(ws, theme)]}
          checked={[values.leadId ?? NONE]}
          onPick={(id) => onChange({ leadId: id === NONE ? null : id })}
        />
      )
    case "startDate":
    case "targetDate":
      return (
        <Picker
          title={title}
          placeholder="friday, jan 12, 2w, 2027-01-31"
          items={(query) => dateItems(theme, today, query, values[field] !== null)}
          checked={[values[field] ?? NONE]}
          onPick={(date) => onChange({ [field]: date === NONE ? null : date })}
        />
      )
    case "memberIds":
      return (
        <SetPicker
          title={title}
          items={peopleItems(ws, theme)}
          start={values.memberIds}
          onChange={(memberIds) => onChange({ memberIds })}
        />
      )
    case "teamIds":
      return (
        <SetPicker
          title={title}
          items={ws.all("teams").map((team) => ({
            id: team.id,
            name: team.name,
            icon: [{ text: "■", fg: theme.hues[team.hue] }],
            aside: [{ text: team.key, fg: theme.faint }],
          }))}
          start={values.teamIds}
          onChange={(teamIds) => onChange({ teamIds })}
        />
      )
    case "hue":
      return <HuePicker title={title} current={values.hue} onPick={(hue) => onChange({ hue })} />
  }
}

interface SetPickerProps {
  title: string
  items: PickerItem[]
  start: string[]
  /** Runs after every choice with the whole set. Returning false takes the choice back. */
  onChange: (ids: string[]) => boolean | void
}

/** A menu that turns any number of items on and off. */
export function SetPicker({ title, items, start, onChange }: SetPickerProps) {
  const [ids, setIds] = useState(start)
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]
    if (onChange(next) !== false) setIds(next)
  }
  return <Picker multi title={title} items={items} checked={ids} onPick={toggle} />
}
