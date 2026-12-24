// The geometry of the charts: scales, blocks and Braille dots on a grid of cells. Nothing here knows the screen.

import type { Painter } from "../kit/canvas.tsx"
import { textWidth, type Seg } from "../kit/line.tsx"

// Numbers

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })

/** A value in at most a few characters: "0.5", "44", "1.2K", "3M". */
export function formatValue(value: number): string {
  return compact.format(value)
}

export interface Scale {
  top: number
  /** Round values from 0 to `top`. */
  ticks: number[]
}

const STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100]

/** The tightest axis from 0 that holds `max` with round steps, and with about three rows of cells per step. */
export function niceScale(max: number, rows: number): Scale {
  const largest = Math.max(1, max)
  let best = { top: Infinity, step: 0 }
  for (let count = Math.max(1, Math.min(4, Math.round(rows / 3))); count >= 1; count--) {
    const unit = 10 ** Math.max(0, Math.floor(Math.log10(largest / count)) - 1)
    const step = STEPS.find((entry) => entry * unit * count >= largest)! * unit
    if (step * count < best.top) best = { top: step * count, step }
  }
  return { top: best.top, ticks: Array.from({ length: best.top / best.step + 1 }, (_, i) => i * best.step) }
}

// Bars and columns

const ACROSS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"]
const UP = ["", "▁", "▂", "▃", "▄", "▅", "▆", "▇"]

/** Something above zero always shows, even when it is less than an eighth of a cell. */
function eighths(value: number, max: number, cells: number): number {
  if (value <= 0 || max <= 0) return 0
  return Math.max(1, Math.min(cells * 8, Math.round((value / max) * cells * 8)))
}

/** A horizontal bar of colored parts, exact to an eighth of a cell. `max` fills the width. */
export function barSegs(parts: readonly { value: number; color: string }[], max: number, width: number): Seg[] {
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  const length = eighths(total, max, width)
  let sum = 0
  const ends = parts
    .filter((part) => part.value > 0)
    .map((part) => ({ color: part.color, end: Math.round(((sum += part.value) / total) * length) }))
  const segs: Seg[] = []
  for (let from = 0; from < length; from += 8) {
    // A cell holds two colors: the first part as the block, and what follows it as the background.
    const [first, second] = ends.filter(
      ({ end }, i) => end > from && (ends[i - 1]?.end ?? 0) < Math.min(from + 8, length),
    )
    const filled = Math.min(8, first!.end - from)
    const text = filled === 8 ? "█" : ACROSS[filled]!
    const last = segs.at(-1)
    if (last && filled === 8 && last.fg === first!.color && !last.bg) last.text += text
    else segs.push({ text, fg: first!.color, ...(second ? { bg: second.color } : {}) })
  }
  return segs
}

/** Values as a row of small columns, newest last: "▁▃▅█". */
export function sparkline(values: readonly number[]): string {
  const max = Math.max(...values)
  return values.map((value) => (value <= 0 || max <= 0 ? "▁" : UP[eighths(value, max, 1)] || "█")).join("")
}

// Lines

const BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

interface Ink {
  color: string
  /** Where two lines share a cell, the higher rank wins the whole cell. */
  rank: number
  /** Draws only every so many dots along the line. */
  every?: number
}

/** A grid of Braille dots, 2 across and 4 down in every cell. */
export class Dots {
  private readonly cells = new Map<number, { bits: number; ink: Ink }>()

  constructor(
    readonly columns: number,
    readonly rows: number,
  ) {}

  dot(x: number, y: number, ink: Ink): void {
    if (x < 0 || y < 0 || x >= this.columns * 2 || y >= this.rows * 4) return
    const index = (y >> 2) * this.columns + (x >> 1)
    const bit = BITS[y & 3]![x & 1]!
    const cell = this.cells.get(index)
    if (!cell || cell.ink.rank < ink.rank) this.cells.set(index, { bits: bit, ink })
    else if (cell.ink === ink) cell.bits |= bit
  }

  /** Connects points given in dots, from left to right. */
  line(points: readonly [x: number, y: number][], ink: Ink): void {
    const { every = 1 } = ink
    if (points.length === 1) this.dot(points[0]![0], points[0]![1], ink)
    for (let i = 1; i < points.length; i++) {
      const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!]
      const steps = Math.max(x1 - x0, every > 1 ? 0 : Math.abs(y1 - y0), 1)
      for (let step = 0; step <= steps; step++) {
        const x = Math.round(x0 + ((x1 - x0) * step) / steps)
        if (x % every === 0) this.dot(x, Math.round(y0 + ((y1 - y0) * step) / steps), ink)
      }
    }
  }

  *entries(): Generator<{ column: number; row: number; char: string; color: string; rank: number }> {
    for (const [index, { bits, ink }] of this.cells)
      yield {
        column: index % this.columns,
        row: Math.floor(index / this.columns),
        char: String.fromCharCode(0x2800 + bits),
        color: ink.color,
        rank: ink.rank,
      }
  }
}

// Plots

interface Cell {
  char: string
  fg: string
  bg?: string
  rank: number
}

/** The drawing area of a chart. Columns and areas come first, then lines, then rules, then the grid behind it all. */
export class Plot {
  private readonly cells = new Map<number, Cell>()

  constructor(
    readonly width: number,
    readonly height: number,
    readonly top: number,
  ) {}

