// Runs the real app without a terminal, for tests, screenshots and the demo recording. Time only moves when the
// caller moves it, so animations and timers give the same result every time.

import { ManualClock, createTestRenderer } from "@opentui/core/testing"
import { act } from "react"
import { buildSample } from "../src/sample/build.ts"
import { Workspace } from "../src/core/workspace.ts"
import { mountApp } from "../src/tui/app.tsx"
import type { Route } from "../src/tui/state.ts"

/** A Thursday morning in the middle of a cycle. */
export const SAMPLE_NOW = new Date(2026, 11, 24, 9, 30).getTime()

const samples = new Map<number, ReturnType<typeof buildSample>>()

/** The sample workspace for a point in time. Rows never change in place, so every app can share them. */
function sampleFor(now: number): ReturnType<typeof buildSample> {
  let tables = samples.get(now)
  if (!tables) samples.set(now, (tables = buildSample(now)))
  return tables
}

export interface HarnessOptions {
  width?: number
  height?: number
  now?: number
  theme?: string
  /** Off by default, so that a frame shows the final state. */
  motion?: boolean
  /** Plays the opening animation. */
  splash?: boolean
  start?: (ws: Workspace) => Route
  /** A prepared workspace. The harness closes it. Without one, the sample workspace is loaded into memory. */
  ws?: Workspace
}

const NAMED: Record<string, string> = {
  return: "\r",
  escape: "\x1b",
  tab: "\t",
  space: " ",
  backspace: "\x7f",
  up: "\x1b[A",
  down: "\x1b[B",
  right: "\x1b[C",
  left: "\x1b[D",
  home: "\x1b[H",
  end: "\x1b[F",
  delete: "\x1b[3~",
  pageup: "\x1b[5~",
  pagedown: "\x1b[6~",
}

/** The bytes a terminal sends for "s", "shift+p", "ctrl+k", "alt+up" or "return". */
export function keyBytes(key: string): string {
  if (key.length === 1) return key
  const parts = key.split("+")
  const name = parts.pop()!
  const [shift, alt, ctrl] = ["shift", "alt", "ctrl"].map((modifier) => parts.includes(modifier))
  const code = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0)
  const special = NAMED[name]
  if (special) {
    if (code === 1) return special
    if (name === "tab" && shift) return "\x1b[Z"
    const arrow = /^\x1b\[([A-H])$/.exec(special)
    if (arrow) return `\x1b[1;${code}${arrow[1]}`
    const tilde = /^\x1b\[(\d)~$/.exec(special)
    if (tilde) return `\x1b[${tilde[1]};${code}~`
    return alt ? `\x1b${special}` : special
  }
  const letter = shift ? name.toUpperCase() : name
  const base = ctrl ? String.fromCharCode(name.toUpperCase().charCodeAt(0) & 31) : letter
  return alt ? `\x1b${base}` : base
}

export async function openApp(options: HarnessOptions = {}) {
  const { width = 140, height = 40, now: startTime = SAMPLE_NOW, motion = false } = options
  const clock = new ManualClock()
  const now = () => startTime + clock.now()
  const ws = options.ws ?? new Workspace(":memory:")
  ws.now = now
  if (!options.ws) ws.replaceAll("Loaded the sample workspace", sampleFor(startTime))
  ws.setSetting("motion", motion)
  if (options.theme) ws.setSetting("theme", options.theme)

  const setup = await createTestRenderer({ width, height, clock, autoFocus: false, exitOnCtrlC: false })
  const { renderer } = setup
  const errors: unknown[] = []
  renderer.on("render:error", (event: { error: unknown }) => errors.push(event.error))
  const copied: string[] = []
  const opened: string[] = []
  const log = { copied, opened, quits: 0 }
  // React runs updates right away inside act, so a frame after a key press is complete.
  const flag = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  flag.IS_REACT_ACT_ENVIRONMENT = true
  let app!: ReturnType<typeof mountApp>
  await act(async () => {
    app = mountApp({
      renderer,
      ws,
      start: options.start?.(ws),
      splash: options.splash,
      copy: async (text) => void copied.push(text),
      openUrl: async (url) => void opened.push(url),
      editText: async (text) => `${text}\nEdited outside`,
      quit: () => void log.quits++,
    })
  })

  const draw = async () => {
    await act(async () => {
      await setup.renderOnce()
    })
    if (errors.length > 0) throw errors[0]
  }
  /** Moves time forward in frames of `step` milliseconds and draws each one. */
  const advance = async (ms: number, step = 33, onFrame?: () => void) => {
    for (let passed = 0; passed < ms; passed += step) {
      await act(async () => {
        clock.advance(step)
      })
      await draw()
      onFrame?.()
    }
  }
  const send = async (bytes: string) => {
    await act(async () => {
      renderer.stdin.emit("data", Buffer.from(bytes))
      // A lone escape byte waits for a possible longer sequence.
      if (bytes === "\x1b") clock.advance(60)
    })
    await draw()
  }
  await draw()

  return {
    ws,
    ui: app.ui,
    keymap: app.keymap,
    renderer,
    clock,
    now,
    log,
    draw,
    advance,
    /** Presses keys one after another: press("g", "i") or press("ctrl+k"). */
    async press(...keys: string[]) {
      for (const key of keys) await send(keyBytes(key))
    },
    async type(text: string) {
      for (const char of text) await send(char)
    },
    /** Runs a change that does not come from the keyboard or mouse, and draws the result. */
    async run(change: () => unknown) {
      await act(async () => change())
      await draw()
    },
    async click(x: number, y: number) {
      await act(async () => setup.mockMouse.click(x, y, 0, { delayMs: 0 }))
      await draw()
    },
    mouse: setup.mockMouse,
    /** The screen as plain text. */
    frame: () => setup.captureCharFrame(),
    /** The screen with colors. */
    capture: () => setup.captureSpans(),
    async resize(columns: number, rows: number) {
      await act(async () => setup.resize(columns, rows))
      await draw()
    },
    async close() {
      await act(async () => app.unmount())
      renderer.destroy()
      ws.close()
      flag.IS_REACT_ACT_ENVIRONMENT = false
    },
  }
}

export type Harness = Awaited<ReturnType<typeof openApp>>
