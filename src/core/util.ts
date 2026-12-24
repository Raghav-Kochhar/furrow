const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"

/** A short random id with a readable prefix, such as "iss_7k2m9x0q4tbd". */
export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  let out = `${prefix}_`
  for (const byte of bytes) out += ALPHABET[byte & 31]
  return out
}

export const DAY = 86_400_000
export const HOUR = 3_600_000
export const MINUTE = 60_000

const pad = (n: number) => String(n).padStart(2, "0")

/** The local calendar date of a timestamp as "YYYY-MM-DD". */
export function toDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Local midnight at the start of a "YYYY-MM-DD" date. */
export function dateMs(date: string): number {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(y!, m! - 1, d!).getTime()
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number)
  return toDate(new Date(y!, m! - 1, d! + days).getTime())
}

/** The same day of a later month, or its last day when that month is shorter. */
export function addMonths(date: string, months: number, day = Number(date.slice(8))): string {
  const [y, m] = date.split("-").map(Number)
  const lastDay = new Date(y!, m! + months, 0).getDate()
  return toDate(new Date(y!, m! - 1 + months, Math.min(day, lastDay)).getTime())
}

/** Whole days from `a` to `b`. Negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  return Math.round((dateMs(b) - dateMs(a)) / DAY)
}

/** The Monday on or before a date. */
export function weekStart(date: string): string {
  const day = new Date(dateMs(date)).getDay()
  return addDays(date, -((day + 6) % 7))
}

export function isDate(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && toDate(dateMs(text)) === text
}

const MONTHS = "January February March April May June July August September October November December".split(" ")
const WEEKDAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ")

/** Finds a name by its first three letters or more. */
const indexByName = (names: string[], text: string) =>
  text.length < 3 ? -1 : names.findIndex((name) => name.toLowerCase().startsWith(text))

/** "Dec 24". Dates more than half a year away also show the year. */
export function formatDate(date: string, today: string): string {
  const [y, m, d] = date.split("-").map(Number)
  const base = `${MONTHS[m! - 1]!.slice(0, 3)} ${d}`
  return Math.abs(daysBetween(today, date)) <= 183 ? base : `${base} ${y}`
}

/** A due date the way people say it: "Today", "Tomorrow", "Fri", "3d ago", or "Jan 12". */
export function formatDue(date: string, today: string): string {
  const days = daysBetween(today, date)
  if (days === 0) return "Today"
  if (days === 1) return "Tomorrow"
  if (days === -1) return "Yesterday"
  if (days < 0 && days >= -14) return `${-days}d ago`
  if (days > 1 && days < 7) return WEEKDAYS[new Date(dateMs(date)).getDay()]!.slice(0, 3)
  return formatDate(date, today)
}

/** How long ago a timestamp was, in the shortest unit that fits: "now", "5m", "3h", "2d", "6w", "4mo", "2y". */
export function formatAge(ms: number, now: number): string {
  const diff = Math.max(0, now - ms)
  if (diff < MINUTE) return "now"
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h`
  if (diff < 14 * DAY) return `${Math.floor(diff / DAY)}d`
  if (diff < 60 * DAY) return `${Math.floor(diff / (7 * DAY))}w`
  if (diff < 365 * DAY) return `${Math.floor(diff / (30 * DAY))}mo`
  return `${Math.floor(diff / (365 * DAY))}y`
}

/**
 * Reads a date the way people type it: "today", "tomorrow", "fri", "3d", "2w", "jan 12", "2027-01-12".
 * Returns null when the text is not a date.
 */
export function parseDate(input: string, today: string): string | null {
  const text = input.trim().toLowerCase()
  if (isDate(text)) return text
  if (text === "today") return today
  if (text === "tomorrow" || text === "tmr") return addDays(today, 1)
  if (text === "yesterday") return addDays(today, -1)
  if (text === "next week") return addDays(weekStart(today), 7)
  if (text === "end of month" || text === "eom") {
    const [y, m] = today.split("-").map(Number)
    return toDate(new Date(y!, m!, 0).getTime())
  }
  const span = /^(?:in )?\+?(\d{1,3}) ?(d|day|days|w|week|weeks|m|month|months)$/.exec(text)
  if (span) {
    const n = Number(span[1])
    if (span[2]!.startsWith("d")) return addDays(today, n)
    return span[2]!.startsWith("w") ? addDays(today, n * 7) : addMonths(today, n)
  }
  const weekday = indexByName(WEEKDAYS, text)
  if (weekday >= 0) {
    const ahead = (weekday - new Date(dateMs(today)).getDay() + 7) % 7
    return addDays(today, ahead === 0 ? 7 : ahead)
  }
  const named = /^([a-z]{3,9}) (\d{1,2})(?:,? (\d{4}))?$/.exec(text) ?? swapDayMonth(text)
  if (named) {
    const month = indexByName(MONTHS, named[1]!)
    if (month < 0) return null
    const day = `-${pad(month + 1)}-${pad(Number(named[2]))}`
    if (named[3]) return isDate(named[3] + day) ? named[3] + day : null
    // Without a year it is the next such day. February 29 can be up to eight years away.
    const year = Number(today.slice(0, 4))
    const dates = Array.from({ length: 9 }, (_, i) => `${year + i}${day}`)
    return dates.find((date) => isDate(date) && date >= today) ?? null
  }
  return null
}

function swapDayMonth(text: string): RegExpExecArray | null {
  const match = /^(\d{1,2}) ([a-z]{3,9})(?:,? (\d{4}))?$/.exec(text)
  if (!match) return null
  const swapped = [match[0], match[2]!, match[1]!, match[3]] as unknown as RegExpExecArray
  return swapped
}

/** Text without line breaks, tabs and spaces around it. */
export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim()

/** A name as it is stored. Throws `problem` when nothing is left of it. */
export function cleanName(text: string, problem: string): string {
  const name = oneLine(text)
  if (!name) throw new Error(problem)
  return name
}

/** A change with its name as it is stored, if it has one. */
export function cleanPatch<P extends { name?: string }>(patch: P, problem: string): P {
  return patch.name === undefined ? patch : { ...patch, name: cleanName(patch.name, problem) }
}

/** Lowercase words joined by dashes, for branch names and file names. */
export function slugify(text: string, max = 48): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slug.length <= max ? slug : slug.slice(0, max).replace(/-[^-]*$/, "")
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Scores how well `query` matches `text` as an ordered subsequence. Null means no match.
 * Matches at word starts and runs of adjacent letters score higher. `at` lists the matched indexes.
 */
export function fuzzy(query: string, text: string): { score: number; at: number[] } | null {
  const q = query.toLowerCase().replace(/\s+/g, "")
  if (!q) return { score: 0, at: [] }
  const t = text.toLowerCase()
  const exact = t.indexOf(query.trim().toLowerCase())
  if (exact >= 0) {
    const start = exact === 0 || /[\s\-_/(#]/.test(t[exact - 1]!)
    const length = query.trim().length
    return { score: 200 + (start ? 60 : 0) - exact - t.length / 50, at: Array.from({ length }, (_, i) => exact + i) }
  }
  const at: number[] = []
  let score = 0
  let from = 0
  for (const char of q) {
    const i = t.indexOf(char, from)
    if (i < 0) return null
    const wordStart = i === 0 || /[\s\-_/(#]/.test(t[i - 1]!)
    score += wordStart ? 12 : at.at(-1) === i - 1 ? 8 : 1
    score -= Math.min(6, i - from)
    at.push(i)
    from = i + 1
  }
  return { score: score - t.length / 50, at }
}
