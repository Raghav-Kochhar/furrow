// One row of styled text. Almost everything in the app is made of these: list rows, headers, bars, chips.

import { RGBA, StyledText, TextAttributes, type MouseEvent, type TextChunk } from "@opentui/core"
import { memo, useRef } from "react"
import { useTheme } from "../context.tsx"

export interface Seg {
  text: string
  /** Defaults to the theme's text color. */
  fg?: string
  bg?: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  /** Takes the leftover width. Text that does not fit is cut with "…". One per line. */
  grow?: boolean
  /** How many cells a growing segment wants before others are dropped. Its own length is enough when shorter. */
  min?: number
  /** Repeats the text to fill the width, for rules such as "─". Use with grow. */
  fill?: boolean
  /** A fixed width in cells. Shorter text is padded and longer text is cut. */
  width?: number
  align?: "left" | "right"
  /** On a narrow line, segments with the highest number disappear first. */
  drop?: number
  /** Makes the text a terminal hyperlink. */
  href?: string
  onClick?: () => void
}

export type Segs = (Seg | false | null | undefined)[]

export const textWidth = (text: string): number => Bun.stringWidth(text)

const graphemes = new Intl.Segmenter()

/** As much of the beginning of a text as fits into a number of cells. */
function beginning(text: string, width: number): string {
  let out = ""
  let used = 0
  for (const { segment } of graphemes.segment(text)) {
    used += textWidth(segment)
    if (used > width) break
    out += segment
  }
  return out
}

/** Shortens text to a number of cells and marks the cut with "…". */
export function cutText(text: string, width: number): string {
  if (width <= 0) return ""
  if (textWidth(text) <= width) return text
  return `${beginning(text, width - 1).trimEnd()}…`
}

/** Cuts or pads text to exactly `width` cells. */
export function fitText(text: string, width: number, align: "left" | "right" = "left"): string {
  const cut = cutText(text, width)
  const pad = " ".repeat(Math.max(0, width - textWidth(cut)))
  return align === "left" ? cut + pad : pad + cut
}

export interface Placed {
  seg: Seg
  text: string
  x: number
  width: number
}

const MIN_GROW = 16

/**
 * Breaks text into at most `lines` lines. It breaks at spaces, and inside of a word that is longer than a line, which
 * is how text in scripts without spaces wraps. The last line is cut when the text is longer.
 */
export function wrapText(text: string, width: number, lines: number): string[] {
  const out: string[] = []
  let rest = text.trim().replace(/\s+/g, " ")
  while (out.length < lines - 1 && textWidth(rest) > width) {
    const line = beginning(rest, width)
    const space = rest[line.length] === " " ? line.length : line.lastIndexOf(" ")
    const [word = ""] = rest.slice(space + 1).split(" ", 1)
    const end = space > 0 && textWidth(word) <= width ? space : line.length
    out.push(rest.slice(0, end).trimEnd())
    rest = rest.slice(end).trimStart()
  }
  return [...out, cutText(rest, width)]
}

const natural = (seg: Seg) => seg.width ?? textWidth(seg.text)

/** The cells that segments take when nothing is dropped or cut. */
export const segsWidth = (segs: Segs): number => segs.reduce((sum, seg) => sum + (seg ? natural(seg) : 0), 0)

/** Drops and cuts segments to at most `width` cells, for the part of a line that gives way to the rest. */
export function cutSegs(segs: Segs, width: number): Segs {
  if (segsWidth(segs) <= width) return segs
  return placeSegs(segs, width).map(({ seg, text, width: cells }) => ({ ...seg, text, width: cells, drop: 0 }))
}

