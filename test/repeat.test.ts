import { describe, expect, test } from "bun:test"
import { nextDue, parseRepeat, repeatName } from "../src/core/repeat.ts"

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

  test("stays inside short months, and the series keeps its day after a late finish", () => {
    expect(nextDue("2027-01-31", "1m", "2027-01-31")).toBe("2027-02-28")
    expect(nextDue("2027-01-31", "1m", "2027-03-02")).toBe("2027-03-31")
    expect(nextDue("2028-02-29", "1y", "2028-03-01")).toBe("2029-02-28")
  })
})
