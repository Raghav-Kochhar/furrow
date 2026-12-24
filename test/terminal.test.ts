// The whole program in a real terminal: first run, a change from another process, and quitting.

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { editorCommand } from "../src/tui/run.tsx"
import { openTerminal } from "../tools/terminal.ts"

const MAIN = join(import.meta.dir, "..", "src", "main.ts")
const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

function databasePath(): string {
  const folder = mkdtempSync(join(tmpdir(), "furrow-"))
  cleanups.push(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
  return join(folder, "furrow.db")
}

async function furrow(args: string[]): Promise<{ code: number; out: string; err: string }> {
  const child = Bun.spawn(["bun", MAIN, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, out, err }
}

test("first run, live changes from the command line, and a clean exit", async () => {
  const db = databasePath()
  const app = await openTerminal(["bun", MAIN, "--db", db])
  cleanups.push(app.close)
  await app.until((text) => text.includes("Look around"), "the first-run screen")
  expect(app.fullScreen()).toBe(true)
  app.press("return")
  await app.until((text) => text.includes("Driftline") && text.includes("In progress"), "the sample workspace")

  const listed = await furrow(["issue", "list", "--assignee", "me", "--limit", "1", "--json", "--db", db])
  expect(listed.code).toBe(0)
  const [issue] = JSON.parse(listed.out) as { key: string }[]
  const done = await furrow(["issue", "update", issue!.key, "--title", "Changed from outside", "--db", db])
  expect(done).toMatchObject({ code: 0, err: "" })
  await app.until((text) => text.includes("Changed from outside"), "the change made by the command line")

  app.press("q")
  expect(await app.exited).toBe(0)
  expect(app.fullScreen()).toBe(false)
}, 60_000)

test("without a workspace, scripts get a clear message instead of an empty result", async () => {
  const db = databasePath()
  for (const args of [["issue", "list"], ["mcp"]]) {
    const { code, err } = await furrow([...args, "--db", db])
    expect(err).toContain("There is no workspace yet")
    expect(code).toBe(1)
  }
  const app = await furrow(["--db", db])
  expect(app).toMatchObject({ code: 2, out: "" })
  expect(app.err).toContain("needs a terminal")
}, 30_000)

test("the editor comes from the environment, and VS Code is told to wait", () => {
  expect(editorCommand({}, "win32")).toEqual(["notepad"])
  expect(editorCommand({ EDITOR: "nano" }, "linux")).toEqual(["nano"])
  expect(editorCommand({ EDITOR: "nano", VISUAL: '"C:\\Program Files\\Code\\code.cmd" -n' }, "win32")).toEqual([
    "C:\\Program Files\\Code\\code.cmd",
    "-n",
    "--wait",
  ])
})
