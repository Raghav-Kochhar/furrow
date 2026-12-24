// Where days fall on the timeline. Positions are fractions of cells, counted from the left edge of the chart.

import { DAY, clamp } from "../../../core/util.ts"

export type Zoom = "weeks" | "months" | "quarters"

/** `cells` is the width of one day. `step` is how many days the arrow keys move, always a whole number of cells. */
export const ZOOMS: Record<Zoom, { name: string; cells: number; step: number }> = {
  weeks: { name: "Weeks", cells: 3, step: 7 },
  months: { name: "Months", cells: 5 / 7, step: 28 },
  quarters: { name: "Quarters", cells: 2 / 7, step: 28 },
}

export interface Scale {
  /** The day at the left edge, as a day number. */
  left: number
  /** Cells per day. */
  cells: number
}

/** Days since 1970, so that dates can be compared and placed with plain arithmetic. */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number)
  return Date.UTC(y!, m! - 1, d!) / DAY
}

/** Rounded to eighths of a cell, the finest step that block characters can draw. */
function eighths(scale: Scale, day: number): number {
  return Math.round((day - scale.left) * scale.cells * 8)
}

/** The cell in which a day begins. */
export function cellOf(scale: Scale, day: number): number {
  return Math.floor(eighths(scale, day) / 8)
}

/** The last cell that a bar with this end touches. */
export function lastCellOf(scale: Scale, end: number): number {
  return Math.ceil(eighths(scale, end) / 8) - 1
}

/** Finished work, the rest of the bar, or the surface behind it. */
export type Tone = "done" | "rest" | "ground"

export interface BarCell {
  x: number
  char: string
  ink: Tone
  paper: Tone
}

const BLOCKS = [" ", "▏", "▎", "▍", "▌", "▋", "▊", "▉", "█"]

/**
 * The visible cells of a bar from the morning of `start` to the morning of `end`. `done` is the finished fraction. A bar
 * is at least one cell long. Its first, last and dividing cells are cut to an eighth.
 */
export function barCells(scale: Scale, start: number, end: number, done: number, width: number): BarCell[] {
  const from = eighths(scale, start)
  const to = Math.max(from + 8, eighths(scale, end))
  const split = from + Math.round((to - from) * done)
  const cells: BarCell[] = []
  for (let x = Math.max(0, Math.floor(from / 8)); x < Math.min(width, Math.ceil(to / 8)); x++) {
    const [first, middle, last] = [from, split, to].map((at) => clamp(at - x * 8, 0, 8)) as [number, number, number]
    // A cell has two colors. Where three meet, the edge of the bar matters more than the dividing line.
    const tone: Tone = middle - first >= last - middle ? "done" : "rest"
    if (first > 0) cells.push({ x, char: BLOCKS[first]!, ink: "ground", paper: tone })
    else if (last < 8) cells.push({ x, char: BLOCKS[last]!, ink: tone, paper: "ground" })
    else if (middle > 0 && middle < 8) cells.push({ x, char: BLOCKS[middle]!, ink: "done", paper: "rest" })
    else cells.push({ x, char: "█", ink: tone, paper: tone })
  }
  return cells
}

export interface Tick {
  x: number
  text: string
}

export interface Header {
  /** Months, or quarters or years when a month is too narrow for its name and year. */
  top: Tick[]
  /** Days, Mondays, months or quarters. */
  bottom: Tick[]
  /** The cells where a period of the top row begins. */
  lines: number[]
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** The labels above the chart. Closer zooms get finer ones. */
export function headerOf(scale: Scale, width: number): Header {
  const right = scale.left + width / scale.cells
  const first = new Date(Math.floor(scale.left) * DAY)
  const wide = scale.cells < 0.5
  // Several years on one screen leave less than four cells for a month.
  const years = scale.cells < 1 / 8
  /** The first days of months, starting with the one that is under the left edge. */
  const periods = (months: number) => {
    const out: Date[] = []
    const startMonth = Math.floor(first.getUTCMonth() / months) * months
    for (let i = 0; ; i += months) {
      const date = new Date(Date.UTC(first.getUTCFullYear(), startMonth + i, 1))
      if (date.getTime() / DAY >= right) return out
      out.push(date)
    }
  }
  const tick = (date: Date, text: string): Tick => ({ x: cellOf(scale, date.getTime() / DAY), text })
  const month = (date: Date) => MONTHS[date.getUTCMonth()]!
  const quarter = (date: Date) => `Q${date.getUTCMonth() / 3 + 1}`
  const major = periods(years ? 12 : wide ? 3 : 1).map((date) =>
    tick(date, `${years ? "" : `${wide ? quarter(date) : month(date)} `}${date.getUTCFullYear()}`),
  )
  const minor: Tick[] = []
  if (wide) minor.push(...periods(years ? 3 : 1).map((date) => tick(date, years ? quarter(date) : month(date))))
  else {
    const days = scale.cells >= 2 ? 1 : 7
    // Day 4 was a Monday.
    const start = days === 1 ? Math.floor(scale.left) : Math.floor((scale.left - 4) / 7) * 7 + 4
    for (let day = start; day < right; day += days) {
      const date = new Date(day * DAY)
      minor.push(tick(date, String(date.getUTCDate())))
    }
  }
  return {
    top: stick(major).filter((entry) => entry.x + entry.text.length <= width),
    bottom: minor.filter((entry) => entry.x >= 0 && entry.x + entry.text.length <= width),
    lines: major.flatMap((entry) => (entry.x > 0 ? [entry.x] : [])),
  }
}

/** Keeps the name of a period that began off screen at the left edge, unless the next name needs the room. */
function stick(ticks: Tick[]): Tick[] {
  return ticks.flatMap((entry, i) => {
    const x = Math.max(0, entry.x)
    const next = ticks[i + 1]
    return next && x + entry.text.length >= next.x ? [] : [{ ...entry, x }]
  })
}

/** True on Saturdays and Sundays. */
export function isWeekend(day: number): boolean {
  return (((day - 4) % 7) + 7) % 7 >= 5
}
