import { useState } from "react"
import { deleteTemplate, saveTemplate } from "../../../core/actions/organize.ts"
import { PRIORITIES, estimateName, estimateOptions, teamLabels } from "../../../core/model.ts"
import type { Priority, Team, Template, TemplateFields } from "../../../core/schema.ts"
import { slugify } from "../../../core/util.ts"
import { useClose, useMemory, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { MarkdownEditor, UnsavedLine, useDraft, type Draft } from "../../kit/editor.tsx"
import { labelSegs, priorityBar, prioritySegs } from "../../kit/glyphs.ts"
import { Line } from "../../kit/line.tsx"
import { Picker } from "../../kit/picker.tsx"
import { Form, type FormField } from "../../kit/form.tsx"
import { RowList, START, roomy, useRows, type Row } from "./rows.tsx"
import { sortedTeams, teamIcon } from "./teams.tsx"

type Entry = { team: Team; template?: Template }

export function TemplateSettings() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { height } = useSize()
  const list = sortedTeams(ws).flatMap((team): Row<Entry>[] => {
    const templates = ws.where("templates", "teamId", team.id).toSorted((a, b) => a.position - b.position)
    return [
      { kind: "heading", name: team.name },
      ...templates.map((template): Row<Entry> => ({
        kind: "item",
        id: template.id,
        data: { team, template },
        icon: [{ text: "≡", fg: theme.hues[team.hue] }],
        name: template.name,
        value: [{ text: template.description, fg: theme.soft, grow: true }],
        hints: [["enter", "edit"]],
      })),
      ...(templates.length === 0
        ? [
            {
              kind: "item",
              id: team.id,
              data: { team },
              icon: [{ text: "·", fg: theme.faint }],
              name: "None yet",
              quiet: true,
              value: [],
              hints: [["enter", "new template"]],
            } satisfies Row<Entry>,
          ]
        : []),
    ]
  })
  const rows = roomy(list, height)
  const state = useRows(rows, useMemory("settings.templates", START))
  const { team, template } = state.data!
  const open = () => ui.open(<TemplateForm teamId={team.id} template={template} onSaved={state.point} />)
  useCommands(
    [
      {
        id: "templates.edit",
        title: template ? "Edit the template" : `New template for ${team.name}`,
        keys: ["return", "e"],
        group: "Templates",
        hint: template ? "edit" : "new",
        run: open,
      },
      {
        id: "templates.create",
        title: "New template",
        keys: ["c"],
        group: "Templates",
        hint: "new",
        run: () => ui.open(<TemplateForm teamId={team.id} onSaved={state.point} />),
      },
      {
        id: "templates.delete",
        title: "Delete the template",
        keys: ["delete"],
        group: "Templates",
        hint: "delete",
        when: template !== undefined,
        run: () => ui.perform(() => deleteTemplate(ws, template!.id)),
      },
    ],
    { priority: 1 },
  )
  return <RowList rows={rows} state={state} height={height} onOpen={open} />
}

const NONE = "none"
const EMPTY: TemplateFields = {
  title: "",
  description: "",
  priority: 0,
  labelIds: [],
  assigneeId: null,
  projectId: null,
  estimate: null,
}
const EDITOR_HEIGHT = 8

interface TemplateFormProps {
  teamId: string
  template?: Template
  onSaved: (templateId: string) => void
}

