#!/usr/bin/env bun
// furrow            the app
// furrow NAV-12     the app, opened at an issue
// furrow mcp        the MCP server
// furrow <command>  the command line

import { existsSync } from "node:fs"
import { maintainCycles } from "./core/actions/cycles.ts"
import { defaultDbPath } from "./core/db.ts"
import { InputError } from "./core/external.ts"
import { Workspace } from "./core/workspace.ts"

// React reads this when it loads, which is why the app is imported later. Its development build is much slower.
process.env.NODE_ENV ??= "production"

/** Removes "--db PATH" from the arguments, wherever it stands. */
function takeDbOption(args: string[]): { path: string | undefined; rest: string[] } {
  const at = args.findIndex((arg) => arg === "--db" || arg.startsWith("--db="))
  if (at < 0) return { path: process.env.FURROW_DB || defaultDbPath(), rest: args }
  const inline = args[at]!.startsWith("--db=")
  return {
    path: (inline ? args[at]!.slice("--db=".length) : args[at + 1]) || undefined,
    rest: args.toSpliced(at, inline ? 1 : 2),
  }
}

/** Opens a workspace that someone set up before. */
function openExisting(path: string): Workspace {
  if (!existsSync(path)) throw new InputError("There is no workspace yet. Run furrow without a command to set one up")
  const ws = new Workspace(path)
  if (!ws.setting("me", "")) throw new InputError("This workspace is empty. Run furrow without a command to set it up")
  maintainCycles(ws, Date.now())
  return ws
}

function fail(message: string, code: number): never {
  console.error(`error: ${message}`)
  process.exit(code)
}

const { path, rest } = takeDbOption(process.argv.slice(2))
if (!path) fail("--db needs the path of a workspace file", 2)
const [command] = rest

if (command === undefined || (rest.length === 1 && /^[a-z][a-z0-9]*-\d+$/i.test(command))) {
  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    fail("The app needs a terminal. In scripts, use a command such as: furrow issue list --json", 2)
  }
  const { runApp } = await import("./tui/run.tsx")
  await runApp(path, command)
} else if (command === "mcp") {
  const { serveMcp } = await import("./mcp/server.ts")
  let ws: Workspace
  try {
    ws = openExisting(path)
  } catch (error) {
    fail((error as Error).message, 1)
  }
  await serveMcp(ws)
  ws.close()
} else {
  const { runCli } = await import("./cli/cli.ts")
  let ws: Workspace | undefined
  process.exitCode = await runCli(rest, {
    out: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(text),
    color: process.stdout.isTTY === true && !process.env.NO_COLOR,
    width: process.stdout.columns ?? 100,
    readInput: () => Bun.stdin.text(),
    openWorkspace: () => (ws = openExisting(path)),
    now: Date.now,
  })
  ws?.close()
}
