// The form for a new issue, driven with key presses against the sample workspace.

import { afterEach, describe, expect, test } from "bun:test"
import { saveDraft } from "../src/core/actions/organize.ts"
import { cycleName, findTeam, issueKey, issueLabels, nextCycle, statusOf } from "../src/core/model.ts"
import { DEFAULT_DISPLAY } from "../src/core/query.ts"
import type { Issue } from "../src/core/schema.ts"
import { toDate } from "../src/core/util.ts"
import type { Workspace } from "../src/core/workspace.ts"
import { openApp, SAMPLE_NOW, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness
afterEach(() => app.close())

const TODAY = toDate(SAMPLE_NOW)
const open = async (options: HarnessOptions = {}) => {
  app = await openApp({
    start: (ws: Workspace) => ({ name: "issues", teamId: findTeam(ws, "NAV")!.id, tab: "active" }),
    ...options,
  })
}
/** Presses a key that opens a menu, and chooses what the typed text finds. */
const choose = async (key: string, text: string) => {
  await app.press(key)
  await app.type(text)
  await app.press("return")
}
const send = (bytes: string) => app.run(() => void app.renderer.stdin.emit("data", Buffer.from(bytes)))
const created = (title: string): Issue => {
  const issue = app.ws.all("issues").find((entry) => entry.title === title)
  if (!issue) throw new Error(`No issue "${title}". The screen:\n${app.frame()}`)
  return issue
}
const formIsOpen = () => app.ui.get().overlays.length > 0
const removeDrafts = () =>
  app.run(() =>
    app.ws.transact("Removed drafts", () => {
      for (const draft of app.ws.all("drafts")) app.ws.remove("drafts", draft.id)
    }),
  )

describe("creating an issue", () => {
  test("a title is enough, and undo takes the issue back", async () => {
    await open()
    const team = findTeam(app.ws, "NAV")!
    await app.press("c")
    await app.type("Plot the tide on the chart")
    await app.press("ctrl+s")
    const issue = created("Plot the tide on the chart")
    expect([issue.teamId, issue.number, issue.description]).toEqual([team.id, team.nextNumber, ""])
    expect(formIsOpen()).toBe(false)
    expect(app.frame()).toContain(`Created ${issueKey(app.ws, issue)}  z undo`)
    await app.press("z")
    expect(app.ws.get("issues", issue.id)).toBeUndefined()
    await app.press("return")
    expect(app.ui.route.name).toBe("issue")
  })

  test("alt keys set properties while the title keeps the focus", async () => {
    await open()
    await app.press("c")
    await app.type("Quieter ")
    await choose("alt+s", "progress")
    await choose("alt+p", "high")
    await choose("alt+a", "hana")
    await choose("alt+l", "bug")
    await choose("alt+e", "3 points")
    await choose("alt+d", "2026-12-31")
    await choose("alt+j", "ensemble")
    await app.type("alarm")
    expect(app.frame()).toContain("p ▊ High")
    await app.press("ctrl+s")
    const issue = created("Quieter alarm")
    expect(statusOf(app.ws, issue).name).toBe("In progress")
    expect(app.ws.get("users", issue.assigneeId)?.handle).toBe("hana")
    expect(issueLabels(app.ws, issue).map((label) => label.name)).toEqual(["Bug"])
    expect([issue.priority, issue.estimate, issue.dueDate]).toEqual([2, 3, "2026-12-31"])
    expect(app.ws.get("projects", issue.projectId)?.name).toBe("Ensemble forecasts")
  })

  test("a list gives a new issue the group at the cursor, but not a status that means started work", async () => {
    await open()
    expect(app.frame()).toMatch(/In review +\d+ [^\n]*\n[^\n]*▸/)
    await app.press("c")
    await app.type("From a list")
    await app.press("ctrl+s")
    expect(statusOf(app.ws, created("From a list")).name).toBe("Ready")
    await app.press("g", "b", "c")
    await app.type("From the backlog")
    await app.press("ctrl+s")
    expect(statusOf(app.ws, created("From the backlog")).name).toBe("Backlog")
    await app.press("g", "a")
    await app.press("shift+v")
    await app.press("right", "c")
    await app.type("From a board")
    await app.press("ctrl+s")
    expect(statusOf(app.ws, created("From a board")).category).toBe("started")
  })

  test("a new issue stays in the backlog, however the backlog is grouped", async () => {
    await open()
    await app.press("g", "b")
    const id = `issues.${app.ws.all("teams")[0]!.id}.backlog.display`
    await app.run(() => app.ui.memory.set(id, { ...DEFAULT_DISPLAY, groupBy: "assignee" }))
    await app.press("j", "k", "c")
    await app.type("From the backlog")
    await app.press("ctrl+s")
    expect(statusOf(app.ws, created("From the backlog")).name).toBe("Backlog")
  })

  test("a list with two levels of groups gives a new issue the values of both", async () => {
    await open()
    const id = `issues.${app.ws.all("teams")[0]!.id}.active`
    await app.run(() =>
      app.ui.memory.set(`${id}.display`, { ...DEFAULT_DISPLAY, groupBy: "priority", subGroupBy: "assignee" }),
    )
    await app.press("j", "k")
    const cursor = app.ws.get("issues", (app.ui.memory.get(`${id}.cursor`) as string).split("/").at(-1))!
    await app.press("c")
    await app.type("From a group")
    await app.press("ctrl+s")
    const { priority, assigneeId } = created("From a group")
    expect([priority, assigneeId]).toEqual([cursor.priority, cursor.assigneeId])
    expect(cursor.assigneeId).not.toBeNull()
  })

  test("a copy does not join a cycle that has ended", async () => {
    await open()
    const original = app.ws.all("issues").find((issue) => app.ws.get("cycles", issue.cycleId)?.completedAt)!
    await app.run(() => app.ui.go({ name: "issue", issueId: original.id }))
    await app.press("ctrl+k")
    await app.type("make a copy")
    await app.press("return", "ctrl+s")
    expect(app.ws.all("issues").at(-1)).toMatchObject({ title: original.title, cycleId: null })
  })

  test("a copy starts with the fields of the issue, and closing it untouched leaves nothing behind", async () => {
    await open()
    const original = app.ws.all("issues").find((issue) => issue.title.startsWith("Settle the file format"))!
    const count = () => [app.ws.all("issues").length, app.ws.all("drafts").length]
    const before = count()
    const copy = async () => {
      await app.press("ctrl+k")
      await app.type("make a copy")
      await app.press("return")
    }
    await copy()
    await app.press("escape")
    expect(count()).toEqual(before)
    await copy()
    await app.type(", again")
    await app.press("ctrl+s")
    const issue = created(`${original.title}, again`)
    const { description, priority, projectId, labelIds, estimate, assigneeId } = original
    expect(issue).toMatchObject({ description, priority, projectId, labelIds, estimate, assigneeId, startedAt: null })
  })

  test("the remaining alt keys open their menus", async () => {
    await open()
    await app.press("c")
    for (const [key, title] of Object.entries({
      "alt+t": "Team",
      "alt+c": "Cycle",
      "alt+shift+m": "Milestone",
      "alt+u": "Parent issue",
    })) {
      await app.press(key)
      expect(app.ui.get().overlays).toHaveLength(2)
      expect(app.frame()).toContain(`│ ${title} `)
      await app.press("escape")
    }
    // Older terminals send alt+shift+p as the start of a control string, so only the newer encoding can arrive.
    await send("\x1b[112;4u")
    expect(app.frame()).toContain("│ Project ")
    await app.press("escape")
    expect(app.ui.get().overlays).toHaveLength(1)
  })

  test("tab walks to the chips, where return opens a menu and delete clears it", async () => {
    await open()
    await app.press("c")
    await app.type("Walk")
    await app.press("return")
    await app.type("Some detail")
    await app.press("tab", "tab", "return")
    await app.type("urgent")
    await app.press("return")
    expect(app.frame()).toContain("Urgent")
    await app.press("delete", "shift+tab", "shift+tab")
    await app.type(" more")
    await app.press("ctrl+s")
    const issue = created("Walk")
    expect([issue.description, issue.priority]).toEqual(["Some detail more", 0])
  })

  test("tab in a menu adds several labels and shows them checked", async () => {
    await open()
    await app.press("c")
    await app.type("Two labels")
    await app.press("alt+l")
    await app.type("bug")
    await app.press("tab")
    expect(app.frame()).toMatch(/Bug +✓/)
    await app.type("customer")
    await app.press("tab", "escape", "ctrl+s")
    expect(issueLabels(app.ws, created("Two labels")).map((label) => label.name)).toEqual(["Bug", "Customer"])
  })

  test("an empty title keeps the form and its text", async () => {
    await open()
    await app.press("c", "tab")
    await app.type("Only a description")
    const before = app.ws.all("issues").length
    await app.press("ctrl+s")
    expect(app.ws.all("issues")).toHaveLength(before)
    expect(app.frame()).toContain("An issue needs a title")
    expect(app.frame()).toContain("Only a description")
    await app.type("Now with a title")
    expect(app.frame()).not.toContain("An issue needs a title")
    await app.press("ctrl+s")
    expect(created("Now with a title").description).toBe("Only a description")
  })

  test("create more keeps the properties and empties the text", async () => {
    await open()
    await app.press("c", "alt+m")
    await choose("alt+p", "urgent")
    await app.type("First")
    await app.press("tab")
    await app.type("Only for the first")
    await app.press("ctrl+s")
    expect(formIsOpen()).toBe(true)
    await app.type("Second")
    await app.press("alt+m", "ctrl+s")
    expect(formIsOpen()).toBe(false)
    expect([created("First").priority, created("Second").priority]).toEqual([1, 1])
    expect([created("First").description, created("Second").description]).toEqual(["Only for the first", ""])
  })
})

describe("teams and templates", () => {
  test("another team keeps the status type and shared labels, and drops the cycle and team labels", async () => {
    await open()
    const cycle = nextCycle(app.ws, findTeam(app.ws, "NAV")!.id, TODAY)!
    await app.press("c")
    await app.type("Moves over")
    await choose("alt+s", "progress")
    await choose("alt+c", cycleName(cycle))
    await choose("alt+l", "bug")
    const own = app.ws.all("labels").find((label) => label.teamId === cycle.teamId)!
    await choose("alt+l", own.name)
    expect(app.frame()).toContain(own.name)
    expect(app.frame()).toContain(`◔ ${cycleName(cycle)}`)
    await choose("alt+t", "apps")
    await app.press("ctrl+s")
    const issue = created("Moves over")
    expect([app.ws.get("teams", issue.teamId)!.key, issue.cycleId]).toEqual(["APP", null])
    expect([statusOf(app.ws, issue).teamId, statusOf(app.ws, issue).category]).toEqual([issue.teamId, "started"])
    expect(issueLabels(app.ws, issue).map((label) => label.name)).toEqual(["Bug"])
  })

  test("a template fills the form, and asks before it replaces written text", async () => {
    await open({ start: (ws) => ({ name: "issues", teamId: findTeam(ws, "APP")!.id, tab: "active" }) })
    const template = app.ws.all("templates").find((entry) => entry.name === "Bug report")!
    await app.press("c")
    await choose("ctrl+t", "bug report")
    expect(app.ui.get().overlays).toHaveLength(1)
    expect(app.frame()).toContain("What goes wrong, in one sentence")
    await app.press("tab")
    await app.type("Mine. ")
    await choose("ctrl+t", "bug report")
    expect(app.frame()).toContain("Use the template Bug report?")
    await app.press("escape", "shift+tab")
    await app.type("From a template")
    await app.press("ctrl+s")
    const issue = created("From a template")
    expect(issue.description).toContain(template.fields.description)
    expect(issue.description).toContain("Mine. ")
    expect([issue.priority, issue.labelIds]).toEqual([3, template.fields.labelIds])
  })
})

describe("drafts", () => {
  test("a template that nobody changed is not saved, and another one takes its place", async () => {
    await open({ start: (ws) => ({ name: "issues", teamId: findTeam(ws, "HUB")!.id, tab: "active" }) })
    await removeDrafts()
    const first = app.ws.all("templates").find((entry) => entry.name === "Hardware failure")!
    const fields = { ...first.fields, title: "", description: "What is it for?", priority: 0, labelIds: [] } as const
    await app.run(() =>
      app.ws.transact("Added a template", () =>
        app.ws.insert("templates", {
          ...first,
          id: "tpl_second",
          name: "New part",
          fields: { ...fields, labelIds: [] },
        }),
      ),
    )
    await app.press("c")
    await choose("ctrl+t", "hardware")
    expect(app.frame()).toContain("Hub failed:")
    await choose("ctrl+t", "new part")
    expect(app.ui.get().overlays).toHaveLength(1)
    for (const text of ["What is it for?", "What needs to happen?", "p Priority", "l Labels"])
      expect(app.frame()).toContain(text)
    await app.press("escape")
    expect(formIsOpen()).toBe(false)
    expect(app.ws.all("drafts")).toHaveLength(0)
  })

  test("escape saves a draft, ctrl+o brings it back, and creating the issue deletes it", async () => {
    await open()
    await removeDrafts()
    await app.press("c")
    expect(app.frame()).not.toContain("draft")
    await app.type("Half an idea")
    await app.press("tab")
    await app.type("With details")
    await choose("alt+p", "low")
    await app.press("escape")
    expect(formIsOpen()).toBe(false)
    expect(app.frame()).toContain("Saved as a draft")
    expect(app.ws.all("drafts")).toHaveLength(1)

    await app.press("c")
    expect(app.frame()).toContain("1 draft")
    await app.press("ctrl+o", "return")
    expect(app.frame()).toContain("With details")
    await app.type(", now whole")
    await app.press("ctrl+s")
    const issue = created("Half an idea, now whole")
    expect([issue.description, issue.priority]).toEqual(["With details", 4])
    expect(app.ws.all("drafts")).toHaveLength(0)
    await app.press("z")
    expect(app.ws.all("drafts")).toHaveLength(1)
  })

  test("opening a draft first keeps the text that is already in the form", async () => {
    await open()
    await app.press("c")
    await app.type("Written before")
    await app.press("ctrl+o", "return")
    expect(app.frame()).toContain("Tell the skipper when a new forecast changes the plan")
    expect(app.ws.all("drafts").map((draft) => draft.fields.title)).toContain("Written before")
  })

  test("the newest draft comes first, and leaving it as it was saves nothing", async () => {
    await open()
    const fields = app.ws.all("drafts")[0]!.fields
    await app.run(() =>
      saveDraft(app.ws, { teamId: findTeam(app.ws, "NAV")!.id, fields: { ...fields, title: "Newer" } }),
    )
    const before = app.ws.all("drafts")
    await app.press("c", "ctrl+o", "return")
    expect(app.frame()).toContain("│ Newer ")
    await app.press("escape")
    expect(formIsOpen()).toBe(false)
    expect(app.frame()).not.toContain("Saved as a draft")
    expect(app.ws.all("drafts")).toHaveLength(before.length)
  })

  test("an empty form just closes", async () => {
    await open()
    const before = app.ws.all("drafts")
    await app.press("c", "escape")
    expect(formIsOpen()).toBe(false)
    expect(app.ws.all("drafts")).toEqual(before)
  })
})

describe("text", () => {
  test("a pasted text fills the title with its first line and the description with the rest", async () => {
    await open()
    await app.press("c")
    await app.type("Log: ")
    await send("\x1b[200~Hub restarts at sea\r\n\r\nSeen twice.\r\n- once at night\r\n\x1b[201~")
    await app.press("ctrl+s")
    expect(created("Log: Hub restarts at sea").description).toBe("Seen twice.\n- once at night")
  })

  test("tab completes a mention in the description, found by handle or name", async () => {
    await open()
    await app.press("c")
    await app.type("Ask around")
    await app.press("tab")
    await app.type("Ask @Han")
    await app.press("tab")
    await app.type("today")
    await app.press("ctrl+s")
    expect(created("Ask around").description).toBe("Ask @hana today")
  })

  test("the command palette offers the commands of the form", async () => {
    await open()
    await app.press("c")
    await app.type("From the palette")
    await choose("ctrl+k", "choose the priority")
    await app.type("low")
    await app.press("return", "ctrl+s")
    expect(created("From the palette").priority).toBe(4)
  })

  test("the description can be written in another editor", async () => {
    await open()
    await app.press("c")
    await app.type("Outside")
    await app.press("ctrl+e", "ctrl+s")
    expect(created("Outside").description).toContain("Edited outside")
  })

  test("clicks open menus and create the issue", async () => {
    await open()
    await app.press("c")
    await app.type("Clicked")
    const click = async (text: string) => {
      const lines = app.frame().split("\n")
      const y = lines.findIndex((line) => line.includes(text))
      await app.click(lines[y]!.indexOf(text) + 1, y)
    }
    await click("p Priority")
    await app.type("urgent")
    await app.press("return")
    await click("Create issue")
    expect(created("Clicked").priority).toBe(1)
  })
})

describe("the label menu of existing issues", () => {
  test("a label created with tab is listed and checked at once", async () => {
    await open()
    await app.press("l")
    await app.type("brand new")
    await app.press("tab")
    await app.type("brand new")
    expect(app.frame()).toMatch(/• brand new +✓/)
  })
})
