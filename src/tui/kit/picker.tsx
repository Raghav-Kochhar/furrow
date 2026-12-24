import { useRef, useState } from "react"
import { clamp, fuzzy } from "../../core/util.ts"
import { useClose, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Dialog, Field } from "./dialog.tsx"
import { Line, type Seg, type Segs } from "./line.tsx"
import { VirtualList } from "./virtual-list.tsx"

export interface PickerItem {
  id: string
  name: string
  /** Symbols in front of the name. */
  icon?: Seg[]
  /** Quiet text at the right end, such as a key or a count. */
  aside?: Segs
  /** Heading that the item appears under while nothing is typed. */
  group?: string
  /** More words that find the item. */
  keywords?: string
}

interface PickerProps {
  title: string
  placeholder?: string
  /** A function gets the typed text and returns finished results, for dates and full-text search. */
  items: PickerItem[] | ((query: string) => PickerItem[])
  /** Items that are on now. They show a check mark. */
  checked?: string[]
  /** Lets tab toggle items without closing. */
  multi?: boolean
  /** Runs for the chosen item. The picker closes first, except for a tab in a multi picker. */
  onPick: (id: string) => void
  /** Runs when the cursor moves, for live previews. */
  onMove?: (id: string) => void
  /** Runs when the user leaves without choosing. */
  onCancel?: () => void
  /** Offers to create something from the typed text when nothing matches it exactly. */
  onCreate?: (name: string) => void
  /** What onCreate makes: "label". */
  createNoun?: string
  width?: number
  maxRows?: number
}

/** The items whose name contains the typed words, for lists that also read the text in another way. */
export const matching = (items: PickerItem[], query: string): PickerItem[] =>
  items.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))

type Row =
  | { kind: "heading"; name: string }
  | { kind: "item"; item: PickerItem; at: number[] }
  | { kind: "create"; name: string }

function buildRows(items: PickerProps["items"], query: string, canCreate: boolean): Row[] {
  if (typeof items === "function") return items(query).map((item) => ({ kind: "item", item, at: [] }))
  const text = query.trim()
  if (!text) {
    const rows: Row[] = []
    let group: string | undefined
    for (const item of items) {
      if (item.group && item.group !== group) rows.push({ kind: "heading", name: item.group })
      group = item.group
      rows.push({ kind: "item", item, at: [] })
    }
    return rows
  }
  const found = items.flatMap((item) => {
    const byName = fuzzy(text, item.name)
    if (byName) return [{ item, at: byName.at, score: byName.score + 40 }]
    const byKeyword = item.keywords ? fuzzy(text, item.keywords) : null
    // Loose matches in long keyword lists are mostly noise, so keywords have to contain the text.
    return byKeyword && byKeyword.score >= 100 ? [{ item, at: [], score: byKeyword.score }] : []
  })
  const rows: Row[] = found.toSorted((a, b) => b.score - a.score).map(({ item, at }) => ({ kind: "item", item, at }))
  const exact = items.some((item) => item.name.toLowerCase() === text.toLowerCase())
  return canCreate && !exact ? [...rows, { kind: "create", name: text }] : rows
}

