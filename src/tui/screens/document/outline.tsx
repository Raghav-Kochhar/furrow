import { useState } from "react"
import { useServices, useSize, useTheme } from "../../context.tsx"
import { Line } from "../../kit/line.tsx"
import { Picker } from "../../kit/picker.tsx"
import { VirtualList } from "../../kit/virtual-list.tsx"
import type { Section } from "./text.ts"

interface OutlineProps {
  headings: Section[]
  /** Finds the section that the user is reading. */
  read: () => string
  onJump: (sectionId: string) => void
}

/** Headings start at the left edge even when the text begins with a deeper level. */
function indentOf(headings: Section[]): (section: Section) => string {
  const top = Math.min(...headings.map((section) => section.level))
  return (section) => "  ".repeat(section.level - top)
}

/** The headings of a document, next to its text. */
export function Outline({ headings, read, onJump }: OutlineProps) {
  // Kept here and not in the page, because drawing the page again would scroll it back to its cursor.
  const [reading, setReading] = useState("")
  const follow = () => {
    const now = read()
    if (now !== reading) setReading(now)
  }
  const theme = useTheme()
  const { ui } = useServices()
  const { width, height } = useSize()
  const indent = indentOf(headings)
  const menu = () => ui.open(<OutlineMenu headings={headings} reading={reading} onJump={onJump} />)
  return (
    <box flexDirection="column" width={width} height={height} renderAfter={follow}>
      <Line width={width} segs={[]} />
      <Line
        width={width}
        onClick={menu}
        segs={[
          { text: "  Outline", fg: theme.faint, grow: true },
          { text: "o", fg: theme.accent, bold: true },
          { text: " jump ", fg: theme.faint },
        ]}
      />
      <VirtualList
        count={headings.length}
        cursor={headings.findIndex((section) => section.id === reading)}
        width={width}
        height={height - 2}
        render={(index, inner) => {
          const section = headings[index]!
          const on = section.id === reading
          return (
            <Line
              width={inner}
              onClick={() => onJump(section.id)}
              segs={[
                { text: on ? "▌ " : "│ ", fg: on ? theme.accent : theme.line },
                { text: indent(section) },
                { text: section.title, grow: true, fg: on ? theme.text : theme.soft, bold: on },
                { text: " " },
              ]}
            />
          )
        }}
      />
    </box>
  )
}

interface OutlineMenuProps {
  headings: Section[]
  /** The section that the user is reading. */
  reading: string
  onJump: (sectionId: string) => void
}

export function OutlineMenu({ headings, reading, onJump }: OutlineMenuProps) {
  const indent = indentOf(headings)
  return (
    <Picker
      title="Jump to"
      placeholder="Type a heading"
      items={headings.map((section) => ({
        id: section.id,
        name: section.title,
        icon: indent(section) ? [{ text: indent(section) }] : [],
      }))}
      checked={[reading]}
      onPick={onJump}
    />
  )
}
