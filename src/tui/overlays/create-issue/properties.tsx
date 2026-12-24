// The properties in the form for a new issue: their keys, how a chip shows them, and their menus.

import { useState } from "react"
import { cleanLabels } from "../../../core/actions/issues.ts"
import { createLabel } from "../../../core/actions/organize.ts"
import { cycleName, estimateName, issueKey, statusOf } from "../../../core/model.ts"
import { repeatName } from "../../../core/repeat.ts"
import type { Priority, Team } from "../../../core/schema.ts"
import { plural } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { useServices, useTheme, useToday, useWorkspace } from "../../context.tsx"
import {
  DATE_PLACEHOLDER,
  IssueSearch,
  NONE,
  REPEAT_PLACEHOLDER,
  assigneeItems,
  cycleItems,
  dateItems,
  estimateItems,
  labelItems,
  milestoneItems,
  priorityItems,
  projectItems,
  repeatItems,
  statusItems,
  teamItems,
} from "../../issues/pickers.tsx"
import { avatarSeg, dueSeg, labelSegs, prioritySegs, projectGlyph, statusSeg } from "../../kit/glyphs.ts"
import { cutText, type Seg } from "../../kit/line.tsx"
import { Picker, type PickerItem } from "../../kit/picker.tsx"
import type { Theme } from "../../theme/themes.ts"
import type { IssueForm } from "./form.ts"

export type PropertyId =
  | "team"
  | "status"
  | "priority"
  | "assignee"
  | "labels"
  | "estimate"
  | "project"
  | "milestone"
  | "cycle"
  | "due"
  | "repeat"
  | "parent"

interface Property {
  id: PropertyId
  name: string
  /** The first one is shown on the chip. The letters are those of the issue lists. */
  keys: string[]
  /** Change that empties the property. Team and status always have a value. */
  clear?: Partial<IssueForm>
}

const PROPERTIES: Property[] = [
  { id: "team", name: "Team", keys: ["alt+t"] },
  { id: "status", name: "Status", keys: ["alt+s"] },
  { id: "priority", name: "Priority", keys: ["alt+p"], clear: { priority: 0 } },
  { id: "assignee", name: "Assignee", keys: ["alt+a"], clear: { assigneeId: null } },
  { id: "labels", name: "Labels", keys: ["alt+l"], clear: { labelIds: [] } },
  { id: "estimate", name: "Estimate", keys: ["alt+e"], clear: { estimate: null } },
  { id: "project", name: "Project", keys: ["alt+j", "alt+shift+p"], clear: { projectId: null, milestoneId: null } },
  { id: "milestone", name: "Milestone", keys: ["alt+shift+m"], clear: { milestoneId: null } },
  { id: "cycle", name: "Cycle", keys: ["alt+c"], clear: { cycleId: null } },
  { id: "due", name: "Due date", keys: ["alt+d"], clear: { dueDate: null } },
  { id: "repeat", name: "Repeat", keys: ["alt+r"], clear: { repeat: null } },
  { id: "parent", name: "Parent", keys: ["alt+u"], clear: { parentId: null } },
]

/** The properties that make sense for a team. */
export function teamProperties(team: Team): Property[] {
  return PROPERTIES.filter(
    ({ id }) => (id !== "cycle" || team.cycles) && (id !== "estimate" || team.estimates !== "none"),
  )
}

/** The chosen value with its symbol, or null when there is none. */
function valueSegs(ws: Workspace, theme: Theme, form: IssueForm, id: PropertyId, today: string): Seg[] | null {
  const named = (icon: Seg, name: string): Seg[] => [icon, { text: ` ${cutText(name, 26)}` }]
  switch (id) {
    case "team": {
      const team = ws.get("teams", form.teamId)!
      return [
        { text: "■", fg: theme.hues[team.hue] },
        { text: ` ${team.name}`, bold: true },
      ]
    }
    case "status": {
      const status = ws.get("statuses", form.statusId)!
      return named(statusSeg(ws, theme, status), status.name)
    }
    case "priority":
      return form.priority === 0 ? null : prioritySegs(theme, form.priority)
    case "assignee": {
      const user = ws.get("users", form.assigneeId)
      return user ? named(avatarSeg(theme, user), user.name) : null
    }
    case "labels": {
      const labels = form.labelIds.flatMap((label) => ws.get("labels", label) ?? [])
      if (labels.length === 0) return null
      const segs = labelSegs(theme, labels, 3)
      return [...segs.slice(0, -1), { ...segs.at(-1)!, text: segs.at(-1)!.text.trimEnd() }]
    }
    case "estimate": {
      if (form.estimate === null) return null
      const scale = ws.get("teams", form.teamId)!.estimates
      return [{ text: scale === "shirt" ? estimateName(scale, form.estimate) : plural(form.estimate, "point") }]
    }
    case "project": {
      const project = ws.get("projects", form.projectId)
      return project ? named(projectGlyph(theme, project), project.name) : null
    }
    case "milestone": {
      const milestone = ws.get("milestones", form.milestoneId)
      const project = ws.get("projects", milestone?.projectId)
      return milestone && project ? named({ text: "◆", fg: theme.hues[project.hue] }, milestone.name) : null
    }
    case "cycle": {
      const cycle = ws.get("cycles", form.cycleId)
      return cycle ? named({ text: "◔", fg: theme.soft }, cycleName(cycle)) : null
    }
    case "due":
      return form.dueDate ? [{ text: "Due ", fg: theme.faint }, dueSeg(theme, form.dueDate, today, true)] : null
    case "repeat":
      return form.repeat ? [{ text: repeatName(form.repeat) }] : null
    case "parent": {
      const parent = ws.get("issues", form.parentId)
      if (!parent) return null
      return named(statusSeg(ws, theme, statusOf(ws, parent)), `${issueKey(ws, parent)} ${parent.title}`)
    }
  }
}

