// The timeline as plain numbers, and the roadmap and initiative screens in the real app.

import { afterEach, describe, expect, test } from "bun:test"
import { deleteIssues } from "../src/core/actions/issues.ts"
import { updateDocument } from "../src/core/actions/organize.ts"
import { updateProject } from "../src/core/actions/projects.ts"
import { healthOf, projectMilestones, projectedEnd, updatesOf } from "../src/core/model.ts"
import type { Workspace } from "../src/core/workspace.ts"
import { barCells, dayNumber, headerOf, type Scale, type Zoom, ZOOMS } from "../src/tui/screens/roadmap/scale.ts"
import type { Route } from "../src/tui/state.ts"
import { openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

/** A chart that begins on a Monday. */
const at = (zoom: Zoom, left = "2026-12-21"): Scale => ({ left: dayNumber(left), cells: ZOOMS[zoom].cells })
/** The first and last cell of a bar, with their characters: "3█ 20█". The target date is part of the bar. */
const bar = (scale: Scale, start: string, target: string, done = 0, width = 40) =>
  barCells(scale, dayNumber(start), dayNumber(target) + 1, done, width)
const ends = (cells: ReturnType<typeof bar>) => [cells[0], cells.at(-1)].map((cell) => `${cell!.x}${cell!.char}`)

describe("bars on the timeline", () => {
  test("weeks: a day is three cells", () => {
    expect(ends(bar(at("weeks"), "2026-12-22", "2026-12-27"))).toEqual(["3█", "20█"])
  })

  test("months: a week is five cells, and days in between cut the first and last cell", () => {
    expect(ends(bar(at("months"), "2026-12-28", "2027-01-10"))).toEqual(["5█", "14█"])
    // Tuesday starts at 0.714 cells, and Friday ends at 3.571. Both are rounded to eighths.
    const cells = bar(at("months"), "2026-12-22", "2026-12-25")
    expect(ends(cells)).toEqual(["0▊", "3▋"])
    expect(cells[0]).toMatchObject({ ink: "ground", paper: "rest" })
    expect(cells.at(-1)).toMatchObject({ ink: "rest", paper: "ground" })
  })

  test("quarters: a week is two cells, and the shortest bar is one cell long", () => {
    expect(ends(bar(at("quarters"), "2026-12-28", "2027-01-10"))).toEqual(["2█", "5█"])
    expect(bar(at("quarters"), "2026-12-21", "2026-12-21")).toEqual([{ x: 0, char: "█", ink: "rest", paper: "rest" }])
  })

  test("the finished part ends inside a cell", () => {
    const cells = bar(at("months"), "2026-12-28", "2027-01-10", 0.45)
    expect(cells.map((cell) => cell.ink)).toEqual([...Array(5).fill("done"), ...Array(5).fill("rest")])
    expect(cells[4]).toEqual({ x: 9, char: "▌", ink: "done", paper: "rest" })
  })

  test("a bar is cut at both edges of the chart, and is empty outside of it", () => {
    expect(ends(bar(at("weeks"), "2026-12-01", "2027-03-01"))).toEqual(["0█", "39█"])
    expect(bar(at("weeks"), "2026-11-01", "2026-12-20")).toEqual([])
  })
})

describe("the header", () => {
  const texts = (ticks: { x: number; text: string }[]) => ticks.map((tick) => `${tick.x} ${tick.text}`)

  test("shows days, Mondays or months, and keeps the current period at the left edge", () => {
    const weeks = headerOf(at("weeks"), 40)
    expect(texts(weeks.top)).toEqual(["0 Dec 2026"])
    expect(texts(weeks.bottom).slice(0, 3)).toEqual(["0 21", "3 22", "6 23"])
    const months = headerOf(at("months"), 40)
    expect(texts(months.top)).toEqual(["7 Jan 2027", "30 Feb 2027"])
    expect(texts(months.bottom).slice(0, 3)).toEqual(["0 21", "5 28", "10 4"])
    const quarters = headerOf(at("quarters"), 40)
    expect(texts(quarters.top)).toEqual(["3 Q1 2027", "28 Q2 2027"])
    expect(texts(quarters.bottom)).toEqual(["3 Jan", "12 Feb", "20 Mar", "28 Apr", "37 May"])
    // The strip of an initiative fits several years on one screen.
    const years = headerOf({ left: dayNumber("2026-12-21"), cells: 1 / 20 }, 40)
    expect(texts(years.top)).toEqual(["0 2027", "18 2028"])
    expect(texts(years.bottom).slice(0, 3)).toEqual(["0 Q1", "5 Q2", "9 Q3"])
    expect(quarters.lines).toEqual([3, 28])
  })
})

let app: Harness | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})
const open = async (route: Route, options: HarnessOptions = {}) => {
  app = await openApp({ width: 90, height: 34, start: () => route, ...options })
  return app
}
const named = <T extends { name: string }>(rows: Iterable<T>, name: string): T =>
  [...rows].find((row) => row.name === name)!
