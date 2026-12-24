// Draws a captured screen as an image. Box and block characters are drawn as shapes, as terminals do, so lines
// join without gaps. Other characters come from an installed monospace font.

import { GlobalFonts, createCanvas, type Canvas, type SKRSContext2D } from "@napi-rs/canvas"
import { TextAttributes, type CapturedFrame, type RGBA } from "@opentui/core"
import { existsSync } from "node:fs"
import { join } from "node:path"

const local = join(process.env.LOCALAPPDATA ?? "", "Microsoft", "Windows", "Fonts")
/** The first family whose files exist is used: [regular, bold]. */
const FONT_FILES: [string, string][] = [
  [join(local, "OpenMono-Regular.ttf"), join(local, "OpenMono-Bold.ttf")],
  ["C:\\Windows\\Fonts\\consola.ttf", "C:\\Windows\\Fonts\\consolab.ttf"],
  ["/System/Library/Fonts/Menlo.ttc", "/System/Library/Fonts/Menlo.ttc"],
  ["/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"],
]
const found = FONT_FILES.find(([regular]) => existsSync(regular))
if (!found) throw new Error("No monospace font found. Add one to FONT_FILES in tools/raster.ts")
GlobalFonts.registerFromPath(found[0], "FurrowMono")
GlobalFonts.registerFromPath(found[1], "FurrowMonoBold")
for (const symbols of ["C:\\Windows\\Fonts\\seguisym.ttf", "C:\\Windows\\Fonts\\seguiemj.ttf"]) {
  if (existsSync(symbols))
    GlobalFonts.registerFromPath(symbols, symbols.includes("emj") ? "FurrowEmoji" : "FurrowSymbols")
}

const css = (color: RGBA) => {
  const [r, g, b, a] = color.toInts()
  return `rgba(${r},${g},${b},${a / 255})`
}

/** Fractions of a cell that block characters cover: x, y, width, height. */
const BLOCKS: Record<string, [number, number, number, number]> = {
  "█": [0, 0, 1, 1],
  "▉": [0, 0, 7 / 8, 1],
  "▊": [0, 0, 3 / 4, 1],
  "▋": [0, 0, 5 / 8, 1],
  "▌": [0, 0, 1 / 2, 1],
  "▍": [0, 0, 3 / 8, 1],
  "▎": [0, 0, 1 / 4, 1],
  "▏": [0, 0, 1 / 8, 1],
  "▐": [1 / 2, 0, 1 / 2, 1],
  "▀": [0, 0, 1, 1 / 2],
  "▔": [0, 0, 1, 1 / 8],
  "▕": [7 / 8, 0, 1 / 8, 1],
  ...Object.fromEntries([..."▁▂▃▄▅▆▇"].map((char, i) => [char, [0, 1 - (i + 1) / 8, 1, (i + 1) / 8]])),
}

/** Which arms a box character has: up, right, down, left. 1 is thin, 2 is thick and 3 is a rounded corner. */
const LINES: Record<string, [number, number, number, number]> = {
  "─": [0, 1, 0, 1],
  "│": [1, 0, 1, 0],
  "━": [0, 2, 0, 2],
  "┃": [2, 0, 2, 0],
  "┌": [0, 1, 1, 0],
  "┐": [0, 0, 1, 1],
  "└": [1, 1, 0, 0],
  "┘": [1, 0, 0, 1],
  "├": [1, 1, 1, 0],
  "┤": [1, 0, 1, 1],
  "┬": [0, 1, 1, 1],
  "┴": [1, 1, 0, 1],
  "┼": [1, 1, 1, 1],
  "┍": [0, 2, 1, 0],
  "┑": [0, 0, 1, 2],
  "╭": [0, 3, 3, 0],
  "╮": [0, 0, 3, 3],
  "╰": [3, 3, 0, 0],
  "╯": [3, 0, 0, 3],
}

