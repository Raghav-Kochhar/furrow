// Repeating issues. When one is finished, the next one appears with a later due date.

import { addDays, addMonths } from "./util.ts"

/** A number and a unit: "2w" is every 2 weeks. */
const INTERVAL = /^([1-9]\d?)([dwmy])$/
const UNITS: Record<string, string> = { d: "day", w: "week", m: "month", y: "year" }

/** What menus offer. People can type any other interval. */
export const COMMON_REPEATS = ["1d", "1w", "2w", "1m", "3m", "1y"]

export function repeatName(repeat: string): string {
  const [, count, unit] = INTERVAL.exec(repeat)!
  return count === "1" ? `Every ${UNITS[unit!]}` : `Every ${count} ${UNITS[unit!]}s`
}

/** Reads "weekly", "every 2 weeks", "3 months" or "10d". Returns null when the text is not an interval. */
export function parseRepeat(input: string): string | null {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/^every +/, "")
  const word = { daily: "1d", weekly: "1w", monthly: "1m", yearly: "1y" }[text]
  if (word) return word
  const [, count = "1", unit] = /^(?:([1-9]\d?) *)?(d|days?|w|weeks?|m|months?|y|years?)$/.exec(text) ?? []
  return unit ? `${count}${unit[0]}` : null
}

/** The first date of the series that is still ahead. It starts at the due date, or today without one. */
export function nextDue(due: string | null, repeat: string, today: string): string {
  const [, count, unit] = INTERVAL.exec(repeat)!
  const start = due ?? today
  for (let n = Number(count); ; n += Number(count)) {
    const date =
      unit === "d"
        ? addDays(start, n)
        : unit === "w"
          ? addDays(start, n * 7)
          : addMonths(start, unit === "m" ? n : n * 12)
    if (date > today) return date
  }
}