/** A key letter and a value on a small plate. */
export function chipSegs(
  ws: Workspace,
  theme: Theme,
  form: IssueForm,
  property: Property,
  today: string,
  focused: boolean,
  onClick: () => void,
): Seg[] {
  const bg = focused ? theme.accent : theme.well
  const key = property.keys[0]!
  const letter = key.includes("shift+") ? key.at(-1)!.toUpperCase() : key.at(-1)!
  const value = valueSegs(ws, theme, form, property.id, today) ?? [{ text: property.name, fg: theme.faint }]
  const segs: Seg[] = [{ text: ` ${letter} `, fg: theme.accent, bold: true }, ...value, { text: " " }]
  return segs.map((seg) => ({
    ...seg,
    onClick,
    bg: focused ? bg : (seg.bg ?? bg),
    ...(focused ? { fg: theme.onAccent } : {}),
  }))
}

interface PropertyMenuProps {
  id: PropertyId
  form: IssueForm
  onChange: (patch: Partial<IssueForm>) => void
}

/** The menu of one property. It changes the form and not an issue. */
export function PropertyMenu({ id, form, onChange }: PropertyMenuProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { teamId } = form
  const menu = (
    title: string,
    items: PickerItem[] | ((query: string) => PickerItem[]),
    current: string | null,
    patch: (value: string | null) => Partial<IssueForm>,
    placeholder?: string,
  ) => (
    <Picker
      title={title}
      items={items}
      checked={[current ?? NONE]}
      placeholder={placeholder}
      onPick={(value) => onChange(patch(value === NONE ? null : value))}
    />
  )
  switch (id) {
    case "team":
      return menu("Team", teamItems(ws, theme), teamId, (value) => ({ teamId: value! }))
    case "status":
      return menu("Status", statusItems(ws, theme, teamId), form.statusId, (statusId) => ({ statusId }))
    case "priority":
      return menu("Priority", priorityItems(theme), String(form.priority), (value) => ({
        priority: Number(value) as Priority,
      }))
    case "assignee":
      return menu("Assign to", assigneeItems(ws, theme), form.assigneeId, (assigneeId) => ({ assigneeId }))
    case "labels":
      return <LabelMenu form={form} onChange={onChange} />
    case "estimate":
      return menu(
        "Estimate",
        estimateItems(ws, theme, teamId),
        form.estimate === null ? null : String(form.estimate),
        (value) => ({ estimate: value === null ? null : Number(value) }),
      )
    case "project":
      return menu(
        "Project",
        [{ id: NONE, name: "No project" }, ...projectItems(ws, theme, teamId)],
        form.projectId,
        (projectId) => (projectId === form.projectId ? {} : { projectId, milestoneId: null }),
      )
    case "milestone":
      return menu("Milestone", milestoneItems(ws, theme, form.projectId, today), form.milestoneId, (milestoneId) => ({
        milestoneId,
      }))
    case "cycle":
      return menu("Cycle", cycleItems(ws, theme, teamId, today), form.cycleId, (cycleId) => ({ cycleId }))
    case "due":
      return menu(
        "Due date",
        (query) => dateItems(theme, today, query, form.dueDate !== null),
        form.dueDate,
        (dueDate) => ({ dueDate }),
        DATE_PLACEHOLDER,
      )
    case "repeat":
      return menu(
        "Repeat",
        (query) => repeatItems(theme, today, query, form.dueDate, form.repeat !== null),
        form.repeat,
        (repeat) => ({ repeat }),
        REPEAT_PLACEHOLDER,
      )
    case "parent":
      return (
        <IssueSearch
          title="Parent issue"
          noneName={form.parentId ? "No parent" : undefined}
          onPick={(parentId) => onChange({ parentId })}
        />
      )
  }
}

function LabelMenu({ form, onChange }: Omit<PropertyMenuProps, "id">) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const [chosen, setChosen] = useState(form.labelIds)
  const toggle = (id: string) => {
    const others = chosen.filter((label) => label !== id)
    const labelIds = chosen.includes(id) ? others : cleanLabels(ws, form.teamId, [...others, id])
    setChosen(labelIds)
    onChange({ labelIds })
  }
  return (
    <Picker
      multi
      title="Labels"
      items={labelItems(ws, theme, form.teamId)}
      checked={chosen}
      onPick={toggle}
      createNoun="label"
      onCreate={(name) => ui.perform(() => toggle(createLabel(ws, { name }).id))}
    />
  )
}
