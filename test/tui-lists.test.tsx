// Drives the real app with key presses against the sample workspace.

import { afterEach, describe, expect, test } from "bun:test"
import { createView, ensureAgent } from "../src/core/actions/organize.ts"
import { updateIssues } from "../src/core/actions/issues.ts"
import { currentCycle, findIssue, findTeam, firstStatus, issueKey, statusOf } from "../src/core/model.ts"
import { DEFAULT_DISPLAY, NO_FILTER } from "../src/core/query.ts"
import type { Display, Issue } from "../src/core/schema.ts"
import { toDate } from "../src/core/util.ts"
import type { Workspace } from "../src/core/workspace.ts"
import type { Route } from "../src/tui/state.ts"
import { SAMPLE_NOW, openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness
afterEach(() => app.close())

const navigation = (ws: Workspace) => ({ name: "issues", teamId: ws.all("teams")[0]!.id, tab: "active" }) as const
const open = async (options: HarnessOptions = {}) => {
  app = await openApp({ start: navigation, ...options })
  return app
}
/** The issue on the row that has the cursor. */
const current = (): Issue => {
  const row = app
    .frame()
    .split("\n")
    .find((line) => /▸[A-Z]+-\d+/.test(line))
  if (!row) throw new Error(`No cursor on screen:\n${app.frame()}`)
  return findIssue(app.ws, /▸([A-Z]+-\d+)/.exec(row)![1]!)!
}
const status = (issue: Issue) => statusOf(app.ws, app.ws.get("issues", issue.id)!).name

describe("getting around", () => {
  test("every g sequence opens its place, and escape goes back", async () => {
    await open()
    const places = {
      i: "inbox",
      m: "mine",
      t: "triage",
      a: "issues",
      c: "cycle",
      p: "projects",
      r: "roadmap",
      n: "initiatives",
      v: "views",
      d: "documents",
      s: "insights",
      x: "archive",
      ",": "settings",
    }
    for (const [key, name] of Object.entries(places)) {
      await app.press("g", key)
      expect([key, app.ui.route.name]).toEqual([key, name])
    }
    const depth = app.ui.get().stack.length
    await app.run(() => app.ui.go({ name: "mine", tab: "created" }))
    await app.press("escape")
    expect(app.ui.get().stack).toHaveLength(depth)
  })

  test("a pending g shows what can follow, and escape cancels it", async () => {
    await open()
    await app.press("g")
    expect(
      app
        .frame()
        .split("\n")
        .findLast((line) => line.trim()),
    ).toContain("Inbox")
    await app.press("escape", "i")
    expect(app.ui.route.name).toBe("issues")
  })

  test("the sidebar can be used with the keyboard", async () => {
    await open()
    const { teamId } = app.ui.route as Extract<Route, { name: "issues" }>
    // The keyboard enters at the current screen, and the cycle is below it.
    await app.press("b", "j", "return")
    expect(app.ui.route).toEqual({ name: "cycle", cycleId: currentCycle(app.ws, teamId, toDate(SAMPLE_NOW))!.id })
    await app.press("j")
    expect(app.ui.get().sidebarFocus).toBe(false)
  })
})

test("the command palette finds a section of the settings by what it can do", async () => {
  await open()
  await app.press("ctrl+k")
  await app.type("new team")
  await app.press("return")
  expect(app.ui.route).toEqual({ name: "settings", section: "teams" })
})

test("the keyboard help names the key that switches tabs", async () => {
  await open({ height: 60 })
  await app.press("?")
  expect(app.frame()).toMatch(/Next tab +tab/)
})

describe("changing issues", () => {
  test("a status chosen by typing moves the issue, the cursor follows it, and z brings it back", async () => {
    await open()
    const issue = current()
    const before = status(issue)
    await app.press("s")
    await app.type("done")
    await app.press("return")
    expect(status(issue)).toBe("Done")
    expect(current().id).toBe(issue.id)
    expect(app.frame()).toContain(`Moved ${issueKey(app.ws, issue)} to Done`)
    await app.press("z")
    expect(status(issue)).toBe(before)
  })

  test("typing in a dialog does not trigger shortcuts", async () => {
    await open()
    const { version } = app.ws
    await app.press("ctrl+k")
    await app.type("zmxs")
    await app.press("escape")
    expect(app.ws.version).toBe(version)
    expect(app.ui.get().overlays).toHaveLength(0)
  })

  test("a change applies to every selected issue as one step", async () => {
    await open()
    const first = current()
    await app.press("x", "j")
    const second = current()
    await app.press("x", "p")
    await app.type("low")
    await app.press("return")
    const priorities = () => [first, second].map((issue) => app.ws.get("issues", issue.id)!.priority)
    expect(priorities()).toEqual([4, 4])
    await app.press("z")
    expect(priorities()).toEqual([first.priority, second.priority])
  })
})

test("in a multi menu, tab then enter keeps the choice, and typing after tab adds another", async () => {
  await open()
  const issue = current()
  const labels = () => app.ws.get("issues", issue.id)!.labelIds.map((id) => app.ws.get("labels", id)!.name)
  const before = labels()
  await app.press("l")
  await app.type("good first")
  await app.press("tab", "return")
  expect(labels()).toEqual([...before, "Good first issue"])
  await app.press("l")
  await app.type("good first")
  await app.press("tab")
  await app.type("performance")
  await app.press("return")
  expect(app.ui.get().overlays).toHaveLength(0)
  expect(labels()).toEqual([...before, "Performance"])
})

test("in a multi menu, enter after a click keeps the choice", async () => {
  await open()
  const issue = current()
  await app.press("l")
  const lines = app.frame().split("\n")
  const y = lines.findIndex((line) => line.includes("Performance"))
  await app.click(lines[y]!.indexOf("Performance"), y)
  await app.press("return")
  expect(app.ui.get().overlays).toHaveLength(0)
  const names = app.ws.get("issues", issue.id)!.labelIds.map((id) => app.ws.get("labels", id)!.name)
  expect(names).toContain("Performance")
})

test("an issue is set to repeat, and finishing it announces the next one", async () => {
  await open()
  const issue = current()
  await app.press("shift+d")
  await app.type("3 weeks")
  await app.press("return")
  expect(app.frame()).toContain(`Set ${issueKey(app.ws, issue)} to repeat every 3 weeks`)
  expect(app.frame()).toContain("↻")
  await app.press("s")
  await app.type("done")
  await app.press("return")
  const next = app.ws.all("issues").find((entry) => entry.title === issue.title && entry.id !== issue.id)!
  expect(app.frame()).toContain(`${issueKey(app.ws, next)} is next, due Jan 13`)
  await app.press("z")
  expect(app.ws.get("issues", next.id)).toBeUndefined()
  expect(app.ws.get("issues", issue.id)!.repeat).toBe("3w")
})

describe("filters and layouts", () => {
  test("a typed value becomes a filter, and shift+f clears it", async () => {
    await open()
    await app.press("f")
    await app.type("urgent")
    await app.press("return")
    expect(app.frame()).toContain("Priority is Urgent")
    expect(current().priority).toBe(1)
    await app.press("shift+f")
    expect(app.frame()).not.toContain("Priority is")
  })

  test("a listed date is found by a part of its name, and stays relative to the day", async () => {
    await open()
    await app.press("f")
    await app.type("due")
    await app.press("return")
    await app.type("2 week")
    await app.press("return")
    expect(app.frame()).toContain("before in 2 weeks")
    await app.press("d")
    await app.type("end of")
    await app.press("return")
    expect(app.ws.get("issues", current().id)!.dueDate).toBe("2026-12-25")
  })

  test("typing current finds the current cycle", async () => {
    await open()
    const { id, teamId } = current()
    await app.press("shift+c")
    await app.type("current")
    await app.press("return")
    const cycle = currentCycle(app.ws, teamId, toDate(SAMPLE_NOW))!
    expect(app.ws.get("issues", id)!.cycleId).toBe(cycle.id)
  })

  test("on the board, shift+right moves a card to the next column", async () => {
    await open()
    await app.press("shift+v")
    expect(app.frame()).toContain("In progress")
    const column = app.ws
      .all("issues")
      .filter((issue) => issue.teamId === app.ws.all("teams")[0]!.id && status(issue) === "In review")
    await app.press("shift+right")
    expect(column.filter((issue) => status(issue) === "In progress")).toHaveLength(1)
  })

  test("moving a repeating card to the last column announces the next issue", async () => {
    await open()
    await app.press("shift+v", "right", "right")
    const issue = app.ws.get(
      "issues",
      (app.ui.memory.get(`issues.${app.ws.all("teams")[0]!.id}.active.cursor`) as string).split("/")[1],
    )!
    await app.run(() => updateIssues(app.ws, [issue.id], { repeat: "1w" }))
    await app.press("shift+right")
    expect(status(issue)).toBe("Done")
    expect(app.frame()).toMatch(new RegExp(`Moved ${issueKey(app.ws, issue)} to Done. NAV-\\d+ is next`))
  })

  test("collapsing a group hides its issues until it is opened again", async () => {
    await open()
    const issue = current()
    await app.press("left")
    expect(app.frame()).not.toContain(issue.title.slice(0, 30))
    await app.press("return")
    expect(app.frame()).toContain(issue.title.slice(0, 30))
  })
})

test("a change by an agent appears with a message, and the row lights up and fades", async () => {
  await open({ motion: true })
  const { ws } = app
  const issue = current()
  let agentId = ""
  let label = ""
  await app.run(() => {
    // Makes the change as the agent, then reports it the way a commit from another process arrives.
    agentId = ensureAgent(ws, "Harbor Bot").id
    const stop = ws.subscribe((commit) => (label = commit.label))
    updateIssues(ws, [issue.id], { statusId: firstStatus(ws, issue.teamId, "completed")!.id })
    stop()
    const change = { table: "issues", id: issue.id, before: issue, after: ws.get("issues", issue.id)! } as const
    app.ui.observe({ label, actorId: agentId, at: app.now(), changes: [change], undoable: false, origin: "external" })
  })
  await app.advance(300)
  expect(app.frame()).toContain(`Harbor Bot: ${label}`)
  const background = () => {
    const text = (line: { spans: { text: string }[] }) => line.spans.map((span) => span.text).join("")
    return app
      .capture()
      .lines.find((line) => text(line).includes(`▸${issueKey(ws, issue)}`))!
      .spans.at(-1)!
      .bg.toInts()
      .join()
  }
  const lit = background()
  await app.advance(2000, 100)
  expect(background()).not.toBe(lit)
})

test("screens fit from a small terminal to a very wide one", async () => {
  await open({ width: 60, height: 16 })
  for (const [width, height] of [
    [60, 16],
    [80, 24],
    [120, 30],
    [240, 70],
  ] as const) {
    await app.resize(width, height)
    const lines = app.frame().split("\n")
    expect(lines.some((line) => line.includes("In progress"))).toBe(true)
    expect(current().title.length).toBeGreaterThan(0)
  }
})

test("every symbol around a list is one cell wide, so that no terminal shifts the row", async () => {
  await open()
  for (const row of [app.frame().split("\n")[1]!, (await app.press("g", "v"), app.frame())])
    expect([...row].filter((char) => Bun.stringWidth(char) > 1)).toEqual([])
})

describe("order and undo", () => {
  test("after an undo, no message still offers to undo that change", async () => {
    await open()
    await app.press("m")
    expect(app.frame()).toContain("z undo")
    await app.press("z")
    expect(app.frame()).toContain("Undid: ")
    expect(app.frame()).not.toContain("z undo")
  })

  test("alt with the arrows moves an issue on the screen, also in a reversed order", async () => {
    await open({
      start: (ws) => {
        const display = { ...DEFAULT_DISPLAY, groupBy: "none", orderBy: "manual", descending: true } as const

        const view = createView(ws, { name: "Reversed", teamId: null, filter: NO_FILTER, display })
        return { name: "view", viewId: view.id }
      },
    })
    const keys = () => [...app.frame().matchAll(/[▸ ]([A-Z]{3}-\d+) /g)].map((match) => match[1]!)
    await app.press("j")
    const [first, second, third] = keys()
    await app.press("alt+up")
    expect(keys().slice(0, 3)).toEqual([second!, first!, third!])
    await app.press("alt+down")
    expect(keys().slice(0, 3)).toEqual([first!, second!, third!])
  })

  test("the same error again does not pile up", async () => {
    await open()
    await app.press("shift+l", "ctrl+s", "ctrl+s")
    expect(app.frame().split("A link starts with")).toHaveLength(2)
  })

  test("undo says why it cannot bring back what somebody else changed since", async () => {
    await open()
    const issue = current()
    await app.run(() => updateIssues(app.ws, [issue.id], { title: "Renamed" }))
    await app.run(() =>
      app.ws.transact("Synced", () => app.ws.update("issues", issue.id, { title: "Theirs" }), { undoable: false }),
    )
    await app.press("z")
    expect(app.frame()).toContain("Cannot undo")
    expect(app.ws.get("issues", issue.id)!.title).toBe("Theirs")
  })
})

/** Opens a saved view of all teams with this display. */
const openView = async (display: Partial<Display>, teamKey?: string) => {
  await open({
    start: (ws) => {
      const teamId = teamKey ? findTeam(ws, teamKey)!.id : null
      const all = { name: "Test view", teamId, filter: NO_FILTER, display: { ...DEFAULT_DISPLAY, ...display } }
      return { name: "view", viewId: createView(ws, all).id }
    },
  })
}
/** The keys of the issues in the list, from top to bottom. */
const listed = () =>
  app
    .frame()
    .split("\n")
    .slice(2)
    .flatMap((line) => /^.{27,31}?([A-Z]{3}-\d+)/.exec(line)?.[1] ?? [])

describe("the cursor", () => {
  test("goes to the next issue when its issue was deleted on the issue page", async () => {
    await open()
    await app.press("j", "j", "j", "j", "j")
    const next = current()
    await app.press("k")
    const last = current()
    await app.press("return", "delete", "escape")
    expect(app.ws.get("issues", last.id)!.deletedAt).not.toBeNull()
    expect(current().id).toBe(next.id)
  })

  test("g g and G stop at the first and the last issue and not at a heading", async () => {
    await open()
    const first = current()
    await app.press("G")
    const last = current()
    expect(last.id).not.toBe(first.id)
    await app.press("g", "g")
    expect(current().id).toBe(first.id)
  })

  test("walks a board through its columns, also when the list has groups inside groups", async () => {
    await openView({ subGroupBy: "assignee", layout: "board" }, "NAV")
    const cursor = () => {
      const key = [...app.ui.memory].find(([name]) => name.endsWith(".cursor"))![1] as string
      return app.ws.get("issues", key.slice(key.lastIndexOf("/") + 1))!
    }
    const columns = [status(cursor())]
    for (let i = 0; i < 3; i++) {
      await app.press("right")
      columns.push(status(cursor()))
    }
    expect(columns).toEqual(["In review", "In progress", "Ready", "Backlog"])
  })
})

test("left folds the group inside first and then the one around it", async () => {
  await openView({ subGroupBy: "assignee" }, "NAV")
  const folded = () =>
    app
      .frame()
      .split("\n")
      .flatMap((line) => /^ +▸ \S+ (.+?)  \d/.exec(line.slice(27))?.[1] ?? [])
  await app.press("left")
  expect(folded()).toEqual(["Robin Vale"])
  await app.press("left")
  expect(folded()).toEqual(["In review"])
})

test("alt+up moves an issue to the top, also in a reversed list", async () => {
  for (const descending of [false, true]) {
    await openView({ groupBy: "none", orderBy: "manual", descending }, "NAV")
    await app.press("j", "j")
    const issue = current()
    const before = listed()
    await app.press("alt+up", "alt+up")
    expect(listed()).toEqual([issueKey(app.ws, issue), before[0]!, before[1]!, ...before.slice(3)])
    if (!descending) await app.close()
  }
})

test("words to find narrow down a filter that matches any condition", async () => {
  await open({ start: () => ({ name: "mine", tab: "assigned" }) })
  const choose = async (text: string) => {
    await app.press("f")
    await app.type(text)
    await app.press("return")
  }
  await choose("urgent")
  await choose("bug")
  await choose("match any")
  expect(app.frame()).toContain("Urgent ✗  or  Label")
  const shown = () => Number(/(\d+) of \d+ · by/.exec(app.frame())![1])
  const before = shown()
  await app.press("ctrl+f")
  await app.type("the")
  await app.press("return")
  expect(shown()).toBeLessThanOrEqual(before)
})

test("a view saved from my issues shows my issues", async () => {
  await open({ start: () => ({ name: "mine", tab: "assigned" }) })
  const shown = listed()
  await app.press("ctrl+s")
  await app.type("Mine")
  await app.press("return")
  expect(app.ui.route.name).toBe("view")
  expect(listed()).toEqual(shown)
})

test("space shows the preview next to a list with little room, or below it", async () => {
  await open({ width: 120, height: 36 })
  await app.press("space")
  expect(app.frame()).toContain("updated ")
  await app.resize(80, 24)
  expect(app.frame()).toContain("updated ")
})

test("the bar counts the selected issues, also when their group is folded", async () => {
  await open()
  await app.press("x", "j", "x")
  expect(app.frame()).toContain("2 selected")
  await app.press("left")
  expect(app.frame()).toContain("2 selected")
  await app.press("escape")
  expect(app.frame()).not.toContain("selected")
})

test("a move that a board cannot make says so", async () => {
  await openView({ groupBy: "label", layout: "board" }, "NAV")
  const { version } = app.ws
  await app.press("shift+right")
  expect(app.ws.version).toBe(version)
  expect(app.frame()).toContain("cannot move to")
})
