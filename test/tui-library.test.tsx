// Views, documents, search and the archive, driven with key presses against the sample workspace.

import { afterEach, describe, expect, test } from "bun:test"
import { addComment } from "../src/core/actions/comments.ts"
import { archiveIssues, createIssue, deleteIssues, relateIssues } from "../src/core/actions/issues.ts"
import {
  addLink,
  archiveDocument,
  createDocument,
  createView,
  deleteLabel,
  favorites,
  isFavorite,
  remindAboutIssue,
  restoreDocument,
  saveDraft,
  toggleFavorite,
} from "../src/core/actions/organize.ts"
import { archiveProject } from "../src/core/actions/projects.ts"
import { findIssue, isLive, issueKey } from "../src/core/model.ts"
import { DEFAULT_DISPLAY, NO_FILTER } from "../src/core/query.ts"
import { TABLE_NAMES, type Issue } from "../src/core/schema.ts"
import type { Workspace } from "../src/core/workspace.ts"
import type { Route } from "../src/tui/state.ts"
import { excerpt, readingMinutes, splitSections } from "../src/tui/screens/document/text.ts"
import { openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

const open = async (start: Route | ((ws: Workspace) => Route), options: HarnessOptions = {}) =>
  (app = await openApp({ start: typeof start === "function" ? start : () => start, ...options }))
const lines = (from: Harness) => from.frame().split("\n")
/** The rest of the row that has the cursor. */
const cursorRow = (from: Harness) =>
  lines(from)
    .find((line) => line.includes(" ▸ "))
    ?.split(" ▸ ")[1] ?? ""

describe("views", () => {
  test("a view is created, edited, made a favorite and deleted, and each step can be undone", async () => {
    const app = await open({ name: "views" })
    const { ws, ui } = app
    await app.press("c")
    await app.type("Zebra crossing")
    await app.press("return")
    const view = ws.all("views").find((entry) => entry.name === "Zebra crossing")!
    expect(view.filter).toEqual(NO_FILTER)
    expect(ui.route).toEqual({ name: "view", viewId: view.id })

    await app.press("escape", "end")
    expect(cursorRow(app)).toContain("Zebra crossing")
    await app.press("e", "end")
    await app.type(" ahead")
    await app.press("tab")
    await app.type("Slow down")
    await app.press("tab", "return")
    await app.type("plum")
    await app.press("return", "tab", "return")
    await app.type("sensor")
    await app.press("return", "ctrl+s")
    const team = ws.all("teams").find((entry) => entry.name === "Sensor Hub")!
    expect(ws.get("views", view.id)).toMatchObject({
      name: "Zebra crossing ahead",
      description: "Slow down",
      hue: "plum",
      teamId: team.id,
    })
    expect(ui.get().overlays).toHaveLength(0)

    await app.press("*")
    expect(isFavorite(ws, view.id)).toBe(true)
    expect(app.frame()).toContain("Added Zebra crossing ahead to the favorites")
    await app.press("delete")
    expect(ws.get("views", view.id)).toBeUndefined()
    expect(isFavorite(ws, view.id)).toBe(false)
    await app.press("z")
    expect(isFavorite(ws, view.id)).toBe(true)
    await app.press("z", "z")
    expect(ws.get("views", view.id)!.name).toBe("Zebra crossing")
  })

  test("a filter by a deleted label says so instead of showing an id", async () => {
    const app = await open({ name: "views" })
    const view = app.ws.all("views").find((entry) => entry.name === "Bugs that customers reported")!
    await app.run(() => deleteLabel(app.ws, view.filter.rules[0]!.values[0]!))
    await app.run(() => app.ui.go({ name: "view", viewId: view.id }))
    expect(app.frame()).toContain("Label is a deleted label")
  })

  test("a favorite leaves the sidebar while it is in the archive or the trash", async () => {
    const app = await open({ name: "views" })
    const { ws } = app
    const issue = ws.all("issues").find(isLive)!
    const document = ws.all("documents")[0]!
    const kept = favorites(ws).filter((entry) => entry.targetId !== document.id)
    if (!isFavorite(ws, document.id)) toggleFavorite(ws, "document", document.id)
    toggleFavorite(ws, "issue", issue.id)
    deleteIssues(ws, [issue.id])
    archiveDocument(ws, document.id)
    expect(favorites(ws)).toEqual(kept)
    restoreDocument(ws, document.id)
    expect(favorites(ws).map((entry) => entry.targetId)).toContain(document.id)
  })

  test("a view needs a name", async () => {
    const app = await open({ name: "views" })
    const before = app.ws.all("views")
    await app.press("e", "ctrl+a", "ctrl+k", "ctrl+s")
    expect(app.frame()).toContain("A view needs a name")
    expect(app.ws.all("views")).toEqual(before)
  })

  test("every view lists as many matches as it shows when it is open", async () => {
    const app = await open({ name: "views" }, { width: 170 })
    const names = app.ws
      .all("views")
      .map((view) => view.name)
      .toSorted((a, b) => a.localeCompare(b))
    const listed = names.map((name) => {
      const row = lines(app).find((line) => line.includes(`◇ ${name} `) && line.includes(" issues "))!
      return Number(/(\d+) issues/.exec(row)![1])
    })
    expect(new Set(listed).size).toBeGreaterThan(3)
    for (const [i, count] of listed.entries()) {
      await app.press("return")
      const bar = lines(app)[1]!
      const shown = Number(/(\d+)(?: of \d+)? · /.exec(bar)![1])
      expect([names[i], shown]).toEqual([names[i], count])
      await app.press("escape", "j")
    }
  })

  test("the preview shows issues of the view under the cursor", async () => {
    const app = await open({ name: "views" })
    await app.press("space")
    const first = lines(app).filter((line) => /[A-Z]{3}-\d+/.test(line))
    expect(first.length).toBeGreaterThan(5)
    await app.press("j")
    expect(lines(app).filter((line) => /[A-Z]{3}-\d+/.test(line))).not.toEqual(first)
  })
})

describe("the text of a document", () => {
  const body = [
    "Intro with a [link](https://example.com).",
    "",
    "# First",
    "```sh",
    "# not a heading",
    "~~~",
    "```",
    "### `Deep` one ###",
    "text",
    "~~~~",
    "# also not",
    "```",
    "~~~~",
    "## Second",
    "#hashtag",
  ].join("\n")

  test("the outline has headings of every level, but no # line of a code block", () => {
    const headings = splitSections(body).filter((section) => section.level > 0)
    expect(headings.map(({ level, title }) => [level, title])).toEqual([
      [1, "First"],
      [3, "Deep one"],
      [2, "Second"],
    ])
    expect(headings[0]!.text).toContain("# not a heading")
    expect(
      splitSections(body)
        .map((section) => section.text)
        .join("\n"),
    ).toBe(body.replace("\n\n", "\n"))
  })

  test("the excerpt is the first prose, and reading time grows with the text", () => {
    expect(excerpt(`# Title\n\n${body}`)).toBe("Intro with a link.")
    expect(readingMinutes("")).toBe(1)
    expect(readingMinutes("word ".repeat(2200))).toBe(10)
  })
})

describe("documents", () => {
  test("a document is created, written, renamed and archived", async () => {
    const app = await open({ name: "documents" })
    const { ws, ui } = app
    await app.press("c")
    await app.type("Harbor rules")
    await app.press("return")
    const { id } = ws.all("documents").find((entry) => entry.title === "Harbor rules")!
    expect(ui.route).toEqual({ name: "document", documentId: id })
    expect(ws.get("projects", ws.get("documents", id)!.projectId)).toBeDefined()

    await app.type("Keep left. e n t")
    await app.press("ctrl+s")
    expect(ws.get("documents", id)!.body).toBe("Keep left. e n t")
    expect(app.frame()).toContain("Keep left.")
    await app.press("t", "end")
    await app.type(" of Vennor")
    await app.press("return")
    expect(ws.get("documents", id)!.title).toBe("Harbor rules of Vennor")

    await app.press("escape", "shift+x")
    expect(ws.get("documents", id)!.archivedAt).not.toBeNull()
    expect(app.frame()).not.toContain("≡ Harbor rules")
    await app.press("z")
    expect(ws.get("documents", id)!.archivedAt).toBeNull()
  })

  test("text that was not saved is kept until the next edit", async () => {
    const app = await open({ name: "documents" })
    await app.press("return")
    const route = app.ui.route as Extract<Route, { name: "document" }>
    const before = app.ws.get("documents", route.documentId)!
    await app.press("e")
    await app.type("Half a thought. ")
    await app.press("escape")
    expect(app.ws.get("documents", before.id)).toBe(before)
    expect(app.frame()).toContain("Not saved yet")
    await app.press("e", "ctrl+s")
    expect(app.ws.get("documents", before.id)!.body).toBe(`Half a thought. ${before.body}`)
    expect(app.frame()).not.toContain("Not saved yet")
  })

  test("v groups by project, initiative and team", async () => {
    const app = await open({ name: "documents" })
    expect(app.frame()).toContain("No project")
    await app.press("v")
    expect(app.frame()).toContain("No initiative")
    await app.press("v")
    expect(app.frame()).toMatch(/■ Platform {2}\d/)
    await app.press("v")
    expect(app.frame()).toContain("No project")
  })

  const openLong = () =>
    open(
      (ws) => {
        const body = Array.from({ length: 12 }, (_, i) => `# Part ${i + 1}\n\nBody of part ${i + 1}\n\nMore.`).join(
          "\n\n",
        )
        return { name: "document", documentId: createDocument(ws, { title: "Long", body }).id }
      },
      { width: 150, height: 24 },
    )

  test("the outline follows the reading position and jumps", async () => {
    const app = await openLong()
    const current = () =>
      lines(app)
        .find((line) => line.includes("▌ Part"))
        ?.trim() ?? ""
    await app.press("ctrl+d", "ctrl+d")
    await app.draw()
    expect(current()).toMatch(/▌ Part [2-5]/)
    await app.press("o")
    await app.type("part 9")
    await app.press("return")
    await app.draw()
    expect(current()).toMatch(/▌ Part 9$/)
    expect(app.frame()).toContain("Body of part 9")
  })

  test("comments are written, answered, edited, resolved and deleted, and the cursor stays with them", async () => {
    const app = await openLong()
    const { ws } = app
    const { documentId } = app.ui.route as Extract<Route, { name: "document" }>
    const comments = () => ws.where("comments", "subjectId", documentId)
    await app.press("n")
    await app.type("First words")
    await app.press("ctrl+s")
    await app.press("return")
    await app.type("An answer")
    await app.press("ctrl+s")
    expect(comments().map((comment) => comment.body)).toEqual(["First words", "An answer"])
    expect(comments()[1]!.parentId).toBe(comments()[0]!.id)
    expect(comments()[0]!.subject).toBe("document")
    await app.press("e")
    await app.type("Not ")
    await app.press("ctrl+s")
    expect(comments().some((comment) => comment.body === "Not An answer")).toBe(true)
    await app.press("+")
    await app.type("celebrate")
    await app.press("return")
    expect(app.frame()).toContain("🎉 1")
    await app.press("shift+r")
    expect(app.frame()).toMatch(/▸ +Resolved +Robin: First words +1 reply/)
    expect(app.frame()).not.toContain("Not An answer")
    await app.press("return", "j", "delete")
    expect(comments().map((comment) => comment.body)).toEqual(["First words"])
    await app.press("delete")
    expect(comments()).toHaveLength(0)
  })

  test("y copies the text, and shift+p links the document to a project", async () => {
    const app = await openLong()
    const { documentId } = app.ui.route as Extract<Route, { name: "document" }>
    await app.press("y")
    expect(app.log.copied[0]).toStartWith("# Long\n\n# Part 1\n")
    await app.press("shift+p")
    await app.type("night")
    await app.press("return")
    expect(app.ws.get("projects", app.ws.get("documents", documentId)!.projectId)!.name).toBe("Night watch")
  })
})

test("an open view gets a star from the command palette", async () => {
  const app = await open((ws) => ({
    name: "view",
    viewId: ws.all("views").find((view) => !isFavorite(ws, view.id))!.id,
  }))
  const { viewId } = app.ui.route as Extract<Route, { name: "view" }>
  await app.press("ctrl+k")
  await app.type("add this view")
  await app.press("return")
  expect(isFavorite(app.ws, viewId)).toBe(true)
  expect(lines(app)[0]).toContain("★")
})

describe("search", () => {
  test("finds an issue by key, by word and by comment", async () => {
    const app = await open({ name: "search" })
    const issue = app.ws.all("issues").filter(isLive)[40]!
    await app.type(issueKey(app.ws, issue).toLowerCase())
    expect(app.frame()).toContain(issue.title)
    await app.press("return", "return")
    expect(app.ui.route).toEqual({ name: "issue", issueId: issue.id })

    await app.press("escape", "escape")
    expect(app.frame()).toContain("Recent searches")
    expect(app.frame()).toContain("Recently opened")
    await app.run(() => addComment(app.ws, { subject: "issue", subjectId: issue.id, body: "Ask the **quokka** first" }))
    await app.type("quokk")
    const row = lines(app).findIndex((line) => line.includes(issue.title))
    expect(lines(app)[row + 1]).toMatch(/comment +Ask the quokka first/)
    expect(app.frame()).toContain("Issues 1")
  })

  test("the matching words stand out in titles and in texts", async () => {
    const app = await open({ name: "search" })
    await app.run(() => {
      const teamId = app.ws.all("teams")[0]!.id
      createIssue(app.ws, { teamId, title: "Feed the wombat at dawn" })
      createIssue(app.ws, { teamId, title: "Something else", description: "It has a wombat inside" })
    })
    await app.type("wombat")
    const marked = app
      .capture()
      .lines.slice(2)
      .flatMap((line) => line.spans)
      .filter((span) => span.text.includes("wombat"))
    expect(marked.map((span) => span.text)).toEqual(["wombat", "wombat"])
    const plain = app
      .capture()
      .lines.flatMap((line) => line.spans)
      .find((span) => span.text.includes("inside"))!
    expect(marked[0]!.fg.toInts()).not.toEqual(plain.fg.toInts())
  })

  test("the arrows and return move between the field and the results, and typing goes back to the field", async () => {
    const app = await open({ name: "search" })
    const inField = () => lines(app)[1]!.includes(" ▸ ")
    await app.type("rout")
    await app.type("e")
    expect(inField()).toBe(true)
    await app.press("down")
    expect(inField()).toBe(false)
    const first = cursorRow(app)
    await app.press("down")
    expect(cursorRow(app)).not.toBe(first)
    await app.press("up")
    expect(cursorRow(app)).toBe(first)
    await app.press("up")
    expect(inField()).toBe(true)
    await app.press("return")
    expect(cursorRow(app)).toBe(first)
    await app.type("s")
    expect(inField()).toBe(true)
    expect(lines(app)[1]).toContain("routes")
  })

  test("tab narrows the results to one kind, and escape clears the text before it leaves", async () => {
    const app = await open({ name: "views" })
    await app.press("/")
    await app.type("route")
    await app.press("tab", "tab", "return")
    expect(cursorRow(app)).toContain("Project · ")
    await app.press("tab", "return", "return")
    expect(app.ui.route.name).toBe("document")
    await app.press("escape", "escape")
    expect(app.ui.route.name).toBe("search")
    expect(app.frame()).toContain("Words, or a key")
    await app.press("escape")
    expect(app.ui.route.name).toBe("views")
  })
})

describe("archive", () => {
  const archived = async () => {
    let issues: Issue[] = []
    const app = await open((ws) => {
      issues = ws.all("issues").slice(0, 3) as Issue[]
      archiveIssues(ws, [issues[0]!.id, issues[1]!.id])
      deleteIssues(ws, [issues[2]!.id])
      archiveProject(ws, ws.all("projects")[0]!.id)
      archiveDocument(ws, ws.all("documents")[0]!.id)
      return { name: "archive" }
    })
    return { app, issues }
  }

  test("restores issues, a project and a document in one step", async () => {
    const { app } = await archived()
    const { ws } = app
    const hidden = () =>
      [...ws.all("issues"), ...ws.all("projects"), ...ws.all("documents")].filter((row) => row.archivedAt !== null)
        .length
    const before = hidden()
    for (const heading of ["Issues", "Projects", "Documents"])
      expect(lines(app).some((line) => new RegExp(` ${heading} *$`).test(line))).toBe(true)
    await app.press("ctrl+a", "r")
    expect(hidden()).toBe(0)
    expect(app.frame()).toContain("Nothing is archived")
    await app.press("z")
    expect(hidden()).toBe(before)
  })

  test("restores from the trash only what is selected", async () => {
    const { app, issues } = await archived()
    const { ws } = app
    const other = ws.all("issues")[5]!
    await app.run(() => deleteIssues(ws, [other.id]))
    await app.press("tab")
    const key = /[A-Z]{3}-\d+/.exec(cursorRow(app))![0]
    const first = findIssue(ws, key)!
    await app.press("x", "j", "r")
    expect(ws.get("issues", first.id)!.deletedAt).toBeNull()
    const rest = [issues[2]!, other].find((issue) => issue.id !== first.id)!
    expect(ws.get("issues", rest.id)!.deletedAt).not.toBeNull()
  })

  test("deleting for good asks first and leaves no row that points at the issue", async () => {
    let gone!: Issue
    let child!: Issue
    const app = await open((ws) => {
      const teamId = ws.all("teams")[0]!.id
      gone = createIssue(ws, { teamId, title: "To be forgotten" })
      child = createIssue(ws, { teamId, title: "Stays", parentId: gone.id })
      const comment = addComment(ws, { subject: "issue", subjectId: gone.id, body: "Hi" })
      addComment(ws, { subject: "issue", subjectId: gone.id, parentId: comment.id, body: "Hello" })
      relateIssues(ws, gone.id, "blocks", child.id)
      relateIssues(ws, gone.id, "blocked_by", ws.all("issues")[0]!.id)
      addLink(ws, gone.id, "https://example.com")
      remindAboutIssue(ws, gone.id, Date.now())
      toggleFavorite(ws, "issue", gone.id)
      saveDraft(ws, {
        teamId,
        fields: { ...ws.all("drafts")[0]!.fields, parentId: gone.id },
      })
      deleteIssues(ws, [gone.id])
      return { name: "archive" }
    })
    const { ws } = app
    const pointing = () =>
      TABLE_NAMES.flatMap((table) =>
        ws.all(table).flatMap((row) => (JSON.stringify(row).includes(gone.id) ? [`${table} ${row.id}`] : [])),
      )
    await app.press("tab", "shift+delete")
    expect(app.frame()).toContain("cannot be undone")
    await app.press("escape")
    expect(ws.get("issues", gone.id)).toBeDefined()
    expect(new Set(pointing().map((entry) => entry.split(" ")[0])).size).toBe(8)
    await app.press("shift+delete", "return")
    expect(pointing()).toEqual([])
    expect(ws.get("issues", child.id)!.parentId).toBeNull()
    expect(app.frame()).not.toContain("To be forgotten")
    expect(app.frame()).not.toContain("undo")
    await app.press("ctrl+a", "shift+delete", "return")
    expect(app.frame()).toContain("The trash is empty")
  })
})

test("all five screens fit a small terminal", async () => {
  const app = await open(
    (ws) => {
      createView(ws, {
        name: "A view with a name that is far too long for one row",
        teamId: null,
        filter: NO_FILTER,
        display: DEFAULT_DISPLAY,
      })
      createDocument(ws, {
        title: "A document with a title that is far too long to fit in one row of a small terminal",
      })
      archiveIssues(ws, [ws.all("issues")[0]!.id])
      return { name: "views" }
    },
    { width: 80, height: 24 },
  )
  const routes: Route[] = [
    { name: "views" },
    { name: "documents" },
    { name: "document", documentId: app.ws.all("documents").at(-1)!.id },
    { name: "archive" },
    { name: "search" },
  ]
  for (const route of routes) {
    await app.run(() => app.ui.go(route))
    if (route.name === "search") await app.type("wind")
    else if (route.name !== "document") await app.press("space")
    // Rows end inside the screen: the right column is a margin or a scrollbar.
    for (const line of lines(app).slice(1, 22)) expect(line.slice(79)).toMatch(/^[ ▐█▄▀─]?$/)
    const hint = lines(app).findLast((line) => line.trim())!
    expect(hint).toContain("help")
  }
})
