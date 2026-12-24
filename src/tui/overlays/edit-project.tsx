import { useState } from "react"
import { createProject, updateProject } from "../../core/actions/projects.ts"
import type { Project } from "../../core/schema.ts"
import { useClose, useServices, useSize, useTheme, useToday } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "../kit/dialog.tsx"
import { Line } from "../kit/line.tsx"
import {
  FIELD_NAMES,
  FieldMenu,
  fieldSegs,
  type ProjectField,
  type ProjectValues,
} from "../screens/projects/fields.tsx"

type Values = ProjectValues & Pick<Project, "name" | "summary">

const TEXTS = ["name", "summary"] as const
const MENUS: ProjectField[] = ["teamIds", "status", "priority", "leadId", "memberIds", "startDate", "targetDate", "hue"]
const ROWS = [...TEXTS, ...MENUS]
const LABEL_WIDTH = 12

const NEW: Values = {
  name: "",
  summary: "",
  teamIds: [],
  status: "planned",
  priority: 0,
  leadId: null,
  memberIds: [],
  startDate: null,
  targetDate: null,
  hue: "wheat",
}

interface EditProjectProps {
  /** Left out to create a project. */
  project?: Project
  /** What a new project starts with. */
  defaults?: Partial<Values>
  onCreated?: (project: Project) => void
}

/** The form for a new project, or for the details of an existing one. */
export function EditProject({ project, defaults, onCreated }: EditProjectProps) {
  const { ws, ui } = useServices()
  const close = useClose()
  const [values, setValues] = useState<Values>(() => {
    const { name, summary, teamIds, status, priority, leadId, memberIds, startDate, targetDate, hue } = {
      ...NEW,
      ...(project ?? defaults),
    }
    return { name, summary, teamIds, status, priority, leadId, memberIds, startDate, targetDate, hue }
  })
  const [row, setRow] = useState(0)
  const change = (patch: Partial<Values>) => setValues((current) => ({ ...current, ...patch }))
  const step = (by: number) => setRow((row + by + ROWS.length) % ROWS.length)
  const openMenu = (field: ProjectField) =>
    ui.open(<FieldMenu field={field} name={values.name.trim() || "the project"} values={values} onChange={change} />)
  const save = () => {
    const saved = ui.perform(() => {
      if (project) updateProject(ws, project.id, { ...values, name: values.name.trim() })
      else onCreated?.(createProject(ws, values))
    })
    if (saved) close()
  }
  const current = ROWS[row]!
  const inText = current === "name" || current === "summary"
  useCommands(
    [
      { id: "form.next", title: "Next field", keys: ["tab", "down"], hidden: true, run: () => step(1) },
      { id: "form.previous", title: "Previous field", keys: ["shift+tab", "up"], hidden: true, run: () => step(-1) },
      { id: "form.save", title: "Save", keys: ["ctrl+s"], hidden: true, run: save },
    ],
    { typing: true },
  )
  useCommands([
    { id: "form.down", title: "Next field", keys: ["j"], hidden: true, run: () => step(1) },
    { id: "form.up", title: "Previous field", keys: ["k"], hidden: true, run: () => step(-1) },
    {
      id: "form.choose",
      title: "Choose",
      keys: ["return"],
      hidden: true,
      when: !inText,
      run: () => openMenu(current as ProjectField),
    },
  ])
  return (
    <Dialog
      title={project ? `Edit ${project.name}` : "New project"}
      width={76}
      height={ROWS.length + 2}
      hints={[
        ["tab", "next"],
        ["enter", inText ? "next" : "choose"],
        ["ctrl+s", project ? "save" : "create"],
        ["esc", "cancel"],
      ]}
    >
      <FormRows
        values={values}
        row={row}
        onText={change}
        onRow={setRow}
        onNext={() => step(1)}
        onMenu={(field, index) => {
          setRow(index)
          openMenu(field)
        }}
      />
    </Dialog>
  )
}

interface FormRowsProps {
  values: Values
  row: number
  onText: (patch: Partial<Values>) => void
  onRow: (row: number) => void
  onNext: () => void
  onMenu: (field: ProjectField, row: number) => void
}

function FormRows({ values, row, onText, onRow, onNext, onMenu }: FormRowsProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width } = useSize()
  const label = (text: string, on: boolean) => [
    { text: on ? "▸ " : "  ", fg: theme.accent },
    { text, width: LABEL_WIDTH - 2, fg: on ? theme.text : theme.faint },
  ]
  const placeholders = { name: "What the project is called", summary: "What it changes, in one line" }
  return (
    <>
      <Line width={width} segs={[]} />
      {TEXTS.map((name, i) => (
        <box key={name} flexDirection="row" width={width} height={1}>
          <Line width={LABEL_WIDTH} segs={label(name === "name" ? "Name" : "Summary", row === i)} />
          <Field
            value={values[name]}
            onChange={(text) => onText({ [name]: text })}
            onSubmit={onNext}
            placeholder={placeholders[name]}
            width={width - LABEL_WIDTH}
            focused={row === i}
            onFocus={() => onRow(i)}
            bg={theme.well}
          />
        </box>
      ))}
      <Line width={width} segs={[]} />
      {MENUS.map((field, i) => {
        const index = TEXTS.length + i
        const on = row === index
        return (
          <Line
            key={field}
            width={width}
            bg={on ? theme.cursor : undefined}
            onClick={() => onMenu(field, index)}
            segs={[...label(FIELD_NAMES[field], on), ...fieldSegs(ws, theme, today, field, values)]}
          />
        )
      })}
    </>
  )
}
