// Closes the app in the middle of writing and starts it again with the same file.

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isLive } from "../src/core/model.ts"
import { Workspace } from "../src/core/workspace.ts"
import { buildSample } from "../src/sample/build.ts"
import { SAMPLE_NOW, openApp } from "../tools/harness.tsx"

let folder: string
let issueId: string
const file = () => join(folder, "furrow.db")
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "furrow-test-"))
  const ws = new Workspace(file())
  ws.replaceAll("Sample", buildSample(SAMPLE_NOW))
  issueId = ws.all("issues").find(isLive)!.id
  ws.close()
})
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

const start = () => openApp({ ws: new Workspace(file()), start: () => ({ name: "issue", issueId }) })

test("text that was not saved is there again, until it is discarded", async () => {
  const first = await start()
  await first.press("n")
  await first.type("Half a thought")
  await first.close()

  const second = await start()
  await second.press("end")
  expect(second.frame()).toContain("Half a thought")
  expect(second.frame()).toContain("Not saved yet")
  await second.press("ctrl+x")
  await second.close()

  const third = await start()
  await third.press("end")
  expect(third.frame()).not.toContain("Half a thought")
  await third.close()
})

test("an open form for a new issue becomes a draft", async () => {
  const first = await start()
  await first.press("c")
  await first.type("Half a title")
  await first.close()
  const second = await start()
  expect(second.ws.all("drafts").map((draft) => draft.fields.title)).toContain("Half a title")
  await second.close()
})

test("a window that did not touch a text leaves the newer one of another window alone", async () => {
  const first = await start()
  await first.press("n")
  await first.type("Old")
  await first.close()

  const [writer, idle] = [await start(), await start()]
  await writer.press("n")
  await writer.type("Newer ")
  await writer.close()
  idle.ws.sync()
  await idle.close()

  const last = await start()
  await last.press("end")
  expect(last.frame()).toContain("Newer Old")
  await last.close()
})

test("an unfinished update keeps its health", async () => {
  const update = async () => {
    const app = await openApp({
      ws: new Workspace(file()),
      start: (ws) => ({ name: "project", projectId: ws.all("projects").find(isActive)!.id, tab: "updates" }),
    })
    await app.press("u")
    return app
  }
  const isActive = (project: { status: string }) => project.status === "active"
  const first = await update()
  await first.type("off track")
  await first.press("return")
  await first.type("Half an update")
  await first.close()

  const second = await update()
  await second.press("ctrl+s")
  expect(second.ws.all("updates").at(-1)).toMatchObject({ health: "off_track" })
  expect(second.ws.all("updates").at(-1)!.body).toStartWith("Half an update")
  await second.close()
})
