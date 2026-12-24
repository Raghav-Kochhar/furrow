// Reads, discusses and changes issues on the issue page of the real app.

import { afterEach, describe, expect, test } from "bun:test"
import { addComment, resolveComment } from "../src/core/actions/comments.ts"
import { toggleLabel, updateIssues } from "../src/core/actions/issues.ts"
import { createUser } from "../src/core/actions/organize.ts"
import { cycleName, findIssue, issueKey, issueLabels, statusOf, subIssues, teamCycles } from "../src/core/model.ts"
import type { Issue } from "../src/core/schema.ts"
import type { Workspace } from "../src/core/workspace.ts"
import { activityStream } from "../src/tui/issues/activity.tsx"
import { openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness
afterEach(() => app.close())

const byTitle = (ws: Workspace, title: string): Issue => ws.all("issues").find((issue) => issue.title === title)!
/** An issue with sub-issues, relations, a pull request and a discussion. */
const PACKS = "Settle the file format for offline forecast packs"
/** An issue without a description or comments. */
const PLAIN = "Put a checksum and version in the pack header"

const open = async (title = PACKS, options: HarnessOptions = {}) => {
  app = await openApp({ start: (ws) => ({ name: "issue", issueId: byTitle(ws, title).id }), ...options })
  return byTitle(app.ws, title)
}
const fresh = (issue: Issue) => app.ws.get("issues", issue.id)!
const comments = (issue: Issue) =>
  app.ws.where("comments", "subjectId", issue.id).toSorted((a, b) => a.createdAt - b.createdAt)
const cursor = (issue: Issue) => app.ui.memory.get(`issue.${issue.id}.stop`)
/** Leaves the page and comes back with the cursor on another part. */
const pointAt = async (issue: Issue, stop: string) => {
  await app.run(() => app.ui.go({ name: "views" }))
  app.ui.memory.set(`issue.${issue.id}.stop`, stop)
  await app.run(() => void app.ui.back())
}
/** Everything the history of an issue says, one entry per item. */
const history = (issue: Issue) =>
  activityStream(app.ws, fresh(issue)).flatMap((item) =>
    item.kind === "history" ? item.entries.map((entry) => `${entry.actor.name} ${entry.text}`) : [],
  )

describe("title and description", () => {
  test("return on the title renames the issue", async () => {
    const issue = await open()
    await app.press("return")
    await app.type(" soon")
    await app.press("return")
    expect(fresh(issue).title).toBe(`${PACKS} soon`)
    expect(app.frame()).toContain(`${PACKS} soon`)
  })

  test("pasted lines become one title without joining words", async () => {
    const issue = await open()
    await app.press("return", "ctrl+u")
    await app.run(
      () => void app.renderer.stdin.emit("data", Buffer.from("\x1b[200~One title\r\n  on two lines\n\x1b[201~")),
    )
    await app.press("return")
    expect(fresh(issue).title).toBe("One title on two lines")
  })

  test("an empty description can be written, and undone", async () => {
    const issue = await open(PLAIN)
    expect(app.frame()).toContain("Write a description")
    await app.press("j", "return")
    await app.type("Use a **CRC** of the header.")
    await app.press("ctrl+s")
    expect(fresh(issue).description).toBe("Use a **CRC** of the header.")
    expect(app.frame()).toContain("Use a CRC of the header.")
    await app.press("z")
    expect(fresh(issue).description).toBe("")
  })

  test("unsaved changes to the description are offered again, and ctrl+x drops them", async () => {
    const issue = await open(PLAIN)
    await app.press("j", "return")
    await app.type("Half a thought")
    await app.press("escape", "g", "m", "escape")
    expect(app.frame()).toContain("Not saved yet")
    expect(app.frame()).toContain("Half a thought")
    expect(fresh(issue).description).toBe("")
    await app.press("ctrl+x")
    expect(app.frame()).not.toContain("Half a thought")
  })
})

describe("comments", () => {
  test("n writes a comment, which then has the cursor; return replies in its thread", async () => {
    const issue = await open()
    await app.press("n")
    await app.type("Ready to merge")
    await app.press("ctrl+s")
    const comment = comments(issue).at(-1)!
    expect(comment).toMatchObject({ body: "Ready to merge", authorId: app.ws.me.id, parentId: null })
    expect(cursor(issue)).toBe(comment.id)
    expect(app.frame()).toContain("Ready to merge")
    await app.press("return")
    await app.type("Merged")
    await app.press("ctrl+s")
    const reply = comments(issue).at(-1)!
    expect(reply).toMatchObject({ body: "Merged", parentId: comment.id })
    // The reply sits further to the right than the comment it answers.
    const column = (text: string) => {
      const line = app
        .frame()
        .split("\n")
        .find((row) => row.includes(text))!
      return line.indexOf(text)
    }
    expect(column("Merged")).toBe(column("Ready to merge") + 3)
  })

  test("a mention is completed after wide characters and by a name with accents", async () => {
    const issue = await open()
    await app.run(() => createUser(app.ws, { name: "Øyvind Ærlig", handle: "oyvind" }))
    await app.press("n")
    await app.type("👍 日本語 @øy")
    await app.press("tab", "ctrl+s")
    expect(comments(issue).at(-1)!.body).toBe("👍 日本語 @oyvind")
  })

  test("+ reacts, and a click on the reaction takes it back", async () => {
    const issue = await open()
    const last = comments(issue).at(-1)!
    await pointAt(issue, last.id)
    await app.press("+")
    await app.type("ship")
    await app.press("return")
    expect(app.ws.get("comments", last.id)!.reactions["🚀"]).toEqual([app.ws.me.id])
    const rows = app.frame().split("\n")
    const y = rows.findIndex((row) => row.includes("🚀 1"))
    // The rocket is two cells wide but may be one character or two, so look for the number from the left.
    await app.click(Bun.stringWidth(rows[y]!.slice(0, rows[y]!.indexOf("🚀"))), y)
    expect(app.ws.get("comments", last.id)!.reactions["🚀"]).toBeUndefined()
  })

  test("e edits and delete deletes an own comment, and the cursor stays close", async () => {
    const issue = await open()
    const all = comments(issue)
    const own = all.findLast((comment) => comment.authorId === app.ws.me.id)!
    await pointAt(issue, own.id)
    await app.press("e")
    await app.type("Wait. ")
    await app.press("ctrl+s")
    expect(app.ws.get("comments", own.id)!.body).toContain("Wait. ")
    expect(app.frame()).toContain("edited")
    await app.press("delete")
    expect(app.ws.get("comments", own.id)).toBeUndefined()
    expect(all.map((comment) => comment.id)).toContain(cursor(issue) as string)
    await app.press("z")
    expect(app.ws.get("comments", own.id)).toBeDefined()
  })

  test("delete on somebody else's comment deletes neither the comment nor the issue", async () => {
    const issue = await open()
    const other = comments(issue).find((comment) => comment.authorId !== app.ws.me.id)!
    await pointAt(issue, other.id)
    await app.press("delete")
    expect(app.ws.get("comments", other.id)).toBeDefined()
    expect(fresh(issue).deletedAt).toBeNull()
  })

  test("a resolved thread is one line that return opens", async () => {
    const issue = await open(PLAIN)
    let root = ""
    await app.run(() => {
      root = addComment(app.ws, { subject: "issue", subjectId: issue.id, body: "Which checksum?\n\nI like CRC." }).id
      addComment(app.ws, { subject: "issue", subjectId: issue.id, body: "Agreed", parentId: root })
    })
    await pointAt(issue, root)
    await app.press("shift+r")
    expect(app.ws.get("comments", root)!.resolvedAt).not.toBeNull()
    expect(app.frame()).toMatch(/▸ +Resolved +Robin: Which checksum\? I like CRC\. +1 reply/)
    expect(app.frame()).not.toContain("Agreed")
    await app.press("return")
    expect(app.frame()).toContain("Agreed")
    await app.press("shift+r")
    expect(app.ws.get("comments", root)!.resolvedAt).toBeNull()
  })

  test("an empty reply goes away on escape, and the cursor returns to the comment", async () => {
    const issue = await open()
    const root = comments(issue).find((comment) => comment.parentId === null)!
    await pointAt(issue, root.id)
    await app.press("return")
    expect(app.frame()).toContain("Reply to")
    await app.press("escape")
    expect(app.frame()).not.toContain("Reply to")
    expect(cursor(issue)).toBe(root.id)
  })

  test("deleting the first comment of a thread skips resolved threads, whose comments are not on the page", async () => {
    const issue = await open(PLAIN)
    const ids: string[] = []
    const add = (body: string) => ids.push(addComment(app.ws, { subject: "issue", subjectId: issue.id, body }).id)
    await app.run(() => {
      for (const body of ["First", "Second", "Third"]) add(body)
      resolveComment(app.ws, ids[1]!, true)
    })
    await pointAt(issue, ids[0]!)
    await app.press("delete")
    expect(cursor(issue)).toBe(ids[2]!)
  })

  test("unsent text survives a visit to another screen", async () => {
    const issue = await open()
    const count = comments(issue).length
    await app.press("n")
    await app.type("Not finished")
    // Leaves without closing the editor, as a click in the sidebar does.
    await app.run(() => app.ui.go({ name: "projects", teamId: null }))
    expect(app.frame()).not.toContain("Not finished")
    await app.press("escape")
    expect(app.frame()).toContain("Not finished")
    await app.press("n")
    await app.press("ctrl+s")
    expect(comments(issue)).toHaveLength(count + 1)
    expect(comments(issue).at(-1)!.body).toBe("Not finished")
    expect(app.frame()).toContain("Write a comment")
  })
})

describe("history", () => {
  test("names status, label and cycle, and joins what one person did in one go", async () => {
    const issue = await open(PLAIN)
    const { ws } = app
    const before = history(issue).length
    const me = ws.me.name
    const from = statusOf(ws, issue).name
    const to = ws.where("statuses", "teamId", issue.teamId).find((status) => status.name === "In progress")!
    const label = ws.all("labels").find((entry) => entry.name === "Bug")!
    const cycle = teamCycles(ws, issue.teamId).at(-1)!
    await app.run(() => updateIssues(ws, [issue.id], { statusId: to.id }))
    expect(history(issue).slice(before)).toEqual([`${me} moved it from ${from} to In progress`])
    expect(app.frame()).toContain(`Robin moved it from ${from} to In progress`)

    const others = issueLabels(ws, issue).filter((entry) => entry.group !== null && entry.group === label.group)
    await app.run(() => toggleLabel(ws, [issue.id], label.id))
    await app.run(() => updateIssues(ws, [issue.id], { cycleId: cycle.id }))
    const entry = history(issue).slice(before)
    expect(entry).toHaveLength(1)
    expect(entry[0]).toContain(`moved it from ${from} to In progress, moved it to ${cycleName(cycle)}`)
    expect(entry[0]).toContain("added the label Bug")
    for (const { name } of others) expect(entry[0]).toContain(`removed the label ${name}`)
  })

  test("steps that cancel each other out leave no entry, and other people get their own", async () => {
    const issue = await open(PLAIN)
    const { ws } = app
    const before = history(issue)
    await app.run(() => updateIssues(ws, [issue.id], { priority: 1 }))
    await app.run(() => updateIssues(ws, [issue.id], { priority: issue.priority }))
    await app.run(() => updateIssues(ws, [issue.id], { dueDate: "2027-01-05" }))
    await app.run(() => updateIssues(ws, [issue.id], { dueDate: null }))
    expect(history(issue)).toEqual(before)
    await app.run(() => {
      const { id } = createUser(ws, { name: "Ada Quill" })
      ws.actorId = id
      updateIssues(ws, [issue.id], { assigneeId: id })
      ws.actorId = ws.me.id
      updateIssues(ws, [issue.id], { estimate: null, dueDate: "2027-01-05" })
    })
    expect(history(issue).slice(before.length)).toEqual([
      "Ada Quill assigned it to themselves",
      "Robin Vale removed the estimate and set it due Jan 5",
    ])
  })

  test("the sample workspace has words for everything that happened, without ids", async () => {
    await open()
    const text = app.ws.all("issues").flatMap(history).join("\n")
    expect(text).toContain("marked it as blocked by")
    expect(text).toContain("linked #")
    expect(text).not.toMatch(/undefined|null|deleted|\b[a-z]{3}_[0-9a-z]{12}|changed the/)
  })

  test("a long run is folded into one line that return opens", async () => {
    const issue = await open()
    const run = activityStream(app.ws, issue)[0]!
    await pointAt(issue, run.id)
    expect(app.frame()).toMatch(/▸ +\d+ changes by/)
    expect(app.frame()).not.toContain("to In review")
    await app.press("return")
    expect(app.frame()).toContain("to In review")
  })
})

test("a link is added with its address and title", async () => {
  const issue = await open()
  await app.press("shift+l")
  await app.type("example")
  await app.press("ctrl+s")
  expect(app.frame()).toContain("A link starts with http://")
  await app.press("home")
  await app.type("https://")
  await app.press("tab")
  await app.type("Notes from the harbor")
  await app.press("return")
  const added = app.ws.where("links", "issueId", issue.id).at(-1)!
  expect([added.url, added.title]).toEqual(["https://example", "Notes from the harbor"])
  expect(app.frame()).toContain(`Added a link to ${issueKey(app.ws, issue)}`)
})

describe("other issues", () => {
  const list = (ws: Workspace) => ({ name: "issues", teamId: ws.all("teams")[0]!.id, tab: "active" }) as const
  const shown = () => (app.ui.route.name === "issue" ? app.ui.route.issueId : null)

  test("] and [ go through the list the user came from, and escape returns to the last issue there", async () => {
    app = await openApp({ start: list })
    const keys = [...app.frame().matchAll(/[█▊▌▎ ].([A-Z]+-\d+) /g)].map((match) => match[1]!)
    await app.press("j", "return")
    expect(shown()).toBe(findIssue(app.ws, keys[1]!)!.id)
    expect(app.frame()).toMatch(/2 of \d+/)
    await app.press("]")
    expect(shown()).toBe(findIssue(app.ws, keys[2]!)!.id)
    await app.press("[", "[")
    expect(shown()).toBe(findIssue(app.ws, keys[0]!)!.id)
    await app.press("]", "]", "]", "escape")
    expect(app.ui.route.name).toBe("issues")
    expect(/▸ ?([A-Z]+-\d+)/.exec(app.frame())?.[1]).toBe(keys[3]!)
  })

  test("the place in the list only shows when the issue was opened from it", async () => {
    app = await openApp({ start: list })
    await app.press("return")
    const issueId = shown()!
    const place = /\[ +1 of \d+ +\]/
    expect(app.frame()).toMatch(place)
    await app.run(() => app.ui.go({ name: "views" }))
    await app.run(() => app.ui.go({ name: "issue", issueId }))
    expect(app.frame()).not.toMatch(place)
    await app.press("escape", "escape")
    expect(shown()).toBe(issueId)
    expect(app.frame()).toMatch(place)
  })

  test("a sub-issue opens, and escape returns to its row", async () => {
    const issue = await open()
    const child = subIssues(app.ws, issue.id)[1]!
    await app.press("j", "j", "j")
    expect(cursor(issue)).toBe(`sub.${child.id}`)
    await app.press("p")
    await app.type("urgent")
    await app.press("return")
    expect([fresh(child).priority, fresh(issue).priority]).toEqual([1, issue.priority])
    await app.press("return")
    expect(shown()).toBe(child.id)
    expect(app.frame()).toContain(`${issueKey(app.ws, issue)} › ${issueKey(app.ws, child)}`)
    await app.press("escape")
    expect(shown()).toBe(issue.id)
    expect(cursor(issue)).toBe(`sub.${child.id}`)
  })

  test("shift+s creates a sub-issue in the same project", async () => {
    const issue = await open()
    await app.press("shift+s")
    await app.type("Write the reader")
    await app.press("ctrl+s")
    expect(byTitle(app.ws, "Write the reader")).toMatchObject({ parentId: issue.id, projectId: issue.projectId })
    expect(app.frame()).toContain("Write the reader")
  })

  test("delete removes a relation and a link, and z brings them back", async () => {
    const issue = await open()
    const { ws } = app
    const relation = ws.where("relations", "issueId", issue.id)[0]!
    const link = ws.where("links", "issueId", issue.id)[0]!
    await pointAt(issue, relation.id)
    await app.press("delete")
    expect(ws.get("relations", relation.id)).toBeUndefined()
    await app.press("z")
    expect(ws.get("relations", relation.id)).toBeDefined()
    await pointAt(issue, link.id)
    await app.press("return")
    expect(app.log.opened).toEqual([link.url])
    await app.press("delete")
    expect(ws.get("links", link.id)).toBeUndefined()
    expect(fresh(issue).deletedAt).toBeNull()
  })
})

test("a click on a property opens its menu", async () => {
  const issue = await open(PACKS, { width: 150 })
  const rows = app.frame().split("\n")
  const y = rows.findIndex((row) => row.includes("Milestone"))
  await app.click(rows[y]!.indexOf("Milestone"), y)
  expect(app.frame()).toContain(`Milestone of ${issueKey(app.ws, issue)}`)
})

test("a property that another process changes lights up and fades", async () => {
  const issue = await open(PACKS, { width: 150, motion: true })
  const { ws } = app
  /** The background at the right end of a row of the panel. */
  const background = (name: string) => {
    const lines = app.capture().lines.map((line) => line.spans)
    const row = lines.find((spans) =>
      spans
        .map((span) => span.text)
        .join("")
        .includes(`  ${name} `),
    )!
    return row
      .findLast((span) => span.text.trim())!
      .bg.toInts()
      .join()
  }
  const quiet = background("Priority")
  await app.run(() => {
    updateIssues(ws, [issue.id], { priority: 4 })
    const change = { table: "issues", id: issue.id, before: issue, after: fresh(issue) } as const
    app.ui.observe({
      label: "",
      actorId: ws.me.id,
      at: app.now(),
      changes: [change],
      undoable: false,
      origin: "external",
    })
  })
  await app.advance(100)
  expect(background("Priority")).not.toBe(quiet)
  expect(background("Due")).toBe(quiet)
  await app.advance(2000, 100)
  expect(background("Priority")).toBe(quiet)
})

test("a deleted issue says so and can be restored", async () => {
  const issue = await open()
  await app.press("delete")
  expect(app.frame()).toContain("in the trash")
  await app.press("u")
  expect(fresh(issue).deletedAt).toBeNull()
  expect(app.frame()).not.toContain("in the trash")
})

test("a small terminal shows the properties under the title, and the whole page can be reached", async () => {
  const issue = await open(PACKS, { width: 80, height: 24 })
  const [, , title, facts] = app.frame().split("\n")
  expect(title).toContain(PACKS)
  expect(facts).toMatch(/In review .*High .*Yuna Castellan/)
  const seen = new Set<string>()
  for (let i = 0; i < 60 && cursor(issue) !== "composer"; i++) {
    await app.press("j")
    for (const line of app.frame().split("\n")) seen.add(line.trimEnd())
    expect(
      Math.max(
        ...app
          .frame()
          .split("\n")
          .map((line) => Bun.stringWidth(line)),
      ),
    ).toBeLessThanOrEqual(80)
  }
  const text = [...seen].join("\n")
  for (const part of ["Sub-issues", "Relations", "Links", "Activity", "Write a comment"]) expect(text).toContain(part)
})
