// Drives the cycle, cycles and insights screens against the sample workspace.

import { afterEach, describe, expect, test } from "bun:test"
import { updateIssues } from "../src/core/actions/issues.ts"
import { breakdown, cycleBurnup } from "../src/core/insights.ts"
import { categoryOf, currentCycle, cycleIssues, cycleName, teamCycles } from "../src/core/model.ts"
import type { Cycle } from "../src/core/schema.ts"
import { DEFAULT_DISPLAY } from "../src/core/query.ts"
import { toDate } from "../src/core/util.ts"
import type { Workspace } from "../src/core/workspace.ts"
import { cyclePace } from "../src/tui/charts/pace.ts"
import { formatValue } from "../src/tui/charts/plot.ts"
import { SAMPLE_NOW, openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness
afterEach(() => app.close())

const TODAY = toDate(SAMPLE_NOW)
const teamOf = (ws: Workspace) => ws.all("teams").find((team) => team.key === "NAV")!
const current = (ws: Workspace) => currentCycle(ws, teamOf(ws).id, TODAY)!
const open = async (screen: "cycle" | "cycles" | "insights", options: HarnessOptions = {}) => {
  app = await openApp({
    start: (ws) =>
      screen === "cycle"
        ? { name: "cycle", cycleId: current(ws).id }
        : screen === "cycles"
          ? { name: "cycles", teamId: teamOf(ws).id }
          : { name: "insights" },
    ...options,
  })
}
const lineWith = (text: string) =>
  app
    .frame()
    .split("\n")
    .find((line) => line.includes(text))

describe("the pace of a cycle", () => {
  const cycle: Cycle = {
    id: "c",
    teamId: "t",
    number: 4,
    name: null,
    startDate: "2026-12-14",
    endDate: "2026-12-27",
    completedAt: null,
  }
  const data = (scope: number | null, done: number | null, projected: number | null) => ({
    days: ["2026-12-14"],
    scope: [scope],
    started: [done],
    done: [done],
    target: [0],
    projected,
  })

  test("says in words how the cycle will end", async () => {
    await open("cycle")
    const pace = (numbers: Parameters<typeof data>, today = TODAY) => cyclePace(cycle, data(...numbers), today)
    expect(pace([44, 20, 38.2])).toEqual({ tone: "warn", text: "At this pace 38 of 44 points by Sunday" })
    expect(pace([44, 20, 25])).toEqual({ tone: "danger", text: "At this pace 25 of 44 points by Sunday" })
    expect(pace([44, 20, 44])).toEqual({ tone: "ok", text: "On course for all 44 points by Sunday" })
    expect(pace([44, 20, 44], "2026-12-27").text).toBe("On course for all 44 points by tonight")
    expect(pace([44, 20, 44], "2026-12-26").text).toBe("On course for all 44 points by tomorrow")
    expect(pace([44, 20, 30], "2026-12-16").text).toBe("At this pace 30 of 44 points by Dec 27")
    expect(pace([44, 44, 44])).toEqual({ tone: "ok", text: "All 44 points are done" })
    expect(pace([44, 2, null]).text).toBe("Too early to tell, 2 of 44 points done")
    expect(pace([0, 0, 0]).text).toBe("Nothing planned yet")
    expect(pace([44, 41, 41], "2027-01-05").text).toBe("Finished with 41 of 44 points done")
    expect(pace([null, null, null], "2026-12-10").text).toBe("Starts in 4 days")
  })
})

describe("the cycle screen", () => {
  test("says whether the cycle is on course, and follows changes", async () => {
    await open("cycle")
    const { ws } = app
    const cycle = current(ws)
    expect(app.frame()).toContain("At this pace 25 of 44 points by Sunday")
    expect(app.frame()).toContain("4 days left")
    const issue = cycleIssues(ws, cycle.id).find((entry) => categoryOf(ws, entry) === "started")!
    await app.run(() => updateIssues(ws, [issue.id], { estimate: issue.estimate! + 6 }))
    expect(app.frame()).toContain("At this pace 25 of 50 points by Sunday")
  })

  test("the breakdown goes through its four splits", async () => {
    await open("cycle")
    for (const name of ["assignee", "label", "priority", "project", "assignee"]) {
      expect(app.frame()).toContain(`Done by ${name}`)
      await app.press("shift+i")
    }
    // The label split is showing now. Its first row has the numbers from the core.
    const { ws } = app
    const issues = cycleIssues(ws, current(ws).id).filter((issue) => categoryOf(ws, issue) !== "canceled")
    const [first] = breakdown(ws, issues, "label", "category", "points")
    const done = first!.segments.find((segment) => segment.key === "completed")!.value
    expect(app.frame()).toMatch(new RegExp(`${first!.name} .*${formatValue(done)} / +${formatValue(first!.total)}`))
  })

  test("the brackets go through the cycles, and escape leaves the screen", async () => {
    await open("cycle")
    const cycles = teamCycles(app.ws, teamOf(app.ws).id)
    const at = cycles.indexOf(current(app.ws))
    await app.press("]")
    expect(app.ui.route).toEqual({ name: "cycle", cycleId: cycles[at + 1]!.id })
    expect(app.frame()).toContain("Starts in 4 days")
    await app.press("[", "[")
    expect(app.ui.route).toEqual({ name: "cycle", cycleId: cycles[at - 1]!.id })
    expect(app.frame()).toContain("Finished with")
    expect(app.ui.get().stack).toHaveLength(1)
  })

  test("tab gives the arrow keys and t to the chart, and back to the list", async () => {
    await open("cycle")
    await app.press("tab", "left", "left")
    expect(app.frame()).toMatch(/Wed Dec 23 +■ Done 20/)
    await app.press("t")
    expect(app.frame()).toMatch(/Wed Dec 23 +20 +44 +43/)
    await app.press("escape", "escape")
    expect(app.ui.route.name).toBe("cycle")
    await app.press("t")
    expect(app.frame()).toContain("Rename NAV-")
  })

  test("shift+n renames the cycle, and an empty name brings the number back", async () => {
    await open("cycle")
    const { id } = current(app.ws)
    await app.press("shift+n")
    await app.type("Harbor push")
    await app.press("return")
    expect(app.ws.get("cycles", id)!.name).toBe("Harbor push")
    expect(app.frame().split("\n")[0]).toContain("Harbor push")
    await app.press("shift+n")
    for (let i = 0; i < 11; i++) await app.press("backspace")
    await app.press("return")
    expect(app.ws.get("cycles", id)!.name).toBeNull()
  })

  test("a small terminal shows the band at 24 rows, and only the sentence below that", async () => {
    await open("cycle", { width: 80, height: 24 })
    expect(app.frame()).toContain("Done by assignee")
    expect(app.frame()).toContain("today")
    await app.press("i")
    expect(app.frame()).not.toContain("Done by assignee")
    expect(app.frame()).toContain("At this pace 25 of 44 points by Sunday")
    await app.press("i")
    await app.resize(80, 23)
    expect(app.frame()).not.toContain("Done by assignee")
    expect(app.frame()).toContain("At this pace 25 of 44 points by Sunday")
  })
})

describe("the cycles screen", () => {
  test("lists the current, upcoming and finished cycles, nearest first", async () => {
    // Too narrow for the sidebar, which names the current cycle too.
    await open("cycles", { width: 90 })
    const text = app.frame()
    const order = ["Current", "Cycle 19", "Upcoming", "Cycle 20", "Cycle 22", "Finished", "Cycle 18", "Cycle 11"]
    const places = order.map((name) => text.lastIndexOf(name))
    expect(places).toEqual(places.toSorted((a, b) => a - b))
    expect(lineWith("Dec 14 to Dec 27")).toMatch(/31 +44 +20/)
    await app.press("j", "return")
    expect(app.ui.route).toEqual({ name: "cycle", cycleId: teamCycles(app.ws, teamOf(app.ws).id).at(-3)!.id })
  })

  test("e edits the name and the dates, and refuses dates that make no sense", async () => {
    await open("cycles", { width: 80, height: 24 })
    await app.press("j", "j", "j")
    const cycle = teamCycles(app.ws, teamOf(app.ws).id).at(-1)!
    await app.press("e")
    await app.type("Long haul")
    await app.press("tab", "tab")
    for (let i = 0; i < 10; i++) await app.press("backspace")
    await app.type("soon")
    await app.press("return")
    expect(app.frame()).toContain("not a date")
    expect(app.ws.get("cycles", cycle.id)).toEqual(cycle)
    for (let i = 0; i < 4; i++) await app.press("backspace")
    await app.type("feb 14")
    await app.press("return")
    expect(app.ws.get("cycles", cycle.id)).toEqual({ ...cycle, name: "Long haul", endDate: "2027-02-14" })
    expect(app.ui.get().overlays).toEqual([])
    expect(app.frame()).toContain("Long haul")
  })

  test("the chart and its table agree", async () => {
    await open("cycles")
    await app.press("left", "left")
    const [, done, planned] = /Cycle 18 +■ Done (\d+) +■ Planned (\d+)/.exec(app.frame())!
    await app.press("t")
    expect(app.frame()).toMatch(new RegExp(`Cycle 18 +${planned} +${done}`))
  })
})

describe("insights", () => {
  test("y changes what the breakdown shows, and m what it counts", async () => {
    await open("insights", { width: 170, height: 45 })
    expect(app.frame()).toContain("Open work by project")
    await app.press("y")
    await app.type("team")
    await app.press("return")
    expect(app.frame()).toContain("Open work by team")
    const rows = (measure: "points" | "issues") =>
      breakdown(
        app.ws,
        app.ws
          .all("issues")
          .filter(
            (issue) =>
              issue.archivedAt === null &&
              issue.deletedAt === null &&
              ["backlog", "unstarted", "started"].includes(categoryOf(app.ws, issue)),
          ),
        "team",
        null,
        measure,
      )
    const chart = () =>
      app
        .frame()
        .split("\n")
        .filter((line) => line.includes("█"))
    const shows = (name: string, value: number) =>
      chart().some((line) => new RegExp(`■  ${name}.* ${value}\\b`).test(line))
    for (const row of rows("points")) expect([row.name, shows(row.name, row.total)]).toEqual([row.name, true])
    await app.press("m")
    for (const row of rows("issues")) expect([row.name, shows(row.name, row.total)]).toEqual([row.name, true])
  })

  test("shift+y changes the colors, and the readout has a value for each", async () => {
    await open("insights", { width: 170, height: 45 })
    await app.press("shift+y")
    await app.type("status type")
    await app.press("return")
    await app.press("j", "j", "right")
    expect(app.frame()).toMatch(/No project +■ Backlog \d+ +■ Unstarted \d+ +■ Started \d+/)
  })

  test("a limits the screen to one team, and return opens the issues behind a bar", async () => {
    await open("insights")
    await app.press("a")
    await app.type("navigation")
    await app.press("return")
    expect(app.frame().split("\n")[0]).toContain("Navigation")
    await app.press("j", "j", "right", "right")
    const project = app.ws.all("projects").find((entry) => entry.name === "Offline routing")!
    await app.press("return")
    const team = teamOf(app.ws)
    expect(app.ui.route).toEqual({ name: "issues", teamId: team.id, tab: "all" })
    const expected = app.ws
      .where("issues", "projectId", project.id)
      .filter(
        (issue) =>
          issue.teamId === team.id &&
          issue.archivedAt === null &&
          issue.deletedAt === null &&
          ["backlog", "unstarted", "started"].includes(categoryOf(app.ws, issue)),
      )
    expect(app.frame()).toContain(`${expected.length} of `)
    await app.press("escape")
    expect(app.ui.route.name).toBe("insights")
  })

  test("a number opens exactly as many issues as it says", async () => {
    await open("insights")
    // Also when the list hid something before.
    const apps = app.ws.all("teams").find((team) => team.key === "APP")!
    app.ui.memory.set(`issues.${apps.id}.all.display`, { ...DEFAULT_DISPLAY, subIssues: false })
    await app.press("a")
    await app.type("apps")
    await app.press("return")
    for (const [i, label] of ["Done in 7 days", "Open bugs", "Overdue"].entries()) {
      const lines = app.frame().split("\n")
      const row = lines.findIndex((line) => line.includes(label))
      const count = Number.parseInt(lines[row + 1]!.slice(lines[row]!.indexOf(label)), 10)
      for (let step = 0; step < [1, 3, 4][i]!; step++) await app.press("right")
      await app.press("return")
      expect([label, app.ui.route.name]).toEqual([label, "issues"])
      expect([label, app.frame()]).toEqual([label, expect.stringContaining(`${count} of `)])
      await app.press("escape")
    }
  })

  test("t shows every chart as a table, and all parts are reachable on a small screen", async () => {
    await open("insights", { width: 80, height: 24 })
    const seen = async () => {
      const frames = [app.frame()]
      for (let i = 0; i < 8; i++) {
        await app.press("j")
        frames.push(app.frame())
      }
      await app.press("home")
      return frames.join("\n")
    }
    const charts = await seen()
    for (const title of ["Finished per week", "Open work by", "Days from start", "Work in the current", "Changes and"])
      expect(charts).toContain(title)
    expect(charts).toMatch(/[█▆]/)
    await app.press("t")
    const tables = await seen()
    for (const heading of [
      /Week of +Created +Finished/,
      /Project +Total/,
      /Time +Issues +Share/,
      /Person +Total/,
      /Day +Changes/,
    ])
      expect(tables).toMatch(heading)
  })

  test("the charts grow in and end at the same picture", async () => {
    await open("insights", { motion: true })
    const start = app.frame()
    await app.advance(400)
    const end = app.frame()
    expect(start).not.toBe(end)
    await app.close()
    await open("insights")
    expect(app.frame()).toBe(end)
  })
})

test("the burn chart of the sample ends with the numbers of the core", async () => {
  await open("cycle", { width: 170, height: 45 })
  const cycle = current(app.ws)
  const data = cycleBurnup(app.ws, cycle, app.now(), "points")
  const last = data.days.indexOf(TODAY)
  for (const value of [data.scope[last]!, data.started[last]!, data.done[last]!, data.projected!])
    expect(app.frame()).toMatch(new RegExp(`[─■·] ${formatValue(value)}\\b`))
  expect(cycleName(cycle)).toBe("Cycle 19")
})
