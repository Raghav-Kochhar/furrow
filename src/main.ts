#!/usr/bin/env bun
// furrow            the app
// furrow NAV-12     the app, opened at an issue
// furrow <command>  the command line, and the MCP server as "furrow mcp"

import { existsSync } from "node:fs"
import { maintainCycles } from "./core/actions/cycles.ts"
import { defaultDbPath } from "./core/db.ts"
import { InputError } from "./core/external.ts"
import { Workspace } from "./core/workspace.ts"

// React reads this when it loads, which is why the app is imported later. Its development build is much slower.
// The built program knows it from the start.
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "production"
  // Bun decided before this line how to compile JSX, and outside of this project's folder it chose the way for
  // development. Such code calls a function that is empty in React's production build.
  Object.assign(require("react/jsx-dev-runtime"), { jsxDEV: require("react/jsx-runtime").jsx })
}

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

function open(path: string): Workspace {
  try {
    return new Workspace(path)
  } catch (error) {
    throw new InputError(`Cannot open the workspace ${path}: ${(error as Error).message}`)
  }
}

/** Opens a workspace that someone set up before. */
function openExisting(path: string): Workspace {
  if (!existsSync(path))
    throw new InputError(`There is no workspace at ${path} yet. Run furrow without a command to set it up`)
  const ws = open(path)
  if (!ws.setting("me", "")) throw new InputError("This workspace is empty. Run furrow without a command to set it up")
  maintainCycles(ws, ws.now())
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
  let ws: Workspace
  try {
    ws = command === undefined ? open(path) : openExisting(path)
  } catch (error) {
    fail((error as Error).message, 1)
  }
  const { runApp } = await import("./tui/run.tsx")
  await runApp(ws, command)
} else {
  const { runCli } = await import("./cli/cli.ts")
  const { Ui } = await import("./cli/ui.ts")
  // The reader of a pipe, such as "head", may leave before everything is written.
  process.stdout.on("error", () => process.exit())
  const uiFor = (stream: NodeJS.WriteStream) =>
    new Ui(
      (text) => void stream.write(text),
      stream.isTTY ? stream.columns : Infinity,
      stream.isTTY && !process.env.NO_COLOR,
    )
  let ws: Workspace | undefined
  process.exitCode = await runCli(rest, {
    ui: uiFor(process.stdout),
    errors: uiFor(process.stderr),
    readInput: async () => (await Bun.stdin.text()).replaceAll("\r\n", "\n"),
    openWorkspace: () => (ws = openExisting(path)),
  })
  ws?.close()
}
