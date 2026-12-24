// Repeating issues. When one is finished, the next one appears with a later due date.

import { addDays, addMonths } from "./util.ts"

/**
 * A number and a unit: "2w" is every 2 weeks. "1m@31" also remembers the day of the month that is meant, because the
 * date is earlier in shorter months.
 */
const INTERVAL = /^([1-9]\d?)([dwmy])(?:@(\d\d))?$/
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

/** The interval without the day of the month, as menus offer it. */
export const intervalOf = (repeat: string): string => repeat.replace(/@.*/, "")

/**
 * How a series goes on: the first date that is still ahead, and the interval for the issue after it. A series starts at
 * the due date, or today without one.
 */
export function continueRepeat(due: string | null, repeat: string, today: string): { dueDate: string; repeat: string } {
  const [, count, unit, meant = "0"] = INTERVAL.exec(repeat)!
  const start = due ?? today
  const own = Number(start.slice(8))
  // Away from the end of a month somebody chose the date, and its own day counts.
  const day = addDays(start, 1).endsWith("-01") ? Math.max(own, Number(meant)) : own
  const monthly = unit === "m" || unit === "y"
  const dateAfter = (n: number) =>
    monthly ? addMonths(start, unit === "m" ? n : n * 12, day) : addDays(start, unit === "d" ? n : n * 7)
  let n = Number(count)
  while (dateAfter(n) <= today) n += Number(count)
  return { dueDate: dateAfter(n), repeat: `${count}${unit}${monthly && day > 28 ? `@${day}` : ""}` }
}
