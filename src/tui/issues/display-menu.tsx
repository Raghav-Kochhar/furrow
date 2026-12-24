import { useState } from "react"
import { ISSUE_PROPS, type Display, type GroupBy, type IssueProp, type OrderBy } from "../../core/schema.ts"
import { useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog } from "../kit/dialog.tsx"
import { Line, type Seg } from "../kit/line.tsx"

const GROUPS: [GroupBy, string][] = [
  ["none", "Nothing"],
  ["status", "Status"],
  ["assignee", "Assignee"],
  ["priority", "Priority"],
  ["project", "Project"],
  ["milestone", "Milestone"],
  ["cycle", "Cycle"],
  ["label", "Label"],
  ["team", "Team"],
  ["parent", "Parent"],
]

const ORDERS: [OrderBy, string][] = [
  ["priority", "Priority"],
  ["manual", "Manual"],
  ["updated", "Last updated"],
  ["created", "Newest"],
  ["due", "Due date"],
  ["estimate", "Largest"],
  ["title", "Title"],
  ["status", "Status"],
]

const PROP_NAMES: Record<IssueProp, string> = {
  id: "Key",
  status: "Status",
  priority: "Priority",
  assignee: "Assignee",
  labels: "Labels",
  project: "Project",
  milestone: "Milestone",
  cycle: "Cycle",
  estimate: "Estimate",
  due: "Due date",
  links: "Pull requests",
  subissues: "Sub-issues",
  created: "Created",
  updated: "Updated",
}

interface Setting {
  name: string
  value: string
  /** Moves to the next or previous choice. */
  step: (by: number) => Display
}

function choices<K extends keyof Display>(
  display: Display,
  key: K,
  name: string,
  options: [Display[K], string][],
): Setting {
  const index = options.findIndex(([value]) => value === display[key])
  return {
    name,
    value: options[index]?.[1] ?? "",
    step: (by) => ({ ...display, [key]: options[(index + by + options.length) % options.length]![0] }),
  }
}

const YES_NO: [boolean, string][] = [
  [true, "Shown"],
  [false, "Hidden"],
]

function settings(display: Display): Setting[] {
  return [
    choices(display, "layout", "Layout", [
      ["list", "List"],
      ["board", "Board"],
    ]),
    choices(display, "groupBy", "Group by", GROUPS),
    // The columns of a board have no groups inside.
    ...(display.layout === "list" ? [choices(display, "subGroupBy", "Then by", GROUPS)] : []),
    choices(display, "orderBy", "Order by", ORDERS),
    choices(display, "descending", "Direction", [
      [false, "Normal"],
      [true, "Reversed"],
    ]),
    choices(display, "completed", "Finished issues", [
      ["week", "Past week"],
      ["month", "Past month"],
      ["all", "All"],
      ["none", "Hidden"],
    ]),
    choices(display, "subIssues", "Sub-issues", YES_NO),
    choices(display, "emptyGroups", "Empty groups", YES_NO),
  ]
}

/** Layout, grouping, order and visible properties. Every change applies at once. */
export function DisplayMenu({ initial, onChange }: { initial: Display; onChange: (display: Display) => void }) {
  const [display, setDisplay] = useState(initial)
  const [cursor, setCursor] = useState(0)
  const rows = settings(display)
  const total = rows.length + ISSUE_PROPS.length
  const change = (next: Display) => {
    setDisplay(next)
    onChange(next)
  }
  const toggle = (prop: IssueProp) =>
    change({
      ...display,
      props: display.props.includes(prop) ? display.props.filter((entry) => entry !== prop) : [...display.props, prop],
    })
  const step = (by: number) => {
    const row = rows[cursor]
    if (row) change(row.step(by))
    else if (cursor < total) toggle(ISSUE_PROPS[cursor - rows.length]!)
  }
  // Properties sit in two columns under the settings.
  const vertical = (by: number) => {
    const inProps = cursor >= rows.length
    const next = cursor + (inProps ? by * 2 : by)
    if (inProps && next < rows.length) setCursor(rows.length - 1)
    else setCursor(Math.min(total - 1, Math.max(0, next)))
  }
  const horizontal = (by: number) => {
    if (cursor < rows.length) return step(by)
    setCursor(Math.min(total - 1, Math.max(rows.length, cursor + by)))
  }
  useCommands([
    { id: "display.up", title: "Up", keys: ["up", "k"], hidden: true, run: () => vertical(-1) },
    { id: "display.down", title: "Down", keys: ["down", "j"], hidden: true, run: () => vertical(1) },
    { id: "display.left", title: "Previous", keys: ["left", "h"], hidden: true, run: () => horizontal(-1) },
    { id: "display.right", title: "Next", keys: ["right", "l"], hidden: true, run: () => horizontal(1) },
    { id: "display.toggle", title: "Toggle", keys: ["space", "return"], hidden: true, run: () => step(1) },
  ])
  return (
    <Dialog
      title="Display"
      width={52}
      height={rows.length + 2 + Math.ceil(ISSUE_PROPS.length / 2)}
      hints={[
        ["←→", "change"],
        ["space", "toggle"],
        ["esc", "close"],
      ]}
    >
      <DisplayRows
        rows={rows}
        display={display}
        cursor={cursor}
        onPoint={setCursor}
        onStep={(row) => change(row.step(1))}
        onToggle={toggle}
      />
    </Dialog>
  )
}

interface DisplayRowsProps {
  rows: Setting[]
  display: Display
  cursor: number
  onPoint: (index: number) => void
  onStep: (row: Setting) => void
  onToggle: (prop: IssueProp) => void
}

function DisplayRows({ rows, display, cursor, onPoint, onStep, onToggle }: DisplayRowsProps) {
  const theme = useTheme()
  const { width } = useSize()
  const half = Math.floor(width / 2)
  const prop = (index: number): Seg[] => {
    const id = ISSUE_PROPS[index]
    if (!id) return []
    const on = display.props.includes(id)
    const here = cursor === rows.length + index
    const click = {
      onClick: () => {
        onPoint(rows.length + index)
        onToggle(id)
      },
    }
    const bg = here ? { bg: theme.cursor } : {}
    return [
      { text: on ? " ■ " : " ▢ ", fg: on ? theme.accent : theme.faint, ...bg, ...click },
      { text: PROP_NAMES[id], width: half - 3, fg: on ? theme.text : theme.faint, ...bg, ...click },
    ]
  }
  return (
    <>
      {rows.map((row, i) => (
        <Line
          key={row.name}
          width={width}
          bg={i === cursor ? theme.cursor : undefined}
          onHover={(over) => over && onPoint(i)}
          onClick={() => onStep(row)}
          segs={[
            { text: ` ${row.name}`, fg: theme.soft, grow: true },
            { text: "◂ ", fg: theme.faint },
            { text: row.value, bold: true },
            { text: " ▸ ", fg: theme.faint },
          ]}
        />
      ))}
      <Line width={width} segs={[]} />
      <Line width={width} segs={[{ text: " Show on each issue", fg: theme.faint }]} />
      {Array.from({ length: Math.ceil(ISSUE_PROPS.length / 2) }, (_, i) => (
        <Line key={i} width={width} segs={[...prop(i * 2), ...prop(i * 2 + 1)]} />
      ))}
    </>
  )
}
