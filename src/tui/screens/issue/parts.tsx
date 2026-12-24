// What the parts of the issue page share.

import { useSize, useTheme } from "../../context.tsx"
import type { Command } from "../../keys.tsx"
import { Line, type Segs } from "../../kit/line.tsx"
import { Aside } from "../../kit/page.tsx"

export interface IssuePage {
  /** The editor that is open. Only one is at a time, because it takes the keyboard. */
  editing: string | null
  /** Opens an editor and moves the cursor to the part of the page that holds it. */
  edit: (editor: string, stop: string) => void
  closeEditor: () => void
  goTo: (stop: string) => void
}

/** A blank row and a title that starts a section. */
export function Heading({ title, segs = [] }: { title: string; segs?: Segs }) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Aside>
      <Line width={width} segs={[]} />
      <Line
        width={width}
        segs={[
          { text: title, bold: true },
          { text: "  " },
          ...segs,
          { text: "─", grow: true, fill: true, fg: theme.line },
        ]}
      />
    </Aside>
  )
}

/** Says that a text was not saved. `keys` opens its editor, and the part that shows it has `discardCommand`. */
export function UnsavedLine({ width, keys = "enter" }: { width: number; keys?: string }) {
  const theme = useTheme()
  return (
    <Line
      width={width}
      segs={[
        { text: "Not saved yet", fg: theme.warn },
        { text: `   ${keys}`, fg: theme.accent, bold: true },
        { text: " continue", fg: theme.faint },
        { text: "   u", fg: theme.accent, bold: true },
        { text: " discard", fg: theme.faint },
      ]}
    />
  )
}

export function discardCommand(run: () => void): Command {
  return { id: "issue.discard", title: "Discard the unsaved text", keys: ["u"], group: "Issue page", run }
}

/** Where the cursor goes when the part under it disappears. */
export function neighbor(stops: string[], gone: string, otherwise: string): string {
  const at = stops.indexOf(gone)
  return stops[at + 1] ?? stops[at - 1] ?? otherwise
}
