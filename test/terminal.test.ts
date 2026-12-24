// The whole program in a real terminal: first run, a change from another process, and quitting.

import { Database } from "bun:sqlite"
import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { createIssue } from "../src/core/actions/issues.ts"
import { createWorkspace } from "../src/core/actions/organize.ts"
import { Workspace } from "../src/core/workspace.ts"
import { editorCommand } from "../src/tui/run.tsx"
import { openTerminal } from "../tools/terminal.ts"

const BUILT = process.env.FURROW_BUILT
/** The program from its source, or the built one that FURROW_BUILT names. */
const FURROW = BUILT ? [resolve(BUILT)] : ["bun", join(import.meta.dir, "..", "src", "main.ts")]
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
  const child = Bun.spawn([...FURROW, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, out, err }
}

test("first run from any folder, live changes from the command line, and a clean exit", async () => {
  const db = databasePath()
  const app = await openTerminal([...FURROW, "--db", db], { cwd: dirname(db) })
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
    expect(err).toContain(`There is no workspace at ${db} yet`)
    expect(code).toBe(1)
  }
  const app = await furrow(["--db", db])
  expect(app).toMatchObject({ code: 2, out: "" })
  expect(app.err).toContain("needs a terminal")
}, 30_000)

test("a file that cannot be the workspace gives one clear line and stays as it is", async () => {
  const other = databasePath()
  const db = new Database(other)
  db.run("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)")
  db.close()
  const text = databasePath()
  await Bun.write(text, "Not a database")
  for (const [path, problem] of [
    [other, "the file is a database of another program"],
    [text, "file is not a database"],
  ] as const) {
    const before = await Bun.file(path).bytes()
    const app = await openTerminal([...FURROW, "--db", path], { width: 200 })
    cleanups.push(app.close)
    expect(await app.exited).toBe(1)
    await app.until((screen) => screen.trim() === `error: Cannot open the workspace ${path}: ${problem}`, "the error")
    expect(await Bun.file(path).bytes()).toEqual(before)
  }
}, 30_000)

test("a reader that stops early, such as head, causes no error", async () => {
  const path = databasePath()
  const ws = new Workspace(path)
  createWorkspace(ws, { name: "Harbor", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  createIssue(ws, { teamId: ws.all("teams")[0]!.id, title: "Long", description: "Anchor ".repeat(200_000) })
  ws.close()
  const child = Bun.spawn([...FURROW, "export", "--db", path], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
  const reader = child.stdout.getReader()
  await reader.read()
  await reader.cancel()
  expect(await new Response(child.stderr).text()).toBe("")
  expect(await child.exited).toBe(0)
}, 30_000)

test("text from standard input is stored with plain line breaks", async () => {
  const path = databasePath()
  const ws = new Workspace(path)
  createWorkspace(ws, { name: "Harbor", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  const child = Bun.spawn([...FURROW, "issue", "create", "Bell", "--description", "-", "--db", path], {
    stdin: new Blob(["It rings\r\ntwice\r\n"]),
    stdout: "ignore",
  })
  expect(await child.exited).toBe(0)
  ws.sync()
  expect(ws.all("issues")[0]!.description).toBe("It rings\ntwice")
  ws.close()
}, 30_000)

test("an editor that does not exist is reported, and the app goes on", async () => {
  const path = databasePath()
  const ws = new Workspace(path)
  createWorkspace(ws, { name: "Harbor", userName: "Robin Vale", teamName: "Navigation", teamKey: "NAV" })
  ws.close()
  const app = await openTerminal([...FURROW, "--db", path], { env: { VISUAL: "", EDITOR: "no-such-editor" } })
  cleanups.push(app.close)
  await app.until((text) => text.includes("My issues"), "the app")
  app.press("c")
  await app.until((text) => text.includes("New issue"), "the form")
  app.press("ctrl+e")
  await app.until((text) => text.includes('The editor "no-such-editor" could not be started'), "the message")
  expect(app.fullScreen()).toBe(true)
}, 60_000)

test("the editor comes from the environment, and VS Code is told to wait", () => {
  expect(editorCommand({}, "win32")).toEqual(["notepad"])
  expect(editorCommand({ EDITOR: "nano" }, "linux")).toEqual(["nano"])
  expect(editorCommand({ EDITOR: "nano", VISUAL: '"C:\\Program Files\\Code\\code.cmd" -n' }, "win32")).toEqual([
    "C:\\Program Files\\Code\\code.cmd",
    "-n",
    "--wait",
  ])
})
