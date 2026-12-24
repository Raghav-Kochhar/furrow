import { afterEach, describe, expect, test } from "bun:test"
import { updateProject } from "../src/core/actions/projects.ts"
import { DAY } from "../src/core/util.ts"
import { wrapText } from "../src/tui/kit/line.tsx"
import { takeSplash } from "../src/tui/splash.tsx"
import { openApp, type Harness } from "../tools/harness.tsx"

let app: Harness | null = null
afterEach(async () => {
  await app?.close()
  app = null
})

describe("wrapping text", () => {
  test("breaks at spaces, and inside of a word that is longer than a line", () => {
    expect(wrapText("Fix the anchor alarm", 10, 3)).toEqual(["Fix the", "anchor", "alarm"])
    expect(wrapText("Fix supercalifragilistic", 10, 3)).toEqual(["Fix superc", "alifragili", "stic"])
    expect(wrapText("日本語のタイトルは長い", 10, 3)).toEqual(["日本語のタ", "イトルは長", "い"])
  })

  test("cuts the last line when there is more", () => {
    expect(wrapText("one two three four five", 9, 2)).toEqual(["one two", "three fo…"])
    expect(wrapText("日本語のタイトルは長い", 10, 2)).toEqual(["日本語のタ", "イトルは…"])
  })
})

test("the opening animation plays on the first start of a day", async () => {
  app = await openApp()
  const { ws, now } = app
  expect([takeSplash(ws), takeSplash(ws)]).toEqual([true, false])
  ws.now = () => now() + DAY
  expect(takeSplash(ws)).toBe(true)
})

describe("the window", () => {
  test("a window that is too small says so, and what was open is still there after it grows", async () => {
    app = await openApp()
    await app.press("c")
    await app.type("Reef earlier")
    await app.resize(36, 10)
    expect(app.frame()).toContain("Furrow needs 40 columns")
    expect(app.frame()).not.toContain("Reef")
    await app.resize(100, 30)
    expect(app.frame()).toContain("Reef earlier")
  })

  test("an opening dialog never mixes its text with the text below it", async () => {
    app = await openApp({ width: 110, height: 32, motion: true, start: () => ({ name: "insights" }) })
    await app.advance(1000)
    await app.press("?")
    expect(app.frame()).toMatch(/│ Find a shortcut +│/)
  })

  test("a long title leaves room for the tabs", async () => {
    app = await openApp({
      width: 110,
      start: (ws) => {
        const projectId = ws.all("projects")[0]!.id
        updateProject(ws, projectId, { name: "A project with a name that is far too long for one line ".repeat(3) })
        return { name: "project", projectId, tab: "overview" }
      },
    })
    const [header] = app.frame().split("\n")
    expect(header).toMatch(/A project with a name.*… +Overview +Issues \d+ +Updates \d+/)
  })
})
