import type { ReactNode } from "react"
import { SizeProvider, useSize, useTheme } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Line, type Seg, type Segs } from "./line.tsx"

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
  return (
    <box width={width} height={height} flexDirection="column">
      <Line
        width={width}
        bg={theme.side}
        segs={[{ text: " " }, ...title, { text: "  " }, ...tabSegs, { text: "", grow: true }, ...meta, { text: " " }]}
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
    [{ text, fg: theme.soft }],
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