/** Geometric symbols, centered at (x, y) and `r` from center to edge. Fonts disagree about their size. */
const SHAPES: Record<string, (g: SKRSContext2D, x: number, y: number, r: number) => void> = {
  "■": (g, x, y, r) => g.fillRect(x - r, y - r, r * 2, r * 2),
  "▢": (g, x, y, r) => frame(g, x, y, r),
  "◧": (g, x, y, r) => (frame(g, x, y, r), g.fillRect(x - r, y - r, r, r * 2)),
  "◫": (g, x, y, r) => (frame(g, x, y, r), g.fillRect(x - 0.7, y - r, 1.4, r * 2)),
  "▣": (g, x, y, r) => (frame(g, x, y, r), g.fillRect(x - r * 0.5, y - r * 0.5, r, r)),
  "⬚": (g, x, y, r) => {
    g.setLineDash([1.6, 1.6])
    frame(g, x, y, r)
    g.setLineDash([])
  },
  "▨": (g, x, y, r) => {
    frame(g, x, y, r)
    stroke(g, [
      [x - r, y + r],
      [x + r, y - r],
    ])
  },
  "◆": (g, x, y, r) => fill(g, diamond(x, y, r * 1.15)),
  "◇": (g, x, y, r) => stroke(g, [...diamond(x, y, r * 1.1), [x, y - r * 1.1]]),
  "◈": (g, x, y, r) => (stroke(g, [...diamond(x, y, r * 1.1), [x, y - r * 1.1]]), fill(g, diamond(x, y, r * 0.55))),
  "▲": (g, x, y, r) =>
    fill(g, [
      [x, y - r],
      [x + r, y + r * 0.8],
      [x - r, y + r * 0.8],
    ]),
  "▼": (g, x, y, r) =>
    fill(g, [
      [x, y + r],
      [x + r, y - r * 0.8],
      [x - r, y - r * 0.8],
    ]),
  "▾": (g, x, y, r) =>
    fill(g, [
      [x, y + r * 0.6],
      [x + r * 0.8, y - r * 0.5],
      [x - r * 0.8, y - r * 0.5],
    ]),
  "▸": (g, x, y, r) =>
    fill(g, [
      [x + r * 0.7, y],
      [x - r * 0.5, y - r * 0.8],
      [x - r * 0.5, y + r * 0.8],
    ]),
  "◂": (g, x, y, r) =>
    fill(g, [
      [x - r * 0.7, y],
      [x + r * 0.5, y - r * 0.8],
      [x + r * 0.5, y + r * 0.8],
    ]),
  "▰": (g, x, y, r) =>
    fill(g, [
      [x - r * 0.6, y - r * 0.7],
      [x + r, y - r * 0.7],
      [x + r * 0.6, y + r * 0.7],
      [x - r, y + r * 0.7],
    ]),
  "▱": (g, x, y, r) =>
    stroke(g, [
      [x - r * 0.6, y - r * 0.7],
      [x + r, y - r * 0.7],
      [x + r * 0.6, y + r * 0.7],
      [x - r, y + r * 0.7],
      [x - r * 0.6, y - r * 0.7],
    ]),
  "●": (g, x, y, r) => disc(g, x, y, r),
  "•": (g, x, y, r) => disc(g, x, y, r * 0.6),
}

type Point = [number, number]

function trace(g: SKRSContext2D, points: Point[]): void {
  g.beginPath()
  points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)))
}

function fill(g: SKRSContext2D, points: Point[]): void {
  trace(g, points)
  g.fill()
}

function stroke(g: SKRSContext2D, points: Point[]): void {
  g.lineWidth = 1.4
  trace(g, points)
  g.stroke()
}

function frame(g: SKRSContext2D, x: number, y: number, r: number): void {
  g.lineWidth = 1.4
  g.strokeRect(x - r + 0.7, y - r + 0.7, r * 2 - 1.4, r * 2 - 1.4)
}

function disc(g: SKRSContext2D, x: number, y: number, r: number): void {
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
}

const diamond = (x: number, y: number, r: number): Point[] => [
  [x, y - r],
  [x + r, y],
  [x, y + r],
  [x - r, y],
]

export interface RasterOptions {
  /** Font size in pixels. The cell is 0.6 by 1.3 of it. */
  size?: number
  padding?: number
  /** Draws the text cursor. */
  cursor?: string
}

