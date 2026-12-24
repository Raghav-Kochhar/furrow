// Runs a program in a real pseudo-terminal and reads its screen through a terminal emulator, the way a user sees it.

import xterm from "@xterm/headless"
import { keyBytes } from "./harness.tsx"

export interface TerminalOptions {
  width?: number
  height?: number
  env?: Record<string, string>
  cwd?: string
}

export async function openTerminal(command: string[], options: TerminalOptions = {}) {
  const { width: cols = 120, height: rows = 34, env = {}, cwd } = options
  const screen = new xterm.Terminal({ cols, rows, allowProposedApi: true })
  let title = ""
  screen.onTitleChange((text) => (title = text))
  const child = Bun.spawn(command, {
    cwd,
    // "bun test" sets NODE_ENV, which a user does not have.
    env: { ...process.env, NODE_ENV: undefined, TERM: "xterm-256color", COLORTERM: "truecolor", ...env },
    terminal: { cols, rows, data: (_terminal, data) => screen.write(data) },
  })
  const terminal = child.terminal!
  // The emulator answers the questions that programs ask a terminal at the start.
  screen.onData((data) => terminal.write(data))

  const text = () =>
    Array.from({ length: rows }, (_, y) => screen.buffer.active.getLine(y)?.translateToString(true) ?? "").join("\n")
  /** Waits until the screen fits, and fails with a picture of the screen when it never does. */
  const until = async (check: (text: string) => boolean, what: string, ms = 15_000) => {
    const end = performance.now() + ms
    while (!check(text())) {
      if (performance.now() > end) throw new Error(`Waited in vain for ${what}. The screen shows:\n${text()}`)
      await Bun.sleep(4)
    }
  }
  return {
    text,
    until,
    title: () => title,
    /** True while a full-screen program covers the shell. */
    fullScreen: () => screen.buffer.active.type === "alternate",
    press(...keys: string[]) {
      for (const key of keys) terminal.write(keyBytes(key))
    },
    exited: child.exited,
    async close() {
      child.kill()
      await child.exited
      terminal.close()
      screen.dispose()
    },
  }
}
