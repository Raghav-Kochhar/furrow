import { useState } from "react"
import { useSize, useTheme } from "../context.tsx"
import type { ListedCommand } from "../keys.tsx"
import { Dialog, Field } from "../kit/dialog.tsx"
import { Line, Rule, textWidth, type Segs } from "../kit/line.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import { useCommands } from "../keys.tsx"

type Row = { heading: string } | { command: ListedCommand } | null

/** Every shortcut that applies where the user was, by group, with a filter. */
export function Help({ commands }: { commands: ListedCommand[] }) {
  const [query, setQuery] = useState("")
  const [top, setTop] = useState(0)
  const screen = useSize()
  const text = query.trim().toLowerCase()
  const bound = commands.filter(
    (command) => command.keys.length > 0 && `${command.title} ${command.keys.join(" ")}`.toLowerCase().includes(text),
  )
  const groups = [...Map.groupBy(bound, (command) => command.group)]
  const blocks = groups.map(([heading, items]): Row[] => [{ heading }, ...items.map((command) => ({ command })), null])
  // Fill the shorter column first, so both end at about the same height.
  const columns: [Row[], Row[]] = [[], []]
  for (const block of blocks) (columns[0].length <= columns[1].length ? columns[0] : columns[1]).push(...block)
  const rows = Math.max(columns[0].length, columns[1].length)
  const height = Math.min(rows, screen.height - 10)
  useCommands(
    [
      {
        id: "help.down",
        title: "Down",
        keys: ["down", "pagedown"],
        hidden: true,
        run: () => setTop(Math.min(rows - 1, top + height)),
      },
      {
        id: "help.up",
        title: "Up",
        keys: ["up", "pageup"],
        hidden: true,
        run: () => setTop(Math.max(0, top - height)),
      },
    ],
    { typing: true },
  )
  return (
    <Dialog
      title="Keyboard"
      width={92}
      height={Math.max(3, height) + 2}
      hints={[
        ["↑↓", "scroll"],
        ["esc", "close"],
      ]}
    >
      <HelpBody
        columns={columns}
        rows={rows}
        top={top}
        query={query}
        onQuery={(value) => {
          setQuery(value)
          setTop(0)
        }}
      />
    </Dialog>
  )
}

interface HelpBodyProps {
  columns: [Row[], Row[]]
  rows: number
  top: number
  query: string
  onQuery: (query: string) => void
}

function HelpBody({ columns, rows, top, query, onQuery }: HelpBodyProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  const half = Math.floor((width - 3) / 2)
  const cell = (row: Row | undefined): Segs => {
    if (!row) return [{ text: "", width: half }]
    if ("heading" in row) return [{ text: row.heading, width: half, fg: theme.accent, bold: true }]
    const { title, keys } = row.command
    const both = `  ${keys.slice(0, 2).join("  ")}`
    // The second key only shows where it does not cut the title.
    const shown = textWidth(title) + textWidth(both) <= half ? both : `  ${keys[0]}`
    return [
      { text: title, width: half - textWidth(shown), fg: theme.soft },
      { text: shown, fg: theme.text },
    ]
  }
  return (
    <>
      <Field value={query} onChange={onQuery} placeholder="Find a shortcut" width={width} focused />
      <Rule width={width} />
      <VirtualList
        count={rows}
        cursor={top}
        width={width}
        height={height - 2}
        render={(index, inner) => (
          <Line width={inner} segs={[...cell(columns[0][index]), { text: "   " }, ...cell(columns[1][index])]} />
        )}
      />
    </>
  )
}
