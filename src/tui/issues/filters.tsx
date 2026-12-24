import { createView } from "../../core/actions/organize.ts"
import {
  FILTER_FIELDS,
  NO_FILTER,
  describeRule,
  filterOptions,
  resolveDate,
  textRule,
  type FilterOption,
} from "../../core/query.ts"
import type { Display, Filter, FilterField, FilterRule } from "../../core/schema.ts"
import { formatDate, fuzzy, parseDate } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useServices, useSize, useTheme, useToday } from "../context.tsx"
import { Field, Prompt } from "../kit/dialog.tsx"
import { categorySeg } from "../kit/glyphs.ts"
import { Line, type Seg, type Segs } from "../kit/line.tsx"
import { Picker, matching, type PickerItem } from "../kit/picker.tsx"
import type { UiStore } from "../state.ts"
import type { Theme } from "../theme/themes.ts"

interface FilterProps {
  teamId: string | null
  filter: Filter
  onChange: (filter: Filter) => void
}

const fieldKind = (field: FilterField) => FILTER_FIELDS.find((entry) => entry.field === field)!.kind

function optionIcon(theme: Theme, option: FilterOption): Seg {
  if (option.category) return categorySeg(theme, option.category, option.hue ?? "stone")
  return option.hue ? { text: "•", fg: theme.hues[option.hue] } : { text: " " }
}

/** Adds a value to the rule of its field, or starts a new rule. */
function withValue(filter: Filter, field: FilterField, op: FilterRule["op"], value: string): Filter {
  const at = filter.rules.findIndex(
    (rule) => rule.field === field && rule.op === op && op !== "before" && op !== "after",
  )
  if (at < 0) return { ...filter, rules: [...filter.rules, { field, op, values: [value] }] }
  const rules = filter.rules.with(at, {
    ...filter.rules[at]!,
    values: [...new Set([...filter.rules[at]!.values, value])],
  })
  return { ...filter, rules }
}

/** Finds a field or a value in one step: typing "urgent" offers "Priority is Urgent". */
export function FilterMenu({ teamId, filter, onChange }: FilterProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const find = (query: string): PickerItem[] => {
    const fields = FILTER_FIELDS.filter((entry) => !(entry.field === "team" && teamId))
    const current: PickerItem[] = [
      ...filter.rules.map((rule, i) => {
        const { field, op, value } = describeRule(ws, rule, today)
        return { id: `rule:${i}`, name: `${field} ${op} ${value}`, icon: [{ text: "▪", fg: theme.accent }] }
      }),
      ...(filter.rules.length > 1
        ? [
            {
              id: "match",
              name:
                filter.match === "all" ? "Match any condition instead of all" : "Match all conditions instead of any",
            },
          ]
        : []),
      ...(filter.rules.length > 0 ? [{ id: "clear", name: "Clear all filters" }] : []),
    ]
    if (!query.trim()) {
      return [
        ...current,
        ...fields.map((entry) => ({
          id: `field:${entry.field}`,
          name: entry.name,
          aside: [{ text: "▸", fg: theme.faint }],
        })),
      ]
    }
    const scored = fields.flatMap((entry): { score: number; item: PickerItem }[] => {
      const byField = fuzzy(query, entry.name)
      const values = entry.kind !== "choice" ? [] : filterOptions(ws, entry.field, teamId)
      return [
        ...(byField
          ? [
              {
                score: byField.score + 50,
                item: { id: `field:${entry.field}`, name: entry.name, aside: [{ text: "▸", fg: theme.faint }] },
              },
            ]
          : []),
        ...values.flatMap((option) => {
          const hit = fuzzy(query, option.name)
          if (!hit || hit.score < 100) return []
          return [
            {
              score: hit.score,
              item: {
                id: `value:${entry.field}:${option.value}`,
                name: option.name,
                icon: [optionIcon(theme, option)],
                aside: [{ text: entry.name, fg: theme.faint }],
              },
            },
          ]
        }),
      ]
    })
    for (const item of current) {
      const hit = fuzzy(query, item.name)
      if (hit && hit.score >= 100) scored.push({ score: hit.score, item })
    }
    return scored.toSorted((a, b) => b.score - a.score).map(({ item }) => item)
  }
  const pick = (id: string) => {
    const [kind, field, ...rest] = id.split(":")
    if (kind === "clear") onChange(NO_FILTER)
    else if (kind === "match") onChange({ ...filter, match: filter.match === "all" ? "any" : "all" })
    else if (kind === "rule")
      ui.open(<RuleMenu teamId={teamId} filter={filter} index={Number(field)} onChange={onChange} />)
    else if (kind === "value") onChange(withValue(filter, field as FilterField, "is", rest.join(":")))
    else openField(field as FilterField)
  }
  const openField = (field: FilterField) => {
    if (fieldKind(field) === "text") {
      ui.open(
        <Prompt
          title="Text contains"
          placeholder="Words in the title or description"
          onSubmit={(text) => text !== "" && onChange(withValue(filter, field, "is", text))}
        />,
      )
      return
    }
    const op = fieldKind(field) === "date" ? "before" : "is"
    const next: Filter = { ...filter, rules: [...filter.rules, { field, op, values: [] }] }
    ui.open(<RuleMenu teamId={teamId} filter={next} index={next.rules.length - 1} onChange={onChange} />)
  }
  return <Picker title="Filter" placeholder="A property or a value, such as urgent" items={find} onPick={pick} />
}