const project = (ws: Workspace, name = "Offline routing") => named(ws.all("projects"), name)
const initiative = (ws: Workspace, name = "Trust the route offshore") => named(ws.all("initiatives"), name)
const milestoneDates = (ws: Workspace) => projectMilestones(ws, project(ws).id).map((entry) => entry.targetDate)
const lines = () => app!.frame().split("\n")

describe("the roadmap", () => {
  test("shift+right moves a project by a week with its milestones, and z brings all of it back", async () => {
    const { ws, press, frame } = await open({ name: "roadmap" })
    const before = milestoneDates(ws)
    expect(frame()).toContain("Nov 2 → Jan 17")
    await press("shift+right")
    expect(project(ws)).toMatchObject({ startDate: "2026-11-09", targetDate: "2027-01-24" })
    expect(milestoneDates(ws)).toEqual(["2026-12-13", "2027-01-06", "2027-01-24"])
    expect(frame()).toContain("Nov 9 → Jan 24")
    await press("z")
    expect(project(ws)).toMatchObject({ startDate: "2026-11-02", targetDate: "2027-01-17" })
    expect(milestoneDates(ws)).toEqual(before)
  })

  test("alt+left changes only the target date, and never to before the start", async () => {
    const { ws, press, run, frame } = await open({ name: "roadmap" })
    const before = milestoneDates(ws)
    await press("alt+left")
    expect(project(ws)).toMatchObject({ startDate: "2026-11-02", targetDate: "2027-01-10" })
    expect(milestoneDates(ws)).toEqual(before)
    await run(() => ws.transact("Short", () => ws.update("projects", project(ws).id, { targetDate: "2026-11-04" })))
    await press("alt+left")
    expect(project(ws).targetDate).toBe("2026-11-04")
    expect(frame()).toContain("cannot end before it starts")
  })

  test("dragging a bar moves the project, and dragging its end changes the target", async () => {
    const { ws, mouse, run, draw, frame } = await open({ name: "roadmap" })
    const row = () => lines().findIndex((line) => line.includes("▸ ◧ Offline routing"))
    const middle = lines()[row()]!.indexOf("◇")
    // Five cells are a week in this zoom.
    await run(() => mouse.pressDown(middle, row()))
    await run(() => mouse.moveTo(middle + 5, row()))
    expect(frame()).toContain("Nov 9 → Jan 24")
    expect(project(ws).targetDate).toBe("2027-01-17")
    await run(() => mouse.release(middle + 5, row()))
    await draw()
    expect(project(ws)).toMatchObject({ startDate: "2026-11-09", targetDate: "2027-01-24" })
    const end = lines()[row()]!.lastIndexOf("◇")
    await run(() => mouse.drag(end, row(), end - 10, row()))
    await draw()
    expect(project(ws)).toMatchObject({ startDate: "2026-11-09", targetDate: "2027-01-10" })
  })

  test("d asks for both dates and saves them as one step", async () => {
    const { ws, press, type } = await open({ name: "roadmap" })
    await press("d")
    await type("2026-12-01")
    await press("return")
    await type("2027-02-01")
    await press("return")
    expect(project(ws)).toMatchObject({ startDate: "2026-12-01", targetDate: "2027-02-01" })
    await press("z")
    expect(project(ws)).toMatchObject({ startDate: "2026-11-02", targetDate: "2027-01-17" })
  })

  test("the wheel moves through projects, v changes the grouping, and return opens the project", async () => {
    const { ws, mouse, run, draw, press, frame, ui } = await open({ name: "roadmap" })
    await run(() => mouse.scroll(50, 10, "down"))
    await draw()
    expect(frame()).toContain("▸ ◧ Ensemble forecasts")
    await press("v")
    expect(frame()).toContain("Paused")
    expect(frame()).toContain("▸ ◧ Ensemble forecasts")
    await press("return")
    expect(ui.route).toMatchObject({ name: "project", projectId: project(ws, "Ensemble forecasts").id })
  })

  test("the view slides to a new place, and 0 slides back to today", async () => {
    const { press, advance } = await open({ name: "roadmap" }, { motion: true })
    const chip = () => lines()[2]!.indexOf(" 24 ")
    const home = chip()
    await press("right")
    await advance(66)
    const halfway = chip()
    await advance(250)
    expect(chip()).toBe(home - 20)
    expect(halfway).toBeLessThan(home)
    expect(halfway).toBeGreaterThan(home - 20)
    await press("0")
    await advance(300)
    expect(chip()).toBe(home)
  })

  test("space shows the milestones and the latest update", async () => {
    const { press, frame } = await open({ name: "roadmap" }, { width: 80, height: 24 })
    expect(frame()).not.toContain("Latest update")
    await press("space")
    expect(frame()).toContain("Latest update")
    expect(frame()).toContain("Beta with 40 boats")
  })

  test("the cursor stays in place when its project goes to the archive", async () => {
    const { ws, press, run, frame, ui } = await open({ name: "roadmap" })
    await press("j", "j", "return", "shift+x")
    expect(ui.route).toEqual({ name: "roadmap" })
    expect(frame()).toContain("▸ ■ Tide gates")
    // A project of a single day is not "0 weeks" long.
    const dates = { startDate: "2026-12-24", targetDate: "2026-12-24" }
    await run(() => updateProject(ws, project(ws, "Tide gates").id, dates))
    expect(frame()).toContain("Dec 24 → Dec 24  1 day")
  })

  test("a date in another year fits next to the person", async () => {
    const { ws, run, frame } = await open({ name: "initiatives" }, { width: 80, height: 24 })
    await run(() => updateProject(ws, project(ws).id, { targetDate: "2028-11-20" }))
    expect(frame()).toContain("RV Nov 20 2028")
  })

  test("milestones do not count issues in the trash", async () => {
    const { ws, press, run, frame } = await open({ name: "roadmap" })
    await press("space")
    const beta = projectMilestones(ws, project(ws).id).find((entry) => entry.name === "Beta with 40 boats")!
    const unfinished = ws.where("issues", "milestoneId", beta.id).filter((issue) => issue.completedAt === null)
    await run(() =>
      deleteIssues(
        ws,
        unfinished.map((issue) => issue.id),
      ),
    )
    expect(frame()).toContain("◆ Beta with 40 boats")
    expect(frame()).not.toContain("◇ Beta with 40 boats")
  })

  test("the pace of a project gives its end, unless there is too little to go by", async () => {
    const { ws } = await open({ name: "roadmap" })
    // 76 of 124 points in 52 days make 85 days.
    expect(projectedEnd(ws, project(ws), "2026-12-24")).toBe("2027-01-26")
    expect(projectedEnd(ws, project(ws), "2026-11-05")).toBeNull()
    expect(projectedEnd(ws, project(ws, "Crew sharing"), "2027-02-24")).toBeNull()
  })
})

