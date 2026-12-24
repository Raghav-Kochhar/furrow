// Drives the project screens with key presses against the sample workspace.

import { afterAll, afterEach, beforeAll, describe, expect, setSystemTime, test } from "bun:test"
import { act } from "react"
import { createIssue, updateIssues } from "../src/core/actions/issues.ts"
import { createWorkspace } from "../src/core/actions/organize.ts"
import {
  archiveProject,
  createMilestone,
  createProject,
  postUpdate,
  updateProject,
} from "../src/core/actions/projects.ts"
import { firstStatus, healthOf, projectIssues, projectMilestones, updatesOf } from "../src/core/model.ts"
import type { Project } from "../src/core/schema.ts"
import { DAY } from "../src/core/util.ts"
import { Workspace } from "../src/core/workspace.ts"
import { updateOutline } from "../src/tui/screens/project/draft.tsx"
import { SAMPLE_NOW, openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

// Actions stamp rows with the real time, which has to agree with the time in the sample workspace.
beforeAll(() => setSystemTime(SAMPLE_NOW))
afterAll(() => setSystemTime())

let app: Harness | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

const open = async (options: HarnessOptions = {}) => {
  app = await openApp({ start: () => ({ name: "projects", teamId: null }), ...options })
  return app
}
const named = (ws: Workspace, name: string): Project => ws.all("projects").find((project) => project.name === name)!
const openProject = (name: string, tab: "overview" | "issues" | "updates", options: HarnessOptions = {}) =>
  open({ start: (ws) => ({ name: "project", projectId: named(ws, name).id, tab }), ...options })
const line = (text: string) =>
  app!
    .frame()
    .split("\n")
    .find((row) => row.includes(text))
/** The name of the project under the cursor of the list. */
const current = () => /▸. (.+?) {2,}/.exec(line("▸")!)![1]

test("a project can be started from any screen, and it opens", async () => {
  const { ws, ui, press, type } = await open({ start: () => ({ name: "inbox" }) })
  await press("ctrl+k")
  await type("new project")
  await press("return")
  await type("Harbor lights")
  await press("ctrl+s")
  expect(ui.route).toEqual({ name: "project", projectId: named(ws, "Harbor lights").id, tab: "overview" })
})

describe("the project list", () => {
  test("shows groups in working order and leaves out empty ones", async () => {
    const { frame } = await open()
    const at = ["In progress", "Planned", "Paused", "Backlog", "Completed"].map((name) => frame().indexOf(` ${name}  `))
    expect(at.every((position) => position > 0)).toBe(true)
    expect(at).toEqual(at.toSorted((a, b) => a - b))
    expect(frame()).not.toContain("Canceled")
  })

  test("v groups by lead, health and initiative, and keeps the cursor on its project", async () => {
    const { press, frame } = await open({ width: 170, height: 60 })
    await press("j")
    const project = current()
    for (const heading of ["Freya Montclair  1", "Off track  1", "Trust the route offshore  4", "In progress  5"]) {
      await press("v")
      expect(frame()).toContain(heading)
      expect(current()).toBe(project)
    }
  })

  test("a target date that has passed is red only while the project is open", async () => {
    const { ws, capture } = await open()
    const color = (date: string) =>
      capture()
        .lines.flatMap((row) => row.spans)
        .find((span) => span.text.includes(date))!
        .fg.toInts()
        .join()
    await app!.run(() => updateProject(ws, named(ws, "Night watch").id, { startDate: null, targetDate: "2026-11-21" }))
    expect(color("Nov 21")).not.toBe(color("Nov 20"))
    expect(color("Nov 21")).not.toBe(color("Feb 7"))
  })

  test("a project in the archive offers to come back, not to be archived again", async () => {
    const { ws, press } = await openProject("Night watch", "overview")
    await app!.run(() => archiveProject(ws, named(ws, "Night watch").id))
    await press("shift+x")
    expect(named(ws, "Night watch").archivedAt).toBeNull()
  })

  test("a project cannot end before it starts", async () => {
    const { ws, press, type, frame } = await open()
    const before = named(ws, "Offline routing").targetDate
    await press("d")
    await type("2026-10-01")
    await press("return")
    expect(frame()).toContain("cannot end before it starts")
    expect(named(ws, "Offline routing").targetDate).toBe(before)
  })

  test("space shows the milestones and the latest update", async () => {
    const { press, frame } = await open({ width: 170 })
    await press("space")
    expect(frame()).toContain("Solver runs on the phone")
    expect(frame()).toContain("Better, but not safe yet.")
  })

  test("[ and ] follow the order of the list that the project was opened from", async () => {
    const { ws, ui, press } = await open()
    await press("v")
    await press("g", "g", "return")
    const names = [ui.route]
    await press("]")
    names.push(ui.route)
    await press("[", "[")
    names.push(ui.route)
    const shown = names.map((route) => route.name === "project" && ws.get("projects", route.projectId)!.name)
    expect(shown).toEqual(["Hub 2 hardware", "Night watch", "Tide gates"])
  })
})

describe("changing projects", () => {
  test("c creates a project with a status and a lead chosen from menus", async () => {
    const { ws, press, type, frame } = await open()
    await press("c")
    await type("Harbor guide")
    await press("return")
    await type("Berths and depths")
    await press("return", "return")
    await type("apps")
    await press("return", "tab", "return")
    await type("paused")
    await press("return", "tab", "tab", "return")
    await type("robin")
    await press("return", "ctrl+s")
    const project = named(ws, "Harbor guide")
    expect(project).toMatchObject({ summary: "Berths and depths", status: "paused", leadId: ws.me.id })
    expect(project.teamIds.map((id) => ws.get("teams", id)!.key)).toEqual(["NAV", "APP"])
    expect(frame()).toContain("Created the project Harbor guide")
    expect(current()).toBe("Harbor guide")
    await press("z")
    expect(named(ws, "Harbor guide")).toBeUndefined()
  })

  test("a project without a name is refused, and the form stays open", async () => {
    const { ws, ui, press, type, frame } = await open()
    const count = ws.all("projects").length
    await press("c", "ctrl+s")
    expect(frame()).toContain("A project needs a name")
    await type("Harbor guide")
    expect(ui.get().overlays).toHaveLength(1)
    expect(ws.all("projects")).toHaveLength(count)
  })

  test("enter on the only team of a new project does not take it away", async () => {
    const { ws, press, type, frame } = await open()
    await press("c")
    await type("Harbor guide")
    await press("tab", "tab", "return", "return")
    expect(frame()).toContain("A project needs at least one team")
    await press("ctrl+s")
    expect(named(ws, "Harbor guide").teamIds).toEqual([ws.all("teams")[0]!.id])
  })

  test("e edits an existing project, and only what changed", async () => {
    const { ws, press, type, frame } = await open()
    const before = named(ws, "Offline routing")
    await press("e", "tab")
    await type(" at all")
    await press("ctrl+s")
    const after = ws.get("projects", before.id)!
    expect(after).toEqual({ ...before, summary: `${before.summary} at all`, updatedAt: after.updatedAt })
    expect(frame()).toContain("Edited Offline routing")
  })

  test("t renames and shift+x archives, and z brings both back", async () => {
    const { ws, press, type, frame } = await open()
    const { id } = named(ws, "Offline routing")
    await press("t")
    await type(" at sea")
    await press("return")
    expect(line("▸")).toContain("Offline routing at sea")
    await press("z")
    expect(ws.get("projects", id)!.name).toBe("Offline routing")
    const issues = projectIssues(ws, id).length
    await press("shift+x")
    expect(frame()).toContain("Archived Offline routing")
    expect(line("▸")).not.toContain("Offline routing")
    expect(projectIssues(ws, id)).toHaveLength(issues)
    await press("z")
    expect(ws.get("projects", id)!.archivedAt).toBeNull()
  })

  test("on the board, shift+right changes the status and the cursor goes along", async () => {
    const { ws, press } = await open({ width: 170 })
    const { id } = named(ws, "Offline routing")
    await press("shift+v", "shift+right")
    expect(ws.get("projects", id)!.status).toBe("paused")
    await press("shift+left")
    expect(ws.get("projects", id)!.status).toBe("active")
    await press("shift+left")
    expect(ws.get("projects", id)!.status).toBe("planned")
  })

  test("a card can be dragged to another column", async () => {
    const { ws, press, frame, mouse, draw } = await open({ width: 170 })
    await press("shift+v")
    const rows = frame().split("\n")
    const y = rows.findIndex((row) => row.includes("Crew sharing"))
    const from = rows[y]!.indexOf("Crew sharing")
    const to = rows[1]!.indexOf("Backlog")
    await act(async () => mouse.pressDown(from, y))
    await act(async () => mouse.moveTo(to, y))
    await act(async () => mouse.moveTo(to + 1, y))
    await act(async () => mouse.release(to + 1, y))
    await draw()
    expect(named(ws, "Crew sharing").status).toBe("backlog")
  })

  test("initiatives and members are chosen as sets", async () => {
    const { ws, press, type } = await openProject("Crew sharing", "overview")
    const { id } = named(ws, "Crew sharing")
    const mine = () => ws.where("initiatives", "projectIds", id).map((initiative) => initiative.name)
    const before = mine()
    await press("i")
    await type("boat that knows")
    await press("return")
    expect(mine().toSorted()).toEqual([...before, "A boat that knows itself"].toSorted())
    await press("m")
    await type("robin")
    await press("tab")
    await type("omar")
    await press("return")
    // Omar was a member already, so choosing him took him out.
    const members = ws.get("projects", id)!.memberIds.map((member) => ws.get("users", member)!.name)
    expect(members).toEqual(["Hana Brightwater", "Robin Vale"])
  })
})

describe("milestones", () => {
  const names = () => projectMilestones(app!.ws, named(app!.ws, "Offline routing").id).map(({ name }) => name)

  test("n adds one, the cursor goes to it, and alt+up moves it", async () => {
    const { press, type } = await openProject("Offline routing", "overview")
    await press("n")
    await type("Public release")
    await press("return")
    expect(names().at(-1)).toBe("Public release")
    await press("alt+up")
    expect(names()).toEqual(["Solver runs on the phone", "Forecast packs", "Public release", "Beta with 40 boats"])
    await press("alt+down")
    expect(names().at(-1)).toBe("Public release")
    await press("d")
    await type("2027-02-01")
    await press("return", "t")
    await type(" 1.0")
    await press("return")
    expect(projectMilestones(app!.ws, named(app!.ws, "Offline routing").id).at(-1)).toMatchObject({
      name: "Public release 1.0",
      targetDate: "2027-02-01",
    })
  })

  test("deleting one keeps its issues in the project, and z restores the link", async () => {
    const { ws, press } = await openProject("Offline routing", "overview")
    const project = named(ws, "Offline routing")
    const [first] = projectMilestones(ws, project.id)
    const inside = ws.where("issues", "milestoneId", first!.id).map((issue) => issue.id)
    expect(inside.length).toBeGreaterThan(0)
    await press("j", "j", "j", "delete")
    expect(names()).toEqual(["Forecast packs", "Beta with 40 boats"])
    const issues = inside.map((id) => ws.get("issues", id)!)
    expect(issues.every((issue) => issue.projectId === project.id && issue.milestoneId === null)).toBe(true)
    await press("z")
    expect(inside.every((id) => ws.get("issues", id)!.milestoneId === first!.id)).toBe(true)
  })

  test("return shows the issues of the milestone only", async () => {
    const { ui, press, frame } = await openProject("Offline routing", "overview")
    await press("j", "j", "j", "j", "return")
    expect(ui.route).toMatchObject({ name: "project", tab: "issues" })
    expect(frame()).toContain("Milestone is Forecast packs")
    expect(frame()).not.toContain("Beta with 40 boats")
  })
})

describe("updates", () => {
  test("a new update changes the health in the list", async () => {
    const { ws, ui, press, type } = await open()
    const { id } = named(ws, "Offline routing")
    expect(line("Offline routing  ")).toContain("At risk")
    await press("u")
    await type("on track")
    await press("return")
    expect(ui.route).toMatchObject({ name: "project", tab: "updates" })
    await type("The reader is merged.")
    await press("ctrl+s")
    expect(updatesOf(ws, id)[0]).toMatchObject({
      health: "on_track",
      body: "The reader is merged.",
      authorId: ws.me.id,
    })
    await press("escape")
    expect(line("▸")).toContain("On track")
  })

  test("escape keeps an unfinished text, and u continues it with another health", async () => {
    const { ws, press, type, frame } = await openProject("Offline routing", "updates")
    const { id } = named(ws, "Offline routing")
    const count = updatesOf(ws, id).length
    await press("u", "return")
    await type("Half a thought")
    await press("escape")
    expect(frame()).toContain("Not saved yet")
    await press("tab", "u")
    expect(frame()).toContain("Half a thought")
    await press("tab", "ctrl+s")
    expect(updatesOf(ws, id)).toHaveLength(count + 1)
    expect(healthOf(ws, id)).toBe("off_track")
  })

  test("a comment and a reaction belong to the update, and only own updates can be changed", async () => {
    const { ws, press, type, frame } = await openProject("Ensemble forecasts", "updates")
    const [update] = updatesOf(ws, named(ws, "Ensemble forecasts").id)
    await press("e")
    expect(frame()).toContain("Only Tomasz Wren can change this update")
    await press("+")
    await type("heart")
    await press("return")
    expect(ws.get("updates", update!.id)!.reactions["❤️"]).toEqual([ws.me.id])
    await press("return")
    await type("Which buoys?")
    await press("ctrl+s")
    const comments = () => ws.where("comments", "subjectId", update!.id).map((comment) => comment.body)
    expect(comments()).toEqual(["Which buoys?"])
    expect(frame()).toContain("Which buoys?")
    await press("e")
    await type("Hm. ")
    await press("ctrl+s")
    expect(comments()).toEqual(["Hm. Which buoys?"])
    await press("return")
    await type("The two in the bay")
    await press("ctrl+s")
    const [question, answer] = ws.where("comments", "subjectId", update!.id)
    expect(answer).toMatchObject({ body: "The two in the bay", parentId: question!.id })
    await press("delete", "delete")
    expect(comments()).toEqual([])
  })

  test("the outline lists what changed since the last update", async () => {
    const ws = new Workspace(":memory:")
    try {
      setSystemTime(SAMPLE_NOW - 10 * DAY)
      createWorkspace(ws, { name: "Test", userName: "Ada Ray", teamName: "Core", teamKey: "COR" })
      const team = ws.all("teams")[0]!
      const project = createProject(ws, { name: "Lighthouse", teamIds: [team.id] })
      const milestone = createMilestone(ws, project.id, { name: "Lamp lit" })
      const add = (title: string, inProject = true) =>
        createIssue(ws, { teamId: team.id, title, ...(inProject ? { projectId: project.id } : {}) })
      const [old, lamp] = [add("Old work"), add("Wire the lamp")]
      const joining = add("Order glass", false)
      updateIssues(ws, [lamp.id], { milestoneId: milestone.id })
      const done = firstStatus(ws, team.id, "completed")!.id
      updateIssues(ws, [old.id], { statusId: done })
      setSystemTime(SAMPLE_NOW - 5 * DAY)
      postUpdate(ws, "project", project.id, "on_track", "Going well")
      expect(updateOutline(ws, project.id, SAMPLE_NOW)).toBe("")

      setSystemTime(SAMPLE_NOW)
      updateIssues(ws, [lamp.id], { statusId: done })
      updateIssues(ws, [joining.id], { projectId: project.id })
      expect(updateOutline(ws, project.id, SAMPLE_NOW).trim().split(/\n+/)).toEqual([
        "**Milestones reached since Dec 19: 1**",
        "- Lamp lit",
        "**Issues finished since Dec 19: 1**",
        "- COR-2 Wire the lamp",
        "**Issues added since Dec 19: 1**",
        "- COR-3 Order glass",
      ])
    } finally {
      setSystemTime(SAMPLE_NOW)
      ws.close()
    }
  })
})

describe("the project page", () => {
  test("the description is edited in place", async () => {
    const { ws, press, type } = await openProject("Crew sharing", "overview")
    await press("end", "k", "return")
    await type("Shared by all. ")
    await press("ctrl+s")
    expect(named(ws, "Crew sharing").description).toStartWith("Shared by all. ")
  })

  test("an issue created in the issues tab belongs to the project", async () => {
    const { ws, press, type } = await openProject("Offline routing", "issues")
    const project = named(ws, "Offline routing")
    const before = new Set(projectIssues(ws, project.id).map((issue) => issue.id))
    await press("c")
    await type("Test on an old phone")
    await press("ctrl+s")
    const added = projectIssues(ws, project.id).filter((issue) => !before.has(issue.id))
    expect(added.map((issue) => issue.title)).toEqual(["Test on an old phone"])
  })

  test("all three tabs fit on a small screen", async () => {
    const { ui, press, frame } = await openProject("Offline routing", "overview", { width: 80, height: 24 })
    expect(frame()).toContain("In progress")
    expect(frame()).toContain("26 of 43 issues finished")
    await press("tab")
    expect(ui.route).toMatchObject({ tab: "issues" })
    expect(frame()).toContain("Forecast packs")
    await press("tab")
    expect(ui.route).toMatchObject({ tab: "updates" })
    expect(frame()).toContain("Better, but not safe yet.")
    await press("tab")
    expect(ui.route).toMatchObject({ tab: "overview" })
  })
})