  private put(column: number, row: number, cell: Cell): void {
    if (column >= 0 && row >= 0 && column < this.width && row < this.height)
      this.cells.set(row * this.width + column, cell)
  }

  /**
   * A column of blocks from the bottom. One that is drawn later covers what is behind it. A line only breaks its
   * upper edge when it has a higher rank.
   */
  column(x: number, width: number, value: number, color: string, rank = 0): void {
    const height = eighths(value, this.top, this.height)
    for (let column = x; column < x + width; column++) {
      for (let filled = 0; filled < height; filled += 8) {
        const row = this.height - 1 - filled / 8
        const behind = this.cells.get(row * this.width + column)
        if (height - filled >= 8) this.put(column, row, { char: "█", fg: color, rank })
        else
          this.put(column, row, {
            char: UP[height - filled]!,
            fg: color,
            rank,
            ...(behind?.char === "█" ? { bg: behind.fg } : {}),
          })
      }
    }
  }

  /** One cell of a quiet area with a thin line as its upper edge. The line is at the bottom or the top of a cell. */
  wash(x: number, value: number, line: string, color: string, rank: number): void {
    const height = eighths(value, this.top, this.height)
    const full = Math.floor((height + 2) / 8)
    for (let i = 0; i < full; i++) this.put(x, this.height - 1 - i, { char: "█", fg: color, rank })
    if (height > full * 8) {
      const row = this.height - 1 - full
      const behind = this.cells.get(row * this.width + x)
      // An area behind that fills most of the cell keeps it, or the line would cut a notch into it.
      this.put(x, row, { char: "▂", fg: line, rank, ...(behind && behind.char >= "▄" ? { bg: behind.fg } : {}) })
    } else if (full > 0) {
      // Below a line at the top of its cell comes the area, so the line is the background above a shorter block.
      this.put(x, this.height - full, { char: "▆", fg: color, bg: line, rank })
    }
  }

  /** The row of Braille dots for a value, on the same scale as the columns. */
  dotRow(value: number): number {
    const dots = this.height * 4
    return dots - Math.max(1, Math.min(dots, Math.round((value / this.top) * dots)))
  }

  overlay(dots: Dots): void {
    for (const { column, row, char, color, rank } of dots.entries()) this.over(column, row, char, color, rank)
  }

  /** Puts a character on an empty cell, or in front of a full block. */
  private over(column: number, row: number, char: string, color: string, rank: number): void {
    const under = this.cells.get(row * this.width + column)
    if (under?.char === "█") this.put(column, row, { char, fg: color, bg: under.fg, rank })
    else if (!under || rank > under.rank)
      this.put(column, row, { char, fg: color, rank, ...(under?.bg ? { bg: under.bg } : {}) })
  }

  /** A vertical line at one column. */
  rule(column: number, char: string, color: string, rank: number): void {
    for (let row = 0; row < this.height; row++) this.over(column, row, char, color, rank)
  }

  /** The row that a value on the axis belongs to. */
  tickRow(value: number): number {
    return Math.min(this.height - 1, Math.round(this.height * (1 - value / this.top)))
  }

  /** Faint lines at the ticks, behind everything else. */
  grid(ticks: readonly number[], color: string): void {
    for (const tick of ticks.slice(1))
      for (let column = 0; column < this.width; column++) {
        const row = this.tickRow(tick)
        if (!this.cells.has(row * this.width + column)) this.put(column, row, { char: "▔", fg: color, rank: 0 })
      }
  }

  paint(painter: Painter, left: number, top: number): void {
    for (const [index, { char, fg, bg }] of this.cells)
      painter.text(left + (index % this.width), top + Math.floor(index / this.width), char, fg, bg ? { bg } : {})
  }

  /** The characters of the plot, row by row. */
  lines(): string[] {
    return Array.from({ length: this.height }, (_, row) =>
      Array.from({ length: this.width }, (_, column) => this.cells.get(row * this.width + column)?.char ?? " ").join(
        "",
      ),
    )
  }
}

// Labels

export interface AxisLabel {
  /** The cell that the label belongs to. */
  x: number
  text: string
}

/**
 * The labels under a chart that fit without touching: the pinned one, and every second, fourth or so of the others,
 * so that their distance stays even.
 */
export function fitLabels(labels: readonly AxisLabel[], width: number, pinned?: AxisLabel): AxisLabel[] {
  const place = ({ x, text }: AxisLabel) => ({ x: Math.max(0, Math.min(x, width - textWidth(text))), text })
  const pin = pinned && textWidth(pinned.text) <= width ? place(pinned) : undefined
  const clear = (a: AxisLabel, b: AxisLabel) => b.x >= a.x + textWidth(a.text) + 2
  for (let every = 1; every < labels.length * 2; every++) {
    const chosen = labels.filter((_, i) => i % every === 0).map(place)
    if (!chosen.every((label, i) => i === 0 || clear(chosen[i - 1]!, label))) continue
    const free = chosen.filter(
      (label) => textWidth(label.text) <= width && (!pin || clear(label, pin) || clear(pin, label)),
    )
    return pin ? [...free, pin] : free
  }
  return pin ? [pin] : []
}

/** Moves labels that want the same row apart. Expects ascending rows and at most `height` of them. */
export function spreadRows(rows: readonly number[], height: number): number[] {
  const out: number[] = []
  for (const row of rows) out.push(Math.max(row, (out.at(-1) ?? -1) + 1))
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i]!, height - out.length + i)
  return out
}
