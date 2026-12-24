// Drives the inbox and the triage with key presses against the sample workspace.

import { afterEach, describe, expect, test } from "bun:test"
import { snoozedNotifications } from "../src/core/actions/organize.ts"
import { defaultStatus, findIssue, issueKey, liveIssues, statusOf } from "../src/core/model.ts"
import type { Issue, Notification } from "../src/core/schema.ts"
import { HOUR } from "../src/core/util.ts"
import { openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness
afterEach(() => app.close())

/** Opens a screen without the sidebar, so that the only cursor on screen belongs to the list. */
async function open(name: "inbox" | "triage", options: HarnessOptions = {}) {
  app = await openApp({
    start: (ws) => (name === "inbox" ? { name } : { name, teamId: ws.all("teams")[0]!.id }),
    ...options,
  })
  if ((options.width ?? 140) >= 96) await app.press("ctrl+b")
}

const lines = () => app.frame().split("\n")
const issueOnRow = (row: number): Issue => findIssue(app.ws, /[A-Z]+-\d+/.exec(lines()[row]!.slice(0, 40))![0])!
const cursorRow = () => {
  const row = lines().findIndex((line) => /^.▸/.test(line))
  if (row < 0) throw new Error(`No cursor on screen:\n${app.frame()}`)
  return row
}
/** The notification with the cursor, found by the issue on its second row. */
const notification = (): Notification => {
  const { id } = issueOnRow(cursorRow() + 1)
  return app.ws.all("notifications").find((item) => item.issueId === id && item.archivedAt === null)!
}
const row = (item: Notification) => app.ws.get("notifications", item.id)!
const tabs = () => /Unread (\d+)\s+All (\d+)\s+Snoozed (\d+)/.exec(app.frame())!.slice(1).map(Number)

describe("inbox", () => {
  test("says what happened in plain words for every kind in the sample", async () => {
    await open("inbox", { height: 60 })
    await app.press("tab")
    const words = {
      assigned: "Mateo assigned you",
      blocked: "NAV-282 blocks this",
      commented: "Priya commented",
      mentioned: "Lucia mentioned you",
      pr: "Pull request #891 was merged",
      project_update: "Lucia posted an update: on track",
      reaction: "Priya reacted with",
      status: "Yuna moved this to Done",
      unblocked: "OPS-254 no longer blocks this",
    }
    for (const text of Object.values(words)) expect(app.frame()).toContain(text)
    const kinds = new Set<string>(app.ws.all("notifications").map((item) => item.kind))
    expect([...kinds].toSorted()).toEqual(Object.keys(words))
    for (const day of ["Today", "Yesterday", "This week", "Earlier"]) expect(app.frame()).toContain(`${day} ─`)
  })

  test("staying on a notification reads it, and passing it does not", async () => {
    await open("inbox")
    const first = notification()
    await app.press("j")
    const second = notification()
    await app.advance(600)
    await app.press("j")
    await app.press("k")
    await app.advance(600)
    expect([row(first).readAt, row(second).readAt]).toEqual([null, null])
    await app.advance(600)
    expect(row(first).readAt).toBeNull()
    expect(row(second).readAt).not.toBeNull()
    // It keeps its place in the unread list while the user is here.
    expect(notification().id).toBe(second.id)
    await app.press("u")
    expect(row(second).readAt).toBeNull()
  })

  test("return opens the issue and reads the notification", async () => {
    await open("inbox")
    const first = notification()
    await app.press("return")
    expect(app.ui.route).toEqual({ name: "issue", issueId: first.issueId! })
    expect(row(first).readAt).not.toBeNull()
    await app.press("escape")
    expect(notification().id).toBe(first.id)
  })

  test("clearing moves to the next one, and z brings it back", async () => {
    await open("inbox")
    const first = notification()
    await app.press("j")
    const second = notification()
    await app.press("k", "e")
    expect(row(first).archivedAt).not.toBeNull()
    expect(notification().id).toBe(second.id)
    await app.press("z")
    expect(row(first)).toEqual(first)
    expect(tabs()).toEqual([7, 16, 0])
  })

  test("shift+u reads everything, and shift+e clears what is read", async () => {
    await open("inbox")
    await app.press("shift+u")
    expect(tabs()).toEqual([0, 16, 0])
    expect(app.frame()).toContain("All caught up")
    await app.press("shift+e")
    expect(tabs()).toEqual([0, 0, 0])
    await app.press("z")
    expect(tabs()).toEqual([0, 16, 0])
  })

  test("a snoozed notification waits in its tab and comes back unread", async () => {
    await open("inbox")
    const first = notification()
    await app.press("h")
    expect(app.frame()).toContain("13:00")
    await app.press("return")
    expect(tabs()).toEqual([6, 15, 1])
    expect(notification().id).not.toBe(first.id)
    await app.press("tab", "tab")
    expect(notification().id).toBe(first.id)
    await app.advance(4 * HOUR, HOUR)
    expect(app.frame()).toContain("Nothing is snoozed")
    expect(tabs()[2]).toBe(0)
    await app.press("tab", "home")
    expect(notification().id).toBe(first.id)
    expect(row(first).readAt).toBeNull()
  })

  test("snoozing takes a typed date and starts at 9:00", async () => {
    await open("inbox")
    await app.press("h")
    await app.type("jan 12")
    await app.press("return")
    expect(snoozedNotifications(app.ws, app.now()).map((item) => item.snoozedUntil)).toEqual([
      new Date(2027, 0, 12, 9).getTime(),
    ])
    await app.press("tab", "tab", "u")
    expect(tabs()).toEqual([7, 16, 0])
  })

  test("r answers in the thread of the comment, and an unsent answer is kept", async () => {
    await open("inbox")
    const first = notification()
    await app.press("r")
    await app.type("Fine")
    await app.press("escape", "r")
    await app.type("Agreed. ")
    await app.press("ctrl+s")
    const cause = app.ws.get("comments", first.commentId)!
    const answer = app.ws.all("comments").at(-1)!
    expect(answer).toMatchObject({ authorId: app.ws.me.id, subjectId: first.issueId! })
    expect(answer.parentId).toBe(cause.parentId ?? cause.id)
    expect(answer.body).toContain("Fine")
    expect(answer.body).toContain("Agreed.")
    expect(app.frame()).toContain("You answered:")
  })

  test("an unsent answer can be continued on the page of the issue", async () => {
    await open("inbox")
    const first = notification()
    await app.press("r")
    await app.type("Halfway")
    await app.press("escape")
    expect(app.frame()).toContain("Not saved yet")
    await app.press("return")
    const cause = app.ws.get("comments", first.commentId)!
    const stop = `comment.${cause.parentId ?? cause.id}`
    app.ui.memory.set(`issue.${first.issueId}.stop`, stop)
    await app.press("escape", "return")
    expect(app.frame()).toContain("Halfway")
    await app.press("return", "ctrl+s")
    expect(app.ws.all("comments").at(-1)).toMatchObject({ body: "Halfway", subjectId: first.issueId! })
  })

  test("the preview leaves out the comment that is shown above it", async () => {
    await open("inbox")
    const cause = app.ws.get("comments", notification().commentId)!
    const all = app.ws.where("comments", "subjectId", cause.subjectId)
    expect(all.every((comment) => comment.createdAt <= cause.createdAt)).toBe(true)
    const words = cause.body.slice(0, 20)
    // Once in the list and once as the cause.
    expect(app.frame().split(words)).toHaveLength(3)
    expect(app.frame()).toContain(`Latest of ${all.length - 1} other comments`)
  })

  test("commands of the issue work on the notification's issue", async () => {
    await open("inbox")
    const issue = app.ws.get("issues", notification().issueId)!
    await app.press("p")
    await app.type("low")
    await app.press("return")
    expect(app.ws.get("issues", issue.id)!.priority).toBe(4)
  })
})

describe("triage", () => {
  const current = () => issueOnRow(cursorRow())
  const now = (issue: Issue) => app.ws.get("issues", issue.id)!
  const status = (issue: Issue) => statusOf(app.ws, now(issue)).name
  /** The issue with the cursor and the one after it. */
  const firstTwo = async (): Promise<[Issue, Issue]> => {
    const first = current()
    await app.press("j")
    const second = current()
    await app.press("k")
    return [first, second]
  }

  test("1 accepts into the default status, and z undoes it", async () => {
    await open("triage")
    const [first, second] = await firstTwo()
    await app.press("1")
    expect(status(first)).toBe(defaultStatus(app.ws, first.teamId).name)
    expect(current().id).toBe(second.id)
    expect(app.frame()).toContain(`Accepted ${issueKey(app.ws, first)}`)
    await app.press("z")
    expect(status(first)).toBe("Triage")
  })

  test("2 asks for status, assignee and cycle, and changes nothing before the end", async () => {
    await open("triage")
    const [first, second] = await firstTwo()
    await app.press("2")
    await app.type("backlog")
    await app.press("return")
    await app.type("ines")
    await app.press("return", "escape")
    expect(now(first)).toEqual(first)
    await app.press("2")
    await app.type("backlog")
    await app.press("return")
    await app.type("ines")
    await app.press("return", "down", "return")
    expect(status(first)).toBe("Backlog")
    expect(app.ws.get("users", now(first).assigneeId)!.handle).toBe("ines")
    expect(app.ws.get("cycles", now(first).cycleId)?.teamId).toBe(first.teamId)
    expect(current().id).toBe(second.id)
    await app.press("z")
    expect(now(first).assigneeId).toBe(first.assigneeId)
  })

  test("3 marks a duplicate of the issue that was found", async () => {
    await open("triage")
    const [first, second] = await firstTwo()
    const original = liveIssues(app.ws).find((issue) => issue.teamId === first.teamId && issue.id !== first.id)!
    await app.press("3")
    await app.type(issueKey(app.ws, original))
    await app.press("return")
    expect(status(first)).toBe("Duplicate")
    expect(app.ws.where("relations", "issueId", first.id)).toMatchObject([{ type: "duplicates", otherId: original.id }])
    expect(current().id).toBe(second.id)
  })

  test("4 declines several issues with the same comment as one step", async () => {
    await open("triage")
    const [first, second] = await firstTwo()
    await app.press("x", "j", "x", "4")
    await app.type("Out of scope")
    await app.press("return")
    const reasons = () =>
      [first, second].map((issue) =>
        app.ws.where("comments", "subjectId", issue.id).some(({ body }) => body === "Out of scope"),
      )
    expect([status(first), status(second)]).toEqual(["Canceled", "Canceled"])
    expect(reasons()).toEqual([true, true])
    expect([first.id, second.id]).not.toContain(current().id)
    await app.press("z")
    expect([status(first), status(second)]).toEqual(["Triage", "Triage"])
    expect(reasons()).toEqual([false, false])
  })

  test("5 hides an issue until its time comes", async () => {
    await open("triage")
    const [first, second] = await firstTwo()
    await app.press("5", "return")
    expect(current().id).toBe(second.id)
    expect(app.frame()).toContain("1 snoozed")
    expect(app.frame()).toContain("3 waiting")
    await app.advance(4 * HOUR, HOUR)
    expect(app.frame()).toContain("4 waiting")
    expect(app.frame()).toContain(first.title.slice(0, 30))
  })

  test("suggests open issues with a related title, and nothing for a coincidence", async () => {
    await open("triage")
    expect(app.frame()).not.toContain("Similar open issues")
    await app.press("shift+g")
    expect(current().title).toContain("avoid beam seas")
    expect(app.frame()).toContain("Similar open issues")
    expect(app.frame()).toContain("Explain why a route avoids an area")
  })

  test("an issue can also be accepted on its own page", async () => {
    await open("triage")
    const waiting = current()
    await app.press("return")
    expect(app.ui.route).toEqual({ name: "issue", issueId: waiting.id })
    expect(app.frame()).toContain("Waiting in triage")
    await app.press("1")
    expect(status(waiting)).toBe("Ready")
    expect(app.frame()).not.toContain("Waiting in triage")
    await app.press("1")
    expect(app.ws.undo()!.label).toStartWith("Accepted")
  })

  test("a finished triage says how many were handled today", async () => {
    // History entries carry the real time.
    await open("triage", { now: Date.now() })
    await app.press("ctrl+a", "1")
    expect(app.frame()).toContain("Triage is clear")
    expect(app.frame()).toMatch(/You handled \d+ issues today/)
  })
})

test("both screens fit into 80x24 with only the list, and return opens the issue", async () => {
  await open("inbox", { width: 80, height: 24 })
  const { issueId } = notification()
  await app.advance(1500)
  expect(row(notification()).readAt).toBeNull()
  await app.press("return")
  expect(app.ui.route).toEqual({ name: "issue", issueId: issueId! })
  await app.press("g", "t")
  for (const name of ["Accept", "Accept…", "Duplicate", "Decline", "Snooze"]) expect(app.frame()).toContain(name)
  const issue = issueOnRow(cursorRow())
  await app.press("return")
  expect(app.ui.route).toEqual({ name: "issue", issueId: issue.id })
})
