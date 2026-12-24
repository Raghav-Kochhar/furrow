import { addDays, dateMs, daysBetween, formatDue, HOUR, toDate, weekStart } from "../../../core/util.ts"
import { useNow, useTheme } from "../../context.tsx"
import { dateItems } from "../../issues/pickers.tsx"
import { Picker, type PickerItem } from "../../kit/picker.tsx"

/** When something snoozed comes back, next to a text that already says today or tomorrow: "13:00", "Mon 9:00". */
export function formatReturn(ms: number, now: number): string {
  const date = new Date(ms)
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`
  const [day, today] = [toDate(ms), toDate(now)]
  return daysBetween(today, day) < 2 ? time : `${formatDue(day, today)} ${time}`
}

/** Asks how long to hide something. Days start at 9:00. */
export function SnoozeMenu({ title, onPick }: { title: string; onPick: (until: number) => void }) {
  const theme = useTheme()
  const now = useNow()
  const today = toDate(now)
  const morning = (date: string) => dateMs(date) + 9 * HOUR
  const item = (until: number, name: string): PickerItem => ({
    id: String(until),
    name,
    aside: [{ text: formatReturn(until, now), fg: theme.faint }],
  })
  const later = new Date(now).setHours(new Date(now).getHours() + 4, 0, 0, 0)
  const presets = [
    ...(toDate(later) === today ? [item(later, "Later today")] : []),
    item(morning(addDays(today, 1)), "Tomorrow"),
    item(morning(addDays(weekStart(today), 7)), "Next week"),
  ]
  const find = (query: string): PickerItem[] => {
    const text = query.trim().toLowerCase()
    const named = presets.filter((preset) => preset.name.toLowerCase().includes(text))
    if (!text) return named
    const typed = dateItems(theme, today, query, false)
      .filter((entry) => entry.id > today)
      .map((entry) => item(morning(entry.id), entry.name))
    return [...named, ...typed.filter((entry) => !named.some((preset) => preset.id === entry.id))]
  }
  return (
    <Picker
      title={title}
      placeholder="Or type a date: friday, jan 12, 2w"
      items={find}
      onPick={(until) => onPick(Number(until))}
    />
  )
}