function TemplateForm({ teamId: startTeam, template, onSaved }: TemplateFormProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const [teamId, setTeamId] = useState(startTeam)
  const [name, setName] = useState(template?.name ?? "")
  const [description, setDescription] = useState(template?.description ?? "")
  const [fields, setFields] = useState(template?.fields ?? EMPTY)
  const [writing, setWriting] = useState(false)
  const textName = `template.${template?.id ?? "new"}`
  const draft = useDraft(textName)
  useCommands([{ ...draft.discard, when: draft.text !== null && !writing }], { typing: true })
  const team = ws.get("teams", teamId)!
  const set = (patch: Partial<TemplateFields>) => setFields((current) => ({ ...current, ...patch }))
  const labels = teamLabels(ws, teamId).filter((label) => fields.labelIds.includes(label.id))

  const save = (text = draft.text ?? fields.description) =>
    ui.perform(() => {
      const labelIds = labels.map((label) => label.id)
      const saved = saveTemplate(ws, {
        id: template?.id,
        teamId,
        name: name.trim(),
        description: description.trim(),
        fields: { ...fields, labelIds, description: text },
      })
      onSaved(saved.id)
    })
  const pickTeam = () =>
    ui.open(
      <Picker
        title="Team"
        items={sortedTeams(ws).map((entry) => ({ id: entry.id, name: entry.name, icon: [teamIcon(theme, entry)] }))}
        checked={[teamId]}
        onPick={setTeamId}
      />,
    )
  const pickPriority = () =>
    ui.open(
      <Picker
        title="Priority"
        items={PRIORITIES.map((entry) => ({
          id: String(entry.value),
          name: entry.name,
          icon: [priorityBar(theme, entry.value)],
        }))}
        checked={[String(fields.priority)]}
        onPick={(value) => set({ priority: Number(value) as Priority })}
      />,
    )
  const pickEstimate = () =>
    ui.open(
      <Picker
        title="Estimate"
        items={[
          { id: NONE, name: "No estimate" },
          ...estimateOptions(team.estimates).map((entry) => ({ id: String(entry.value), name: entry.name })),
        ]}
        checked={[fields.estimate === null ? NONE : String(fields.estimate)]}
        onPick={(value) => set({ estimate: value === NONE ? null : Number(value) })}
      />,
    )
  const rows: FormField[] = [
    ...(template
      ? []
      : [{ label: "Team", shown: [teamIcon(theme, team), { text: ` ${team.name}` }], onPick: pickTeam }]),
    {
      label: "Name",
      value: name,
      onChange: setName,
      placeholder: "Bug report",
      problem: !name.trim() && "A template needs a name",
    },
    { label: "Description", value: description, onChange: setDescription, placeholder: "When to use it" },
    {
      label: "Issue title",
      value: fields.title,
      onChange: (title) => set({ title }),
      placeholder: "How the title of the new issue starts",
    },
    { label: "Priority", shown: prioritySegs(theme, fields.priority), onPick: pickPriority },
    {
      label: "Labels",
      shown: labels.length ? labelSegs(theme, labels, 4) : [{ text: "None", fg: theme.faint }],
      onPick: () =>
        ui.open(
          <TemplateLabels teamId={teamId} initial={fields.labelIds} onChange={(labelIds) => set({ labelIds })} />,
        ),
    },
    {
      label: "Estimate",
      shown: [
        fields.estimate === null
          ? { text: "None", fg: theme.faint }
          : { text: estimateName(team.estimates, fields.estimate) },
      ],
      onPick: pickEstimate,
    },
    { label: "Text", shown: [{ text: "Markdown", fg: theme.faint }], onPick: () => setWriting(true) },
  ]
  return (
    <Form
      title={template ? `Edit ${template.name}` : "New template"}
      verb="save"
      fields={rows}
      onSave={() => {
        const saved = save()
        if (saved) draft.discard.run()
        return saved
      }}
      paused={writing}
      below={{
        height: EDITOR_HEIGHT + 1,
        content: (
          <TemplateText
            name={textName}
            saved={fields.description}
            draft={draft}
            fileName={`${slugify(name) || "template"}.md`}
            writing={writing}
            onWrite={() => setWriting(true)}
            onSave={save}
            onLeave={() => setWriting(false)}
          />
        ),
      }}
    />
  )
}

interface TemplateTextProps {
  /** Names the text in memory while it is not saved. */
  name: string
  saved: string
  draft: Draft
  fileName: string
  writing: boolean
  onWrite: () => void
  onSave: (text: string) => boolean
  onLeave: () => void
}

/** The start of the text, or the editor in the same place. */
function TemplateText(props: TemplateTextProps) {
  const { name, saved, draft, fileName, writing, onWrite, onSave, onLeave } = props
  const theme = useTheme()
  const close = useClose()
  const { width } = useSize()
  if (writing) {
    return (
      <MarkdownEditor
        name={name}
        saved={saved}
        placeholder="The description that the new issue starts with"
        width={width}
        height={EDITOR_HEIGHT}
        fileName={fileName}
        onSave={onSave}
        onClose={(done) => (done ? close() : onLeave())}
      />
    )
  }
  const text = draft.text ?? saved
  const lines = (text || "No text yet").split("\n").slice(0, EDITOR_HEIGHT)
  return (
    <box flexDirection="column" height={EDITOR_HEIGHT + 1}>
      {lines.map((line, i) => (
        <Line
          key={i}
          width={width}
          onClick={onWrite}
          segs={[{ text: line, fg: text ? theme.soft : theme.faint, grow: true }]}
        />
      ))}
      {draft.text !== null && <UnsavedLine draft={draft} width={width} />}
    </box>
  )
}

interface TemplateLabelsProps {
  teamId: string
  initial: string[]
  onChange: (labelIds: string[]) => void
}

function TemplateLabels({ teamId, initial, onChange }: TemplateLabelsProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const [chosen, setChosen] = useState(initial)
  const labels = teamLabels(ws, teamId)
  const toggle = (id: string) => {
    const group = labels.find((label) => label.id === id)!.group
    // A label takes the place of the other one of its group, as it does on an issue.
    const others = chosen.filter(
      (other) => other !== id && (group === null || ws.get("labels", other)?.group !== group),
    )
    const next = chosen.includes(id) ? others : [...others, id]
    setChosen(next)
    onChange(next)
  }
  return (
    <Picker
      multi
      title="Labels"
      items={labels.map((label) => ({
        id: label.id,
        name: label.name,
        icon: [{ text: "•", fg: theme.hues[label.hue] }],
        group: label.group ?? "Other labels",
      }))}
      checked={chosen}
      onPick={toggle}
    />
  )
}