interface RuleMenuProps extends FilterProps {
  index: number
}

/** Changes one condition: its values, whether it is reversed, or removes it. */
function RuleMenu({ teamId, filter, index, onChange }: RuleMenuProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const rule = filter.rules[index]!
  const name = FILTER_FIELDS.find((entry) => entry.field === rule.field)!.name
  const dated = fieldKind(rule.field) === "date"
  const replace = (next: FilterRule | null) =>
    onChange({ ...filter, rules: next ? filter.rules.with(index, next) : filter.rules.toSpliced(index, 1) })
  const reversed = { is: "not", not: "is", before: "after", after: "before" } as const
  const flipNames = { is: "is not", not: "is", before: "after", after: "before" }
  const extras: PickerItem[] = [
    {
      id: "op",
      name: `Change to "${name.toLowerCase()} ${flipNames[rule.op]}"`,
      icon: [{ text: "⇄", fg: theme.faint }],
    },
    ...(rule.values.length > 0
      ? [{ id: "remove", name: "Remove this condition", icon: [{ text: "✗", fg: theme.danger }] }]
      : []),
  ]
  const options = filterOptions(ws, rule.field, teamId).map((option) => ({
    id: `value:${option.value}`,
    name: option.name,
    icon: [optionIcon(theme, option)],
  }))
  const dates = (query: string): PickerItem[] => {
    if (!query.trim()) return [...options, ...extras]
    const listed = matching(options, query)
    const typed = parseDate(query, today)
    // A listed day such as "Today" moves along in a saved view, so it wins over the same day as a fixed date.
    if (listed.some((option) => resolveDate(option.id.slice("value:".length), today) === typed)) return listed
    return [...(typed ? [{ id: `value:${typed}`, name: formatDate(typed, today) }] : []), ...listed]
  }
  const pick = (id: string) => {
    if (id === "remove") return replace(null)
    if (id === "op") {
      const next = { ...rule, op: reversed[rule.op] }
      if (rule.values.length > 0) replace(next)
      ui.open(
        <RuleMenu
          teamId={teamId}
          filter={{ ...filter, rules: filter.rules.with(index, next) }}
          index={index}
          onChange={onChange}
        />,
      )
      return
    }
    const value = id.slice("value:".length)
    if (dated) return replace({ ...rule, values: [value] })
    const values = rule.values.includes(value)
      ? rule.values.filter((entry) => entry !== value)
      : [...rule.values, value]
    replace(values.length > 0 ? { ...rule, values } : null)
  }
  return (
    <Picker
      title={`${name} ${describeRule(ws, rule, today).op}`}
      placeholder={dated ? "jan 12, 2027-01-31" : "Type to find a value"}
      items={dated ? dates : [...options, ...extras]}
      checked={rule.values.map((value) => `value:${value}`)}
      onPick={pick}
    />
  )
}

interface ShownList {
  /** The fixed part of the list. */
  scope: FilterRule[]
  filter: Filter
  find: string | null
  display: Display
}

