import { describe, expect, test } from "bun:test"
import { continueRepeat, parseRepeat, repeatName } from "../src/core/repeat.ts"

const nextDue = (due: string | null, repeat: string, today: string) => continueRepeat(due, repeat, today).dueDate

describe("intervals", () => {
  test("are read the way people type them", () => {
    const read = (text: string) => parseRepeat(text)
    expect(["weekly", "every week", "Every 1 week", "w", "1w"].map(read)).toEqual(Array(5).fill("1w"))
    expect(["2 weeks", "every 10 days", "3m", "yearly"].map(read)).toEqual(["2w", "10d", "3m", "1y"])
    expect(["", "every", "0d", "never", "week 2", "100w"].map(read)).toEqual(Array(6).fill(null))
  })

  test("have a name", () => {
    expect(["1d", "1w", "2w", "12m"].map(repeatName)).toEqual([
      "Every day",
      "Every week",
      "Every 2 weeks",
      "Every 12 months",
    ])
  })
})

describe("the next due date", () => {
  test("follows the series, whether the issue was finished early, on time or late", () => {
    expect(nextDue("2026-12-25", "1w", "2026-12-24")).toBe("2027-01-01")
    expect(nextDue("2026-12-24", "1w", "2026-12-24")).toBe("2026-12-31")
    expect(nextDue("2026-12-01", "1w", "2026-12-24")).toBe("2026-12-29")
    expect(nextDue(null, "2w", "2026-12-24")).toBe("2027-01-07")
  })

  test("stays inside short months, and goes back to the day that was meant", () => {
    const series = (due: string, repeat: string, steps: number) =>
      Array.from({ length: steps }, () => {
        ;({ dueDate: due, repeat } = continueRepeat(due, repeat, due))
        return due
      })
    expect(series("2027-01-31", "1m", 4)).toEqual(["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"])
    expect(series("2027-01-30", "1m", 3)).toEqual(["2027-02-28", "2027-03-30", "2027-04-30"])
    expect(series("2027-01-28", "1m", 2)).toEqual(["2027-02-28", "2027-03-28"])
    expect(series("2028-02-29", "1y", 4).at(-1)).toBe("2032-02-29")
    // Somebody moved the date, so the day of before is forgotten.
    expect(continueRepeat("2027-02-15", "1m@31", "2027-02-15")).toEqual({ dueDate: "2027-03-15", repeat: "1m" })
    expect(repeatName("1m@31")).toBe("Every month")
  })
})
