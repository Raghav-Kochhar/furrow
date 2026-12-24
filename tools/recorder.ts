// Records the app as a video. Time in the app only moves when the recorder takes a picture, so the result is smooth
// on any machine and the same every time.

import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas"
import { themeById } from "../src/tui/theme/themes.ts"
import type { Harness } from "./harness.tsx"
import { createRasterizer } from "./raster.ts"

const FPS = 30
const FRAME_MS = 1000 / FPS

export interface RecorderOptions {
  out: string
  cols: number
  rows: number
  /** Font size of the terminal text in pixels. */
  size?: number
}

/** Keys as people read them on a keyboard. */
const KEY_CAPS: Record<string, string> = {
  return: "enter",
  escape: "esc",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
}

function capName(key: string): string {
  return key
    .split("+")
    .map((part) => KEY_CAPS[part] ?? part)
    .join(" + ")
}

export function createRecorder(app: Harness, { out, cols, rows, size = 18 }: RecorderOptions) {
  const screen = createRasterizer(cols, rows, { size, cursor: "#ffffff" })
  const [margin, bar] = [28, 74]
  // Video encoders need even sizes.
  const even = (n: number) => n + (n % 2)
  const width = even(screen.canvas.width + margin * 2)
  const height = even(screen.canvas.height + margin + bar)
  const picture = createCanvas(width, height)
  const g = picture.getContext("2d")
  const encoder = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-loglevel",
      "error",
      "-f",
      "rawvideo",
      "-pixel_format",
      "rgba",
      "-video_size",
      `${width}x${height}`,
      "-framerate",
      String(FPS),
      "-i",
      "-",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      out,
    ],
    { stdin: "pipe", stdout: "ignore", stderr: "inherit" },
  )
  let caption = ""
  let caps: { text: string; until: number }[] = []
  let frames = 0

  const drawBar = (g: SKRSContext2D) => {
    const theme = themeById(app.ui.get().themeId)
    g.fillStyle = theme.well
    g.fillRect(0, 0, width, height)
    g.textBaseline = "middle"
    const middle = height - bar / 2 + 2
    g.font = "24px FurrowMonoBold"
    g.fillStyle = theme.text
    g.fillText(caption, margin, middle)
    let x = width - margin
    g.font = "20px FurrowMono"
    for (const cap of caps.toReversed()) {
      const w = g.measureText(cap.text).width + 24
      x -= w
      g.fillStyle = theme.raised
      g.strokeStyle = theme.accent
      g.lineWidth = 1.5
      g.beginPath()
      g.roundRect(x, middle - 18, w, 36, 7)
      g.fill()
      g.stroke()
      g.fillStyle = theme.accent
      g.fillText(cap.text, x + 12, middle + 1)
      x -= 10
    }
  }
  const snap = async () => {
    caps = caps.filter((cap) => cap.until > frames)
    drawBar(g)
    // The terminal only shows its cursor while a text field has the focus.
    const cursor = app.renderer.currentFocusedEditor ? app.capture().cursor : ([-1, -1] as [number, number])
    g.drawImage(screen.draw({ ...app.capture(), cursor }), Math.floor((width - screen.canvas.width) / 2), margin)
    await encoder.stdin.write(new Uint8Array(g.getImageData(0, 0, width, height).data.buffer))
    if (++frames % 15 === 0) await encoder.stdin.flush()
  }
  /** Lets time pass. */
  const wait = async (ms: number) => {
    for (let i = 0; i < Math.round(ms / FRAME_MS); i++) {
      await app.advance(1, FRAME_MS)
      await snap()
    }
  }
  return {
    wait,
    /** The line of text below the terminal. */
    say(text: string) {
      caption = text
    },
    /** Presses keys at a readable pace and shows them as key caps. */
    async press(keys: string, pause = 260) {
      for (const key of keys.split(" ")) {
        caps = [...caps.slice(-3), { text: capName(key), until: frames + FPS }]
        await app.press(key)
        await wait(pause)
      }
    },
    /** Types text at the speed of a quick typist. */
    async type(text: string, pause = 45) {
      for (const char of text) {
        await app.type(char)
        await wait(pause)
      }
    },
    async finish(): Promise<{ seconds: number; width: number; height: number }> {
      await encoder.stdin.end()
      const code = await encoder.exited
      if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`)
      return { seconds: frames / FPS, width, height }
    },
  }
}

export type Recorder = ReturnType<typeof createRecorder>
