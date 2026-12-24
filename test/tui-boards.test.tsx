// The frame that the issue board and the project board share, and lists that scroll inside a page.

import { afterEach, expect, test } from "bun:test"
import { act } from "react"
import { themeById } from "../src/tui/theme/themes.ts"
import { rgba } from "../src/tui/kit/line.tsx"
import { openApp, type Harness } from "../tools/harness.tsx"

let app: Harness | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

const lines = () => app!.frame().split("\n")
const find = (text: string) => {
  const y = lines().findIndex((line) => line.includes(text))
  return { x: lines()[y]?.indexOf(text) ?? -1, y }
}
/** The background of a cell. */
const surface = (x: number, y: number) => {
  let at = 0
  for (const span of app!.capture().lines[y]!.spans) if ((at += span.width) > x) return span.bg
}
const board = async (width: number) => {
  app = await openApp({ width, height: 36, start: () => ({ name: "projects", teamId: null }) })
  await app.press("shift+v")
  return app
}
const statusOf = (name: string) => app!.ws.all("projects").find((project) => project.name === name)!.status

test("dragging shows the column under the pointer, and the card's own column changes nothing", async () => {
  const { mouse, draw, ws } = await board(170)
  const card = find("Crew sharing")
  const planned = { x: card.x, y: 30 }
  const backlog = { x: find("Backlog").x, y: 30 }
  const marked = rgba(themeById("loam").marked)
  const before = ws.version
  await act(async () => mouse.pressDown(card.x, card.y))
  await act(async () => mouse.moveTo(backlog.x, backlog.y))
  await draw()
  expect(surface(backlog.x, backlog.y)).toEqual(marked)
  expect(surface(planned.x, planned.y)).not.toEqual(marked)
  await act(async () => mouse.moveTo(planned.x, planned.y))
  await draw()
  expect(surface(planned.x, planned.y)).toEqual(marked)
  await act(async () => mouse.release(planned.x, planned.y))
  await draw()
  expect(ws.version).toBe(before)
  expect(surface(planned.x, planned.y)).not.toEqual(marked)
})

test("a drag that ends before the next frame still moves the card, and one that leaves the board does not", async () => {
  const { mouse, draw } = await board(170)
  const card = find("Crew sharing")
  const { x } = find("Backlog")
  await act(async () => {
    await mouse.pressDown(card.x, card.y)
    await mouse.moveTo(2, card.y)
    await mouse.release(2, card.y)
  })
  await draw()
  expect(statusOf("Crew sharing")).toBe("planned")
  const other = find("Simpler subscriptions")
  await act(async () => {
    await mouse.pressDown(other.x, other.y)
    await mouse.moveTo(x, other.y)
    await mouse.release(x, other.y)
  })
  await draw()
  expect(statusOf("Simpler subscriptions")).toBe("backlog")
})

test("a click on a visible column does not scroll the board sideways", async () => {
  const { press, click, frame } = await board(80)
  await press("right", "right")
  expect(frame()).toMatch(/◂ \+1 .*Planned.*Paused/)
  const { x, y } = find("Crew sharing")
  await click(x, y)
  expect(find("Crew sharing")).toEqual({ x, y })
  await press("left")
  expect(frame()).toContain("In progress")
})

test("the wheel scrolls a list inside a page first, and the page once the list is at its end", async () => {
  app = await openApp({ width: 80, height: 24, start: () => ({ name: "insights" }) })
  const { mouse, press, draw } = app
  await press("j", "j")
  const heading = () => find("Open work by project").y
  const start = heading()
  const { x, y } = find("Offline routing")
  const wheel = async () => {
    await act(async () => mouse.scroll(x, y, "down"))
    await draw()
  }
  await wheel()
  expect(heading()).toBe(start)
  expect(find("Night watch").y).toBeGreaterThan(0)
  for (let i = 0; i < 4; i++) await wheel()
  expect(heading()).not.toBe(start)
})