/** Fits segments into `width` cells: drops, cuts and pads them. The result always fills the width. */
export function placeSegs(segs: Segs, width: number): Placed[] {
  let list = segs.filter((seg): seg is Seg => Boolean(seg))
  const fixedWidth = () => segsWidth(list.filter((seg) => !seg.grow))
  const growing = list.find((seg) => seg.grow)
  const wanted = growing && !growing.fill ? Math.min(textWidth(growing.text), growing.min ?? MIN_GROW) : 0
  while (fixedWidth() + wanted > width) {
    const highest = Math.max(...list.map((seg) => seg.drop ?? 0))
    if (highest <= 0) break
    list = list.filter((seg) => (seg.drop ?? 0) !== highest)
  }
  let rest = Math.max(0, width - fixedWidth())
  const placed: Placed[] = []
  let x = 0
  for (const seg of list) {
    const cells = Math.min(seg.grow ? rest : natural(seg), width - x)
    if (cells <= 0) continue
    if (seg.grow) rest = 0
    placed.push({ seg, text: seg.fill ? seg.text.repeat(cells) : fitText(seg.text, cells, seg.align), x, width: cells })
    x += cells
  }
  if (x < width) placed.push({ seg: { text: "" }, text: " ".repeat(width - x), x, width: width - x })
  return placed
}

const colors = new Map<string, RGBA>()

/** Parses a "#rrggbb" color once and reuses it. */
export function rgba(hex: string): RGBA {
  let color = colors.get(hex)
  if (!color) colors.set(hex, (color = RGBA.fromHex(hex)))
  return color
}

function toChunks({ seg, text }: Placed, fg: string): TextChunk[] {
  const attributes =
    (seg.bold ? TextAttributes.BOLD : 0) |
    (seg.italic ? TextAttributes.ITALIC : 0) |
    (seg.underline ? TextAttributes.UNDERLINE : 0) |
    (seg.strike ? TextAttributes.STRIKETHROUGH : 0)
  const chunk = {
    __isChunk: true as const,
    fg: rgba(seg.fg ?? fg),
    ...(seg.bg ? { bg: rgba(seg.bg) } : {}),
    ...(seg.href ? { link: { url: seg.href } } : {}),
  }
  if (!seg.strike && !seg.underline) return [{ ...chunk, text, attributes }]
  // Lines through or under the text stop where the text stops, not at the end of the padding.
  const inked = text.trimEnd()
  return [
    { ...chunk, text: inked, attributes },
    { ...chunk, text: text.slice(inked.length), attributes: 0 },
  ]
}

interface LineProps {
  segs: Segs
  width: number
  bg?: string
  id?: string
  onClick?: () => void
  onDoubleClick?: () => void
  onHover?: (over: boolean) => void
}

/** Two presses within this time are a double click. */
const DOUBLE_CLICK_MS = 400

export const Line = memo(function Line({ segs, width, bg, id, onClick, onDoubleClick, onHover }: LineProps) {
  const theme = useTheme()
  const lastClick = useRef(0)
  const placed = placeSegs(segs, width)
  const clickable = onClick !== undefined || onDoubleClick !== undefined || placed.some(({ seg }) => seg.onClick)
  const press = (event: MouseEvent) => {
    if (event.button !== 0) return
    const x = event.x - event.currentTarget!.x
    const hit = placed.find((entry) => x >= entry.x && x < entry.x + entry.width)
    if (hit?.seg.onClick) {
      event.stopPropagation()
      return hit.seg.onClick()
    }
    const now = Date.now()
    if (onDoubleClick && now - lastClick.current < DOUBLE_CLICK_MS) onDoubleClick()
    else onClick?.()
    lastClick.current = now
  }
  return (
    <text
      id={id}
      height={1}
      width={width}
      flexShrink={0}
      wrapMode="none"
      selectable={false}
      bg={bg}
      content={new StyledText(placed.flatMap((entry) => toChunks(entry, theme.text)))}
      onMouseDown={clickable ? press : undefined}
      onMouseOver={onHover ? () => onHover(true) : undefined}
      onMouseOut={onHover ? () => onHover(false) : undefined}
    />
  )
})

/** A thin line across the whole width. */
export function Rule({ width }: { width: number }) {
  const theme = useTheme()
  return <Line width={width} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
}