/** Saves what a list shows as a view: its fixed part and the typed words become conditions. */
export function saveAsView(ws: Workspace, ui: UiStore, teamId: string | null, list: ShownList): void {
  const { scope, filter, find, display } = list
  // A view has its own team, so it does not need the team as a condition.
  const fixed = [
    ...scope.filter((rule) => rule.field !== "team" || rule.values[0] !== teamId),
    ...(find ? [textRule(find)] : []),
  ]
  const together = filter.match === "all" || filter.rules.length < 2
  if (fixed.length > 0 && !together)
    return ui.toast("To save this list as a view, press f and match all conditions instead of any", { tone: "danger" })
  const rules = [...fixed, ...filter.rules]
  ui.open(
    <Prompt
      title="Save as a view"
      placeholder="Name of the view"
      onSubmit={(name) => {
        let viewId = ""
        const saved = ui.perform(() => {
          viewId = createView(ws, { name, teamId, filter: { match: together ? "all" : "any", rules }, display }).id
        })
        if (saved) ui.go({ name: "view", viewId })
        return saved
      }}
    />,
  )
}

interface FilterBarProps extends FilterProps {
  display: Display
  /** How many issues the next change applies to, also those in collapsed groups. Zero without a selection. */
  selected: number
  shown: number
  total: number
  /** The quick text filter, or null while it is closed. */
  find: string | null
  finding: boolean
  onFind: (text: string | null) => void
  onFindDone: () => void
  onOpenDisplay: () => void
  /** Set when the filter or display differs from the saved view. */
  changed?: { onSave: () => void; onReset: () => void }
}

const GROUP_NAMES = {
  none: "",
  status: "status",
  assignee: "assignee",
  priority: "priority",
  project: "project",
  milestone: "milestone",
  cycle: "cycle",
  label: "label",
  team: "team",
  parent: "parent",
}

/** The row above a list: active filters on the left, how the list is arranged on the right. */
export function FilterBar(props: FilterBarProps) {
  const {
    teamId,
    filter,
    onChange,
    display,
    selected,
    shown,
    total,
    find,
    finding,
    onFind,
    onFindDone,
    onOpenDisplay,
    changed,
  } = props
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width } = useSize()
  const chips = filter.rules.flatMap((rule, i): Seg[] => {
    const { field, op, value } = describeRule(ws, rule, today)
    const edit = () => ui.open(<RuleMenu teamId={teamId} filter={filter} index={i} onChange={onChange} />)
    return [
      { text: ` ${field} `, bg: theme.line, fg: theme.soft, onClick: edit },
      { text: `${op} `, bg: theme.line, fg: theme.faint, onClick: edit },
      { text: `${value} `, bg: theme.line, fg: theme.text, bold: true, onClick: edit },
      {
        text: "✗ ",
        bg: theme.line,
        fg: theme.faint,
        onClick: () => onChange({ ...filter, rules: filter.rules.toSpliced(i, 1) }),
      },
      { text: i < filter.rules.length - 1 ? (filter.match === "all" ? " " : " or ") : " ", fg: theme.faint },
    ]
  })
  const arranged = [
    shown === total ? `${total}` : `${shown} of ${total}`,
    display.groupBy !== "none" && `by ${GROUP_NAMES[display.groupBy]}`,
    `${display.orderBy === "manual" ? "manual order" : `${display.orderBy} first`}`,
  ]
  const right: Segs = [
    changed && { text: " save ", fg: theme.onAccent, bg: theme.accent, onClick: changed.onSave },
    changed && { text: " reset ", fg: theme.soft, onClick: changed.onReset },
    selected > 0 && { text: ` ✓ ${selected} selected `, fg: theme.accent },
    { text: ` ${arranged.filter(Boolean).join(" · ")} `, fg: theme.faint, drop: 1, onClick: onOpenDisplay },
    { text: display.layout === "board" ? "▥ " : "☰ ", fg: theme.soft, onClick: onOpenDisplay },
  ]
  if (find !== null && finding) {
    return (
      <box flexDirection="row" width={width} height={1}>
        <Line width={3} segs={[{ text: " ⌕ ", fg: theme.accent }]} />
        <Field
          value={find}
          onChange={onFind}
          onSubmit={onFindDone}
          placeholder="Find in this list"
          width={width - 3}
          focused
        />
      </box>
    )
  }
  const add = () => ui.open(<FilterMenu teamId={teamId} filter={filter} onChange={onChange} />)
  return (
    <Line
      width={width}
      segs={[
        { text: " " },
        find !== null && { text: ` ⌕ ${find} ✗ `, bg: theme.line, fg: theme.text, onClick: () => onFind(null) },
        find !== null && { text: " " },
        ...chips,
        { text: "f", fg: theme.accent, bold: true, onClick: add },
        { text: filter.rules.length > 0 ? " more" : " filter", fg: theme.faint, onClick: add },
        { text: "", grow: true },
        ...right,
      ]}
    />
  )
}
