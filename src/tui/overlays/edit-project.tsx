import { useState } from "react"
import { createProject, updateProject } from "../../core/actions/projects.ts"
import type { Project } from "../../core/schema.ts"
import { useServices, useTheme, useToday } from "../context.tsx"
import { Form } from "../kit/form.tsx"
import {
  FIELD_NAMES,
  FieldMenu,
  fieldSegs,
  type ProjectField,
  type ProjectValues,
} from "../screens/projects/fields.tsx"

type Values = ProjectValues & Pick<Project, "name" | "summary">

const MENUS: ProjectField[] = ["teamIds", "status", "priority", "leadId", "memberIds", "startDate", "targetDate", "hue"]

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
  const theme = useTheme()
  const today = useToday()
  const [values, setValues] = useState<Values>(() => {
    const { name, summary, teamIds, status, priority, leadId, memberIds, startDate, targetDate, hue } = {
      ...NEW,
      ...(project ?? defaults),
    }
    return { name, summary, teamIds, status, priority, leadId, memberIds, startDate, targetDate, hue }
  })
  const change = (patch: Partial<Values>) => setValues((current) => ({ ...current, ...patch }))
  const pick = (patch: Partial<Values>) => {
    // Enter on the only team would turn it off, and people press enter to go through the form.
    if (patch.teamIds?.length === 0) {
      ui.toast("A project needs at least one team", { tone: "danger" })
      return false
    }
    change(patch)
  }
  const save = () =>
    ui.perform(() => {
      if (project) updateProject(ws, project.id, { ...values, name: values.name.trim() })
      else onCreated?.(createProject(ws, values))
    })
  return (
    <Form
      title={project ? `Edit ${project.name}` : "New project"}
      verb={project ? "save" : "create"}
      onSave={save}
      fields={[
        {
          label: "Name",
          value: values.name,
          onChange: (name) => change({ name }),
          placeholder: "What the project is called",
          problem: !values.name.trim() && "A project needs a name",
        },
        {
          label: "Summary",
          value: values.summary,
          onChange: (summary) => change({ summary }),
          placeholder: "What it changes, in one line",
        },
        ...MENUS.map((field, i) => ({
          label: FIELD_NAMES[field],
          gap: i === 0,
          shown: fieldSegs(ws, theme, today, field, values),
          onPick: () =>
            ui.open(
              <FieldMenu field={field} name={values.name.trim() || "the project"} values={values} onChange={pick} />,
            ),
        })),
      ]}
    />
  )
}