/** A dialog with a search field and a list. Most choices in the app go through it. */
export function Picker(props: PickerProps) {
  const { title, placeholder = "Type to filter", items, checked = [], multi = false, width = 56, maxRows = 12 } = props
  const close = useClose()
  const [query, setQuery] = useState("")
  /** The field reports a change even when the picker clears it, and that must not count as typing. */
  const cleared = useRef(false)
  /** True right after tab toggled the item under the cursor, until the user types or moves. */
  const [settled, setSettled] = useState(false)
  const rows = buildRows(items, query, props.onCreate !== undefined)
  const selectable = rows.flatMap((row, i) => (row.kind === "heading" ? [] : [i]))
  const [cursor, setCursor] = useState(() => {
    const on = rows.findIndex((row) => row.kind === "item" && checked.includes(row.item.id))
    return Math.max(0, selectable.indexOf(on))
  })
  const position = clamp(cursor, 0, Math.max(0, selectable.length - 1))
  const current = rows[selectable[position] ?? -1]

  const move = (to: number) => {
    const next = clamp(to, 0, Math.max(0, selectable.length - 1))
    setCursor(next)
    setSettled(false)
    const row = rows[selectable[next] ?? -1]
    if (row?.kind === "item") props.onMove?.(row.item.id)
  }
  const run = (row: Row | undefined) => {
    if (row?.kind === "item") props.onPick(row.item.id)
    else if (row?.kind === "create") props.onCreate!(row.name)
  }
  const choose = (row: Row | undefined) => {
    if (!row || row.kind === "heading") return
    close()
    run(row)
  }
  /** Toggles an item and stays open. Enter right after it only closes, so it does not toggle the item back. */
  const toggle = (row: Row | undefined) => {
    if (!row || row.kind === "heading") return
    run(row)
    setSettled(true)
    if (!query) return
    cleared.current = true
    setQuery("")
    const all = buildRows(items, "", false).filter((entry) => entry.kind === "item")
    setCursor(
      Math.max(
        0,
        all.findIndex((entry) => row.kind === "item" && entry.item.id === row.item.id),
      ),
    )
  }
  const cancel = () => {
    close()
    props.onCancel?.()
  }
  useCommands(
    [
      { id: "picker.up", title: "Up", keys: ["up", "ctrl+p"], hidden: true, run: () => move(position - 1) },
      { id: "picker.down", title: "Down", keys: ["down", "ctrl+n"], hidden: true, run: () => move(position + 1) },
      { id: "picker.pageup", title: "Page up", keys: ["pageup"], hidden: true, run: () => move(position - 10) },
      { id: "picker.pagedown", title: "Page down", keys: ["pagedown"], hidden: true, run: () => move(position + 10) },
      {
        id: "picker.choose",
        title: "Choose",
        keys: ["return"],
        hidden: true,
        run: () => (settled ? close() : choose(current)),
      },
      {
        id: "picker.toggle",
        title: "Toggle",
        keys: ["tab"],
        hidden: true,
        when: multi,
        run: () => toggle(current),
      },
    ],
    { typing: true },
  )

  const height = Math.max(1, Math.min(rows.length, maxRows))
  return (
    <Dialog
      title={title}
      width={width}
      height={height + 2}
      hints={
        multi
          ? [
              ["enter", "apply"],
              ["tab", "add more"],
              ["esc", "close"],
            ]
          : [
              ["enter", "choose"],
              ["esc", "close"],
            ]
      }
      onEscape={cancel}
    >
      <PickerBody
        rows={rows}
        cursor={selectable[position] ?? -1}
        checked={checked}
        query={query}
        placeholder={placeholder}
        createNoun={props.createNoun ?? "item"}
        onQuery={(text) => {
          if (cleared.current && text === "") {
            cleared.current = false
            return
          }
          setQuery(text)
          setCursor(0)
          setSettled(false)
        }}
        onChoose={(row) => (multi ? toggle(row) : choose(row))}
        // The pointer can report the row that it is on after a click there, and that is no move.
        onPoint={(row) => row !== selectable[position] && move(selectable.indexOf(row))}
      />
    </Dialog>
  )
}

interface PickerBodyProps {
  rows: Row[]
  cursor: number
  checked: string[]
  query: string
  placeholder: string
  createNoun: string
  onQuery: (text: string) => void
  onChoose: (row: Row) => void
  onPoint: (row: number) => void
}

function PickerBody({
  rows,
  cursor,
  checked,
  query,
  placeholder,
  createNoun,
  onQuery,
  onChoose,
  onPoint,
}: PickerBodyProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  return (
    <>
      <Field value={query} onChange={onQuery} placeholder={placeholder} width={width} focused />
      <Line width={width} segs={[{ text: "─".repeat(width), fg: theme.line }]} />
      {rows.length === 0 && <Line width={width} segs={[{ text: "Nothing matches", fg: theme.faint }]} />}
      <VirtualList
        count={rows.length}
        cursor={cursor}
        width={width}
        height={Math.max(1, height - 2)}
        render={(index, inner) => {
          const row = rows[index]!
          if (row.kind === "heading") return <Line width={inner} segs={[{ text: row.name, fg: theme.faint }]} />
          const on = index === cursor
          const background = on ? theme.cursor : undefined
          const press = {
            onClick: () => {
              onPoint(index)
              onChoose(row)
            },
            onHover: (over: boolean) => over && onPoint(index),
          }
          if (row.kind === "create") {
            return (
              <Line
                width={inner}
                bg={background}
                {...press}
                segs={[
                  { text: "+ ", fg: theme.accent },
                  { text: `Create ${createNoun} "${row.name}"`, grow: true },
                ]}
              />
            )
          }
          const { item } = row
          const icon = item.icon ?? []
          return (
            <Line
              width={inner}
              bg={background}
              {...press}
              segs={[
                { text: on ? "▸ " : "  ", fg: theme.accent },
                ...icon,
                icon.length > 0 && { text: " " },
                ...highlight(item.name, row.at, theme.accent, on),
                { text: "", grow: true },
                ...(item.aside ? [{ text: "  " }, ...item.aside] : []),
                { text: checked.includes(item.id) ? " ✓" : "  ", fg: theme.accent },
              ]}
            />
          )
        }}
      />
    </>
  )
}

/** Splits a name so that the letters that matched stand out. */
export function highlight(text: string, at: number[], color: string, bold = false): Seg[] {
  if (at.length === 0) return [{ text, bold }]
  const hits = new Set(at)
  const segs: Seg[] = []
  for (let i = 0; i < text.length;) {
    const hit = hits.has(i)
    let end = i + 1
    while (end < text.length && hits.has(end) === hit) end++
    segs.push(hit ? { text: text.slice(i, end), fg: color, bold: true } : { text: text.slice(i, end), bold })
    i = end
  }
  return segs
}
