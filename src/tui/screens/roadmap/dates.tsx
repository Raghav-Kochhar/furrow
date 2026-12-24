import { updateProject } from "../../../core/actions/projects.ts"
import type { Project } from "../../../core/schema.ts"
import { formatDate } from "../../../core/util.ts"
import { useTheme, useToday, type Services } from "../../context.tsx"
import { dateItems } from "../../issues/pickers.tsx"
import { Picker } from "../../kit/picker.tsx"

interface DatePickerProps {
  title: string
  value: string | null
  /** Earlier dates are not offered. */
  from?: string | null
  onPick: (date: string | null) => void
}

/** Chooses a date, by suggestion or by typing it. The date that is set now comes first. */
export function DatePicker({ title, value, from, onPick }: DatePickerProps) {
  const theme = useTheme()
  const today = useToday()
  const items = (query: string) => {
    const offered = dateItems(theme, today, query, value !== null).filter((item) => !from || item.id >= from)
    if (!value || query.trim() || (from && value < from)) return offered
    const keep = { id: value, name: "Keep the date", aside: [{ text: formatDate(value, today), fg: theme.faint }] }
    return [keep, ...offered.filter((item) => item.id !== value)]
  }
  return (
    <Picker
      title={title}
      placeholder="friday, jan 12, 2w, 2027-01-31"
      items={items}
      checked={value ? [value] : []}
      onPick={(id) => onPick(id === "none" ? null : id)}
    />
  )
}

/** Asks for the start and then the target date of a project, and saves both as one step. */
export function openProjectDates({ ws, ui }: Services, project: Project): void {
  const askTarget = (startDate: string | null) =>
    ui.open(
      <DatePicker
        title={`Target date of ${project.name}`}
        value={project.targetDate}
        from={startDate}
        onPick={(targetDate) => ui.perform(() => updateProject(ws, project.id, { startDate, targetDate }))}
      />,
    )
  ui.open(<DatePicker title={`Start date of ${project.name}`} value={project.startDate} onPick={askTarget} />)
}
