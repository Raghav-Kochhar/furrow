import { useKeyboard } from "@opentui/react"
import { useState } from "react"
import { toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { useSize, useTheme } from "./context.tsx"
import { Canvas, type Painter } from "./kit/canvas.tsx"
import { useProgress } from "./kit/motion.ts"
import { mix } from "./theme/color.ts"
import type { Theme } from "./theme/themes.ts"

// The wordmark in pixels. Two pixel rows make one row of cells.
const LETTERS = [
  ["█████", "█    ", "████ ", "█    ", "█    ", "█    "],
  ["█   █", "█   █", "█   █", "█   █", "█   █", " ███ "],
  ["████ ", "█   █", "████ ", "█ █  ", "█  █ ", "█   █"],
  ["████ ", "█   █", "████ ", "█ █  ", "█  █ ", "█   █"],
  [" ███ ", "█   █", "█   █", "█   █", "█   █", " ███ "],
  ["█     █", "█     █", "█  █  █", "█  █  █", "█ █ █ █", " █   █ "],
]
const PIXELS = Array.from({ length: 6 }, (_, y) => LETTERS.map((letter) => letter[y]).join("  "))
export const WORDMARK_WIDTH = PIXELS[0]!.length
export const WORDMARK_HEIGHT = 3

const WAVES = "▁▂▃▄▃▂"

/**
 * Draws the wordmark with furrows below it. `progress` runs from 0 to 1 while a plough crosses from left to right:
 * behind it the letters stand and the soil lies in waves.
 */
export function drawWordmark(painter: Painter, theme: Theme, left: number, top: number, progress: number): void {
  const plough = progress * (WORDMARK_WIDTH + 14) - 7
  for (let x = 0; x < WORDMARK_WIDTH; x++) {
    const behind = plough - x
    if (behind < 0) continue
    // The letters glow where the plough just passed, then settle.
    const ink = mix(theme.accent, theme.text, Math.min(1, behind / 12))
    for (let row = 0; row < WORDMARK_HEIGHT; row++) {
      const upper = PIXELS[row * 2]![x] === "█"
      const lower = PIXELS[row * 2 + 1]![x] === "█"
      if (upper || lower) painter.text(left + x, top + row, upper && lower ? "█" : upper ? "▀" : "▄", ink)
    }
  }
  for (let line = 0; line < 3; line++) {
    const color = mix(theme.accent, theme.bg, 0.25 + line * 0.25)
    for (let x = -4 + line * 2; x < WORDMARK_WIDTH + 4 - line * 2; x++) {
      if (x > plough) break
      const wave = WAVES[(x + line * 3 + WAVES.length * 4) % WAVES.length]!
      painter.text(left + x, top + WORDMARK_HEIGHT + 1 + line, wave, color)
    }
  }
}

/** True once a day. The animation takes a second, which is too long for every start. */
export function takeSplash(ws: Workspace): boolean {
  const today = toDate(ws.now())
  if (!ws.setting("me", "") || ws.setting("lastSplash", "") === today) return false
  ws.setSetting("lastSplash", today)
  return true
}

const PLOUGH_MS = 850
const FADE_MS = 250

/** The opening animation. Any key skips it, and the key still does its work in the app below. */
export function Splash() {
  const theme = useTheme()
  const { width, height } = useSize()
  const progress = useProgress(PLOUGH_MS)
  const [skipped, setSkipped] = useState(false)
  useKeyboard(() => setSkipped(true))
  if (skipped) return null
  if (progress === 1) return <FadeOut />
  return (
    <box position="absolute" left={0} top={0} width={width} height={height} zIndex={300} backgroundColor={theme.bg}>
      <Canvas width={width} height={height} draw={(painter) => center(painter, theme, progress)} />
    </box>
  )
}

function FadeOut() {
  const theme = useTheme()
  const { width, height } = useSize()
  const fade = useProgress(FADE_MS)
  if (fade === 1) return null
  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width={width}
      height={height}
      zIndex={300}
      opacity={1 - fade}
      backgroundColor={theme.bg}
    >
      <Canvas width={width} height={height} draw={(painter) => center(painter, theme, 1)} />
    </box>
  )
}

function center(painter: Painter, theme: Theme, progress: number): void {
  const left = Math.floor((painter.width - WORDMARK_WIDTH) / 2)
  drawWordmark(painter, theme, left, Math.floor((painter.height - WORDMARK_HEIGHT - 4) / 2), progress)
}