describe("initiatives", () => {
  test("a new initiative gets its name, projects and target from the form", async () => {
    const { ws, press, type, ui, frame } = await open({ name: "initiatives" })
    await press("c", "ctrl+s")
    expect(frame()).toContain("An initiative needs a name")
    await type("Quiet anchorages")
    // Name, summary, status, owner, target.
    await press("tab", "tab", "tab", "tab", "return")
    await type("mar 1")
    await press("return", "tab", "tab", "return")
    await type("tide")
    await press("tab")
    await type("crew")
    await press("return", "ctrl+s")
    const made = initiative(ws, "Quiet anchorages")
    expect(made.projectIds).toEqual([project(ws, "Tide gates").id, project(ws, "Crew sharing").id])
    expect(made.targetDate).toBe("2027-03-01")
    expect(ui.route).toEqual({ name: "initiative", initiativeId: made.id })
    expect(frame()).toContain("Crew sharing")
  })

  test("groups collapse, and delete on a project takes it out of the initiative", async () => {
    const { ws, press, frame } = await open({ name: "initiatives" })
    await press("left")
    expect(frame()).not.toContain("Offline routing")
    await press("right", "j", "delete")
    expect(initiative(ws).projectIds).not.toContain(project(ws).id)
    expect(project(ws).archivedAt).toBeNull()
    expect(frame()).not.toContain("Offline routing")
  })

  test("saving the form under a new name does not claim that the status changed", async () => {
    const { press, type, frame } = await open({ name: "initiatives" })
    await press("e")
    await type("!")
    await press("ctrl+s")
    expect(frame()).toContain("Edited Trust the route offshore")
  })

  test("deleting an initiative asks first, and its documents stay", async () => {
    const { ws, press, run } = await open({ name: "initiatives" })
    await press("delete", "escape")
    expect(initiative(ws)).toBeDefined()
    const document = ws.all("documents")[0]!
    await run(() => updateDocument(ws, document.id, { projectId: null, initiativeId: initiative(ws).id }))
    await press("delete", "return")
    expect(initiative(ws)).toBeUndefined()
    expect(ws.get("documents", document.id)!.initiativeId).toBeNull()
  })

  test("the page removes and adds projects", async () => {
    const { ws, press, type, run, ui } = await open({ name: "initiatives" })
    const { id } = initiative(ws)
    await run(() => ui.go({ name: "initiative", initiativeId: id }))
    await press("j", "j", "delete")
    expect(initiative(ws).projectIds).not.toContain(project(ws).id)
    await press("n")
    await type("offline")
    await press("return")
    expect(initiative(ws).projectIds.at(-1)).toBe(project(ws).id)
  })

  test("an update that was not finished waits on the page with its health, and ctrl+x drops it", async () => {
    const { ws, press, type, frame } = await open({ name: "initiatives" })
    const { id } = initiative(ws)
    const count = updatesOf(ws, id).length
    await press("return", "u")
    await type("Half a thought")
    await press("tab", "escape")
    expect(frame()).toContain("Not saved yet")
    await press("j", "return", "ctrl+s")
    expect(updatesOf(ws, id)[0]).toMatchObject({ body: "Half a thought", health: "off_track" })
    await press("u")
    await type("Another one")
    await press("escape", "g", "g", "j", "ctrl+x")
    expect(frame()).not.toContain("Not saved yet")
    expect(updatesOf(ws, id)).toHaveLength(count + 1)
  })

  test("u posts an update with the chosen health, and return edits the description in place", async () => {
    const { ws, press, type, frame, ui } = await open({ name: "initiatives" })
    const { id } = initiative(ws)
    await press("return", "u")
    await type("The beta slips")
    await press("tab", "ctrl+s")
    // It was at risk, and tab goes one step further.
    expect(healthOf(ws, id)).toBe("off_track")
    expect(frame()).toContain("The beta slips")
    // Changes it in place and comments on it.
    await press("j", "e")
    await type("Sadly: ")
    await press("escape")
    expect(frame()).toContain("Not saved yet")
    await press("e", "ctrl+s")
    const [update] = updatesOf(ws, id)
    expect(update).toMatchObject({ body: "Sadly: The beta slips", health: "off_track" })
    await press("return")
    await type("By how much?")
    await press("ctrl+s")
    expect(ws.where("comments", "subjectId", update!.id)).toMatchObject([{ subject: "update", body: "By how much?" }])
    for (let i = 0; i < 20 && ui.memory.get(`initiative.${id}.stop`) !== "description"; i++) await press("j")
    await press("return")
    await type("First words. ")
    await press("ctrl+s")
    expect(initiative(ws).description).toStartWith("First words. Close to land")
  })
})

test.each([
  [80, 24],
  [200, 50],
])("the screens fit in %d x %d", async (width, height) => {
  const { ws, press, frame, run, ui } = await open({ name: "roadmap" }, { width, height })
  for (const zoom of ["-", "+", "+"]) {
    await press(zoom)
    for (const { name } of ws.all("projects")) expect(frame()).toContain(name.slice(0, 14))
  }
  await run(() => ui.go({ name: "initiatives" }))
  for (const text of ["Trust the route offshore", "Simpler subscriptions", "Mar 14"]) expect(frame()).toContain(text)
  await press("return")
  for (const text of ["Robin Vale", "240 done", "Latest update", "Offline routing"]) expect(frame()).toContain(text)
})
