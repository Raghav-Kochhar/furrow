import { createLabel, deleteLabel, updateLabel } from "../../../core/actions/organize.ts"
import { isLive } from "../../../core/model.ts"
import type { Label } from "../../../core/schema.ts"
import { useMemory, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { Empty } from "../../kit/screen.tsx"
import { Picker } from "../../kit/picker.tsx"
import { HuePicker } from "../../overlays/hue-picker.tsx"
import { RowList, START, roomy, useRows, type Row } from "./rows.tsx"
import { sortedTeams, teamIcon } from "./teams.tsx"

const NONE = "none"

export function LabelSettings() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { height } = useSize()
  const owners = [{ id: null, name: "Every team" }, ...sortedTeams(ws)]
  const list = owners.flatMap((owner): Row<Label>[] => {
    const labels = ws.all("labels").filter((label) => label.teamId === owner.id)
    const groups = [...new Set(labels.map((label) => label.group))].toSorted((a, b) =>
      a === null ? 1 : b === null ? -1 : a.localeCompare(b),
    )
    return groups.flatMap((group): Row<Label>[] => [
      {
        kind: "heading",
        name: group === null ? owner.name : `${owner.name}, ${group}`,
        note: group === null ? undefined : "An issue can have one of these",
      },
      ...labels
        .filter((label) => label.group === group)
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((label): Row<Label> => {
          const count = ws.where("issues", "labelIds", label.id).filter(isLive).length
          return {
            kind: "item",
            id: label.id,
            data: label,
            icon: [{ text: "•", fg: theme.hues[label.hue] }],
            name: label.name,
            value: [
              {
                text: String(count),
                width: 4,
                align: "right",
                fg: theme.soft,
              },
              { text: count === 1 ? " issue   " : " issues  ", fg: theme.faint },
              { text: label.description, fg: theme.soft, grow: true, min: 8 },
            ],
            hints: [
              ["enter", "issues"],
              ["r", "rename"],
              ["m", "group"],
            ],
          }
        }),
    ])
  })
  const rows = roomy(list, height)
  const state = useRows(rows, useMemory("settings.labels", START))
  const label = state.data
  const open = () => label && ui.go({ name: "label", labelId: label.id })
  const change = (id: string, patch: Partial<Omit<Label, "id">>) => ui.perform(() => updateLabel(ws, id, patch))

  const nameNew = (teamId: string | null) => {
    // A label next to the cursor's joins its group.
    const group = label?.teamId === teamId ? label.group : null
    const where = teamId ? ws.get("teams", teamId)!.name : "every team"
    ui.open(
      <Prompt
        title={`New label for ${where}${group ? `, in the group ${group}` : ""}`}
        onSubmit={(name) => ui.perform(() => state.point(createLabel(ws, { name, teamId, group }).id))}
      />,
    )
  }
  const create = () =>
    ui.open(
      <Picker
        title="Who can use the new label?"
        items={owners.map((owner) => ({
          id: owner.id ?? NONE,
          name: owner.name,
          icon: ["hue" in owner ? teamIcon(theme, owner) : { text: "•", fg: theme.soft }],
        }))}
        checked={[label?.teamId ?? NONE]}
        onPick={(id) => nameNew(id === NONE ? null : id)}
      />,
    )
  const regroup = (target: Label) => {
    const groups = [...new Set(ws.all("labels").flatMap((entry) => entry.group ?? []))].toSorted()
    ui.open(
      <Picker
        title={`Group of ${target.name}. An issue has one label per group`}
        width={64}
        placeholder="Type to find a group or to make one"
        items={[{ id: NONE, name: "No group" }, ...groups.map((group) => ({ id: `group:${group}`, name: group }))]}
        checked={[target.group === null ? NONE : `group:${target.group}`]}
        createNoun="group"
        onCreate={(group) => change(target.id, { group })}
        onPick={(id) => change(target.id, { group: id === NONE ? null : id.slice("group:".length) })}
      />,
    )
  }
  const when = label !== undefined
  useCommands(
    [
      {
        id: "labels.open",
        title: "Issues with this label",
        keys: ["return"],
        group: "Labels",
        hint: "open",
        when,
        run: open,
      },
      { id: "labels.create", title: "New label", keys: ["c"], group: "Labels", hint: "new", run: create },
      {
        id: "labels.rename",
        title: "Rename the label",
        keys: ["r"],
        group: "Labels",
        hint: "rename",
        when,
        run: () =>
          ui.open(
            <Prompt
              title={`Rename ${label!.name}`}
              initial={label!.name}
              onSubmit={(name) => change(label!.id, { name })}
            />,
          ),
      },
      {
        id: "labels.color",
        title: "Change the color of the label",
        keys: ["o"],
        group: "Labels",
        hint: "color",
        when,
        run: () =>
          ui.open(
            <HuePicker
              title={`Color of ${label!.name}`}
              current={label!.hue}
              onPick={(hue) => change(label!.id, { hue })}
            />,
          ),
      },
      {
        id: "labels.group",
        title: "Change the group of the label",
        keys: ["m"],
        group: "Labels",
        hint: "group",
        when,
        run: () => regroup(label!),
      },
      {
        id: "labels.describe",
        title: "Describe the label",
        keys: ["d"],
        group: "Labels",
        when,
        run: () =>
          ui.open(
            <Prompt
              title={`Description of ${label!.name}`}
              initial={label!.description}
              placeholder="When to use it"
              onSubmit={(description) => change(label!.id, { description })}
            />,
          ),
      },
      {
        id: "labels.delete",
        title: "Delete the label",
        keys: ["delete"],
        group: "Labels",
        hint: "delete",
        when,
        run: () => ui.perform(() => deleteLabel(ws, label!.id)),
      },
    ],
    { priority: 1 },
  )
  if (!label)
    return (
      <Empty
        title="No labels yet"
        text="A label marks issues that have something in common."
        keys={[["c", "new label"]]}
      />
    )
  return <RowList rows={rows} state={state} height={height} onOpen={open} />
}