/** Draws a series of screens of one size. Rows that did not change since the last screen are kept. */
export function createRasterizer(cols: number, rows: number, options: RasterOptions = {}) {
  const { size = 20, padding = 0 } = options
  const w = Math.round(size * 0.6)
  const h = Math.round(size * 1.3)
  const baseline = Math.round(h * 0.76)
  const canvas = createCanvas(cols * w + padding * 2, rows * h + padding * 2)
  const g = canvas.getContext("2d")
  g.textBaseline = "alphabetic"
  const drawn: string[] = []

  const drawRow = (line: CapturedFrame["lines"][number], y: number) => {
    let column = 0
    for (const span of line.spans) {
      const inverse = (span.attributes & TextAttributes.INVERSE) !== 0
      const [ink, paper] = inverse ? [span.bg, span.fg] : [span.fg, span.bg]
      g.fillStyle = css(paper)
      g.fillRect(padding + column * w, y, span.width * w, h)
      g.fillStyle = css(ink)
      g.strokeStyle = css(ink)
      const bold = (span.attributes & TextAttributes.BOLD) !== 0
      const italic = (span.attributes & TextAttributes.ITALIC) !== 0
      g.font = `${italic ? "italic " : ""}${size}px ${bold ? "FurrowMonoBold" : "FurrowMono"}, FurrowSymbols, FurrowEmoji`
      const start = column
      for (const { segment } of new Intl.Segmenter().segment(span.text)) {
        const cells = Bun.stringWidth(segment)
        if (segment !== " " && cells > 0) drawGlyph(g, segment, padding + column * w, y, w * cells, h, baseline)
        column += cells
      }
      const rule = (at: number) => g.fillRect(padding + start * w, y + at, (column - start) * w, 1.5)
      if (span.attributes & TextAttributes.UNDERLINE) rule(baseline + 3)
      if (span.attributes & TextAttributes.STRIKETHROUGH) rule(Math.round(h * 0.53))
    }
  }

  const draw = (screen: CapturedFrame): Canvas => {
    const [cursorX, cursorY] = screen.cursor
    const corner = screen.lines[0]?.spans[0]
    if (corner && padding > 0 && drawn.length === 0) {
      g.fillStyle = css(corner.bg)
      g.fillRect(0, 0, canvas.width, canvas.height)
    }
    screen.lines.forEach((line, row) => {
      const cursor = options.cursor && row === cursorY && cursorX >= 0 ? cursorX : -1
      const key = `${cursor} ${line.spans.map((span) => `${span.text}\0${css(span.fg)}${css(span.bg)}${span.attributes}`).join("\0")}`
      if (drawn[row] === key) return
      drawn[row] = key
      const y = padding + row * h
      g.save()
      g.beginPath()
      g.rect(0, y, canvas.width, h)
      g.clip()
      drawRow(line, y)
      if (cursor >= 0) {
        g.fillStyle = options.cursor!
        g.fillRect(padding + cursor * w, y + 2, 2.5, h - 4)
      }
      g.restore()
    })
    return canvas
  }
  return { canvas, draw }
}

/** One screen as an image. */
export function rasterize(screen: CapturedFrame, options: RasterOptions = {}): Canvas {
  return createRasterizer(screen.cols, screen.rows, options).draw(screen)
}

function drawGlyph(g: SKRSContext2D, char: string, x: number, y: number, w: number, h: number, baseline: number): void {
  const block = BLOCKS[char]
  if (block) return g.fillRect(x + block[0] * w, y + block[1] * h, block[2] * w, block[3] * h)
  const arms = LINES[char]
  if (arms) return drawLines(g, arms, x, y, w, h)
  const shape = SHAPES[char]
  if (shape) return shape(g, x + w / 2, y + baseline - h * 0.23, w * 0.46)
  // A symbol from a wider fallback font is squeezed into its cells, as terminals do.
  const natural = g.measureText(char).width
  const scale = natural > w * 1.05 ? w / natural : 1
  if (scale === 1) return g.fillText(char, x + (w - natural) / 2, y + baseline)
  g.save()
  g.translate(x, y + baseline)
  g.scale(scale, scale)
  g.fillText(char, 0, 0)
  g.restore()
}

function drawLines(
  g: SKRSContext2D,
  [up, right, down, left]: [number, number, number, number],
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const [cx, cy] = [x + w / 2, y + h / 2]
  if ([up, right, down, left].includes(3)) {
    const radius = w / 2
    const [dx, dy] = [right ? 1 : -1, down ? 1 : -1]
    g.lineWidth = 1.6
    g.beginPath()
    g.moveTo(cx, dy > 0 ? y + h : y)
    g.lineTo(cx, cy + dy * radius)
    g.quadraticCurveTo(cx, cy, cx + dx * radius, cy)
    g.stroke()
    return
  }
  const thickness = (arm: number) => (arm === 2 ? 3.2 : 1.6)
  if (up) g.fillRect(cx - thickness(up) / 2, y, thickness(up), h / 2 + 0.8)
  if (down) g.fillRect(cx - thickness(down) / 2, cy - 0.8, thickness(down), h / 2 + 0.8)
  if (left) g.fillRect(x, cy - thickness(left) / 2, w / 2 + 0.8, thickness(left))
  if (right) g.fillRect(cx - 0.8, cy - thickness(right) / 2, w / 2 + 0.8, thickness(right))
}
