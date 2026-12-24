// Runs the app in a real terminal and gives it what only a terminal and an operating system have: the clipboard,
// the browser, an external editor, and a clean way out.

import {
  createCliRenderer,
  createClipboard,
  createHostClipboard,
  createRendererClipboardAdapter,
  type CliRenderer,
  type Selection,
} from "@opentui/core"
import { appendFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { unreadCount } from "../core/actions/organize.ts"
import type { Workspace } from "../core/workspace.ts"
import { openInBrowser } from "../github/sync.ts"
import { mountApp, routeForKey } from "./app.tsx"
import { startPullRequestSync } from "./pull-requests.ts"
import { takeSplash } from "./splash.tsx"
import { themeById } from "./theme/themes.ts"

/** The command of the user's editor, split into words. Quotes keep a path with spaces together. */
export function editorCommand(env: Record<string, string | undefined>, platform: string): string[] {
  const text = env.VISUAL || env.EDITOR || (platform === "win32" ? "notepad" : "vi")
  const words = [...text.matchAll(/"([^"]+)"|(\S+)/g)].map((match) => match[1] ?? match[2]!)
  // Visual Studio Code returns at once unless it is told to wait for the file to close.
  const isCode = /(^|[\\/])code(-insiders)?(\.cmd|\.exe)?$/i.test(words[0]!)
  return isCode && !words.includes("--wait") ? [...words, "--wait"] : words
}

/** Gives the terminal to the user's editor until it closes. Returns null when the text did not change. */
async function editText(renderer: CliRenderer, text: string, fileName: string): Promise<string | null> {
  const folder = mkdtempSync(join(tmpdir(), "furrow-"))
  const file = join(folder, fileName)
  const command = editorCommand(process.env, process.platform)
  try {
    await Bun.write(file, text)
    await renderer.suspend()
    try {
      await Bun.spawn([...command, file], { stdin: "inherit", stdout: "inherit", stderr: "inherit" }).exited
    } catch {
      throw new Error(`The editor "${command[0]}" could not be started. Set EDITOR to the one you use`)
    } finally {
      await renderer.resume()
    }
    const edited = (await Bun.file(file).text()).replaceAll("\r\n", "\n").trimEnd()
    return edited === text.trimEnd() ? null : edited
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Shows the app until the user quits. `key` names an issue to start with. */
export async function runApp(ws: Workspace, key?: string): Promise<void> {
  const start = key ? routeForKey(ws, key) : undefined
  if (start === null) {
    ws.close()
    console.error(`error: There is no issue "${key}"`)
    process.exit(1)
  }
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    autoFocus: false,
    consoleMode: "disabled",
    backgroundColor: themeById(ws.setting("theme", "")).bg,
  })
  const clipboard = createClipboard({ host: createHostClipboard(), terminal: createRendererClipboardAdapter(renderer) })
  const copy = async (text: string) => {
    const { host, terminal } = await clipboard.writeText(text, { destination: "best-available" })
    if (host.status !== "written" && terminal.status !== "attempted") throw new Error("No clipboard took the text")
  }
  const logError = (error: unknown) => {
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error)
    appendFileSync(join(dirname(ws.db.filename), "furrow.log"), `${new Date().toISOString()} ${detail}\n\n`)
  }
  renderer.on("render:error", ({ error }: { error: unknown }) => logError(error))

  const { ui, unmount } = mountApp({
    renderer,
    ws,
    start: start ?? undefined,
    splash: takeSplash(ws),
    copy,
    openUrl: openInBrowser,
    editText: (text, fileName) =>
      editText(renderer, text, fileName).catch((error: Error) => {
        ui.toast(error.message, { tone: "danger" })
        return null
      }),
    onError: logError,
    quit: () => renderer.destroy(),
  })

  const showTitle = () => {
    const unread = ws.setting("me", "") ? unreadCount(ws, Date.now()) : 0
    renderer.setTerminalTitle(unread > 0 ? `Furrow (${unread})` : "Furrow")
  }
  showTitle()
  const stopTitle = ws.subscribe(showTitle)
  const stopSync = startPullRequestSync(ws, ui, renderer.clock)
  renderer.on("selection", (selection: Selection) => {
    const text = selection.getSelectedText()
    if (text.trim()) void copy(text).then(() => ui.toast("Copied the selection"), logError)
  })

  // Quitting, closing the window and a stop signal all end here.
  await new Promise<void>((resolve) => renderer.once("destroy", resolve))
  stopSync()
  stopTitle()
  unmount()
  await clipboard.dispose().catch(logError)
  await renderer.closed.catch(logError)
  ws.close()
  process.exit(0)
}
