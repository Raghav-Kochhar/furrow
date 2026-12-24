import type { ReactNode } from "react"
import { SizeProvider, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { mix } from "../theme/color.ts"
import type { Theme } from "../theme/themes.ts"
import { keySeg } from "./glyphs.ts"
import { Line, cutSegs, segsWidth, textWidth, wrapText, type Seg, type Segs } from "./line.tsx"

export interface Tab {
  id: string
  name: string
  count?: number
}

interface ScreenProps {
  /** The title row, left side. */
  title: Segs
  tabs?: Tab[]
  tab?: string
  onTab?: (id: string) => void
  /** The title row, right side. */
  meta?: Segs
  /** One row under the title, for filters. */
  toolbar?: ReactNode
  children: ReactNode
}

/** Keeps the facts on the right away from the tabs. */
const GAP = { text: "  " }
/** Cells that the title keeps on a narrow screen. */
const MIN_TITLE = 16

/** The frame of every screen: a title row with tabs, an optional toolbar, and the content below. */
export function Screen({ title, tabs = [], tab, onTab, meta = [], toolbar, children }: ScreenProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  const step = (by: number) => {
    const index = tabs.findIndex((entry) => entry.id === tab)
    onTab?.(tabs[(index + by + tabs.length) % tabs.length]!.id)
  }
  useCommands([
    {
      id: "tab.next",
      title: "Next tab",
      keys: ["tab"],
      group: "Move",
      when: tabs.length > 1,
      hidden: true,
      run: () => step(1),
    },
    {
      id: "tab.previous",
      title: "Previous tab",
      keys: ["shift+tab"],
      group: "Move",
      when: tabs.length > 1,
      hidden: true,
      run: () => step(-1),
    },
  ])
  const tabSegs = tabs.flatMap((entry): Seg[] => {
    const on = entry.id === tab
    const count = entry.count === undefined ? "" : ` ${entry.count}`
    const surface = on ? { bg: theme.bg } : {}
    const click = { onClick: () => onTab?.(entry.id) }
    return [
      { text: ` ${entry.name}`, fg: on ? theme.text : theme.soft, bold: on, ...surface, ...click },
      { text: `${count} `, fg: on ? theme.accent : theme.faint, ...surface, ...click },
    ]
  })
  const rows = toolbar ? 2 : 1
  // A long title gives way to the tabs and to the facts on the right that always show.
  const beside = segsWidth(tabSegs) + segsWidth(meta.filter((seg) => seg && !seg.drop))
  const head = cutSegs(title, Math.max(MIN_TITLE, width - beside - 6))
  return (
    <box width={width} height={height} flexDirection="column">
      <Line
        width={width}
        bg={theme.side}
        segs={[
          { text: " " },
          ...head,
          { text: "  " },
          ...tabSegs,
          GAP,
          { text: "", grow: true },
          ...meta,
          { text: " " },
        ]}
      />
      {toolbar}
      <SizeProvider value={{ width, height: height - rows }}>
        <box width={width} height={height - rows} flexDirection="column" overflow="hidden">
          {children}
        </box>
      </SizeProvider>
    </box>
  )
}

/** The heading of a section or a group of rows: its name, a note such as a count, and a rule to the edge. */
export function headingSegs(theme: Theme, name: string, note: string | number | Segs = ""): Segs {
  return [
    { text: name, bold: true },
    ...(typeof note === "object"
      ? [{ text: "  " }, ...note]
      : [note !== "" && { text: `  ${note}`, fg: theme.faint, drop: 1 }]),
    { text: " " },
    { text: "─", grow: true, fill: true, fg: theme.line },
    { text: " " },
  ]
}

/** A friendly message where a list would be. */
export function Empty({
  title,
  text,
  keys = [],
}: {
  title: string
  text: string
  keys?: [key: string, label: string][]
}) {
  const theme = useTheme()
  const { width, height } = useSize()
  const inner = Math.min(width - 4, 60)
  const lines: Segs[] = [
    [{ text: "▱▱▱▱▱▱▱", fg: theme.edge }],
    [],
    [{ text: title, bold: true }],
    ...wrapText(text, inner, 3).map((line): Segs => [{ text: line, fg: theme.soft }]),
    ...(keys.length
      ? [
          [],
          keys.flatMap(([key, label]): Seg[] => [
            { text: ` ${key} `, bg: theme.line },
            { text: ` ${label}   `, fg: theme.faint },
          ]),
        ]
      : []),
  ]
  return (
    <box width={width} height={height} alignItems="center" justifyContent="center" flexDirection="column">
      {lines.map((segs, i) => (
        <Line key={i} width={inner} segs={segs} />
      ))}
    </box>
  )
}

/** Still water at the end of the day: nothing is left to do here. */
export function Calm({ title, text, keys }: { title: string; text: string; keys: [key: string, label: string][] }) {
  const theme = useTheme()
  const { width, height } = useSize()
  const inner = Math.min(width - 4, 56)
  const centered = (content: Segs): Segs => {
    const cells = content.reduce((sum, seg) => sum + (seg ? textWidth(seg.text) : 0), 0)
    return [{ text: " ".repeat(Math.max(0, Math.floor((inner - cells) / 2))) }, ...content]
  }
  const water = (waves: number, fade: number): Segs =>
    centered([{ text: Array(waves).fill("≋").join(" "), fg: mix(theme.accent, theme.bg, fade) }])
  const lines: Segs[] = [
    centered([{ text: "▂▅▇▅▂", fg: theme.accent }]),
    water(15, 0.2),
    water(10, 0.45),
    water(5, 0.7),
    [],
    centered([{ text: title, bold: true }]),
    ...wrapText(text, inner, 3).map((line) => centered([{ text: line, fg: theme.soft }])),
    [],
    centered(
      keys.flatMap(([key, label], i) => [
        { text: i > 0 ? "   " : "" },
        keySeg(theme, key),
        { text: ` ${label}`, fg: theme.faint },
      ]),
    ),
  ]
  return (
    <box width={width} height={height} alignItems="center" justifyContent="center" flexDirection="column">
      {lines.map((segs, i) => (
        <Line key={i} width={inner} segs={segs} />
      ))}
    </box>
  )
}
