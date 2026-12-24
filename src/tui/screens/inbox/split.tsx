// What the inbox and the triage share: a list with a cursor, the full context next to it, and the calm end of both.

import { useEffect, type ReactNode } from "react"
import { clamp } from "../../../core/util.ts"
import { SizeProvider, useMemory, useServices, useSize, useTheme } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { keySeg } from "../../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../../kit/line.tsx"
import { mix } from "../../theme/color.ts"

/** Screens narrower than this only have room for the list. */
const SPLIT_MIN_WIDTH = 100
const LIST_MIN_WIDTH = 44

export function useSplit(): boolean {
  return useSize().width >= SPLIT_MIN_WIDTH
}

/** The list on the left and what it is about on the right. */
export function Split({ list, side }: { list: ReactNode; side: ReactNode }) {
  const theme = useTheme()
  const { width, height } = useSize()
  if (!useSplit()) return list
  const listWidth = Math.max(LIST_MIN_WIDTH, Math.floor(width * 0.45))
  return (
    <box flexDirection="row" width={width} height={height}>
      <SizeProvider value={{ width: listWidth, height }}>
        <box width={listWidth} height={height}>
          {list}
        </box>
      </SizeProvider>
      <box width={width - listWidth} height={height} border={["left"]} borderColor={theme.line}>
        <SizeProvider value={{ width: width - listWidth - 1, height }}>{side}</SizeProvider>
      </box>
    </box>
  )
}

/**
 * A cursor that stays on its row. When the row leaves the list, the cursor goes to the next one that is still there,
 * also when that happened while the user was on another screen. Registers the movement keys.
 */
export function useRowCursor(name: string, ids: string[]): { index: number; point: (id: string) => void } {
  const { ui } = useServices()
  const { height } = useSize()
  const [current, setCurrent] = useMemory(`${name}.cursor`, "")
  const [order] = useMemory<string[]>(`${name}.order`, [])
  let index = ids.indexOf(current)
  if (index < 0) {
    const at = order.indexOf(current)
    const near = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at)).toReversed()]
    index = ids.length === 0 ? -1 : Math.max(0, ids.indexOf(near.find((id) => ids.includes(id)) ?? ""))
  }
  useEffect(() => {
    if (index < 0) return
    ui.memory.set(`${name}.cursor`, ids[index])
    ui.memory.set(`${name}.order`, ids)
  })
  const move = (to: number) => {
    const id = ids[clamp(to, 0, ids.length - 1)]
    if (id) setCurrent(id)
  }
  const page = Math.max(1, Math.floor(height / 4))
  useCommands(
    [
      {
        id: "row.down",
        title: "Down",
        keys: ["j", "down"],
        hint: "move",
        hidden: true,
        when: ids.length > 1,
        run: () => move(index + 1),
      },
      { id: "row.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => move(index - 1) },
      {
        id: "row.page-down",
        title: "Half a page down",
        keys: ["ctrl+d", "pagedown"],
        hidden: true,
        run: () => move(index + page),
      },
      {
        id: "row.page-up",
        title: "Half a page up",
        keys: ["ctrl+u", "pageup"],
        hidden: true,
        run: () => move(index - page),
      },
      { id: "row.top", title: "First", keys: ["home", "g g"], hidden: true, run: () => move(0) },
      { id: "row.bottom", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => move(ids.length - 1) },
    ],
    { priority: 1 },
  )
  return { index, point: setCurrent }
}

/** The first line of a Markdown text without its markup. */
export function firstWords(markdown: string): string {
  const line = markdown.split("\n").find((entry) => /[\p{L}\p{N}]/u.test(entry)) ?? ""
  return line.replace(/^[\s>#*-]+/, "").replace(/\*\*|`/g, "")
}

/** Still water at the end of the day: nothing is left to do here. */
export function Calm({ title, text, keys }: { title: string; text: string; keys: [key: string, label: string][] }) {
  const theme = useTheme()
  const { width, height } = useSize()
  const inner = Math.min(width - 4, 48)
  const centered = (content: Segs): Segs => {
    const cells = content.reduce((sum, seg) => sum + (seg ? Bun.stringWidth(seg.text) : 0), 0)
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
