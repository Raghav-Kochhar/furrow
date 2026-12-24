// Text for a terminal: color, tables, wrapped paragraphs and progress bars. Every line fits `width`, which is infinite
// for a file or another program, so that nothing is cut there.

import type { Progress } from "../core/model.ts"
import type { StatusCategory } from "../core/schema.ts"

const CODES = { bold: 1, dim: 2, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36 }
export type Style = keyof typeof CODES | "plain"

/** Plain text, or text with a style. */
export type Cell = string | [text: string, style: Style]

export interface Column<T> {
  title: string
  cell: (row: T) => Cell
  /** The one column that gets the leftover width. */
  flex?: boolean
  /** On a narrow screen, columns with a higher number disappear first. Columns without a number always stay. */
  drop?: number
}

const GAP = 2
/** Columns are dropped until the flexible column has this much room. */
const COMFORTABLE = 28

export const STATUS_MARKS: Record<StatusCategory, [mark: string, style: Style]> = {
  triage: ["◈", "magenta"],
  backlog: ["⬚", "dim"],
  unstarted: ["▢", "plain"],
  started: ["◧", "yellow"],
  completed: ["■", "green"],
  canceled: ["▨", "dim"],
}

/** Removes escape codes and control characters, so that stored text cannot steer the terminal. */
export function clean(text: string): string {
  // oxlint-disable-next-line no-control-regex
  const control = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g
  return Bun.stripANSI(text).replace(/\r\n?/g, "\n").replace(/\t/g, "  ").replace(control, "")
}

export function oneLine(text: string): string {
  return clean(text).replace(/\s+/g, " ").trim()
}

const styled = (cell: Cell): [string, Style] => (typeof cell === "string" ? [cell, "plain"] : cell)
const cut = (text: string, width: number) => Bun.sliceAnsi(text, 0, Math.max(0, width), "…")

export class Ui {
  constructor(
    private readonly write: (text: string) => void,
    readonly width: number,
    private readonly color: boolean,
  ) {}

  line(text = ""): void {
    this.write(`${text}\n`)
  }

  json(value: unknown): void {
    this.line(JSON.stringify(value, null, 2))
  }

  paint(style: Style, text: string): string {
    return this.color && style !== "plain" && text ? `\x1b[${CODES[style]}m${text}\x1b[0m` : text
  }

  /** Prints a line of styled text, cut at the edge of the screen. */
  row(text: string): void {
    this.line(cut(text, this.width))
  }

  /** Prints wrapped text. A single word that is too long, such as a URL, stays whole so that it can be copied. */
  paragraph(text: string, options: { indent?: number; style?: Style } = {}): void {
    const { indent = 0, style = "plain" } = options
    for (const line of this.wrap(text, this.width - indent)) this.line(" ".repeat(indent) + this.paint(style, line))
  }

  /** Text as lines no longer than `width`. */
  private wrap(text: string, width: number): string[] {
    const options = { hard: false, trim: false }
    return clean(text)
      .trimEnd()
      .split("\n")
      .flatMap((line) => {
        // Without trimming, the text keeps its own indents, but the space at a break starts the next line.
        const [first, ...rest] = Bun.wrapAnsi(line, Math.max(10, width), options).split("\n")
        return [first!.trimEnd(), ...rest.map((part) => part.trim())]
      })
  }

  heading(text: string): void {
    this.line()
    this.line(this.paint("bold", text))
  }

  /** Prints pairs in two aligned columns. The second column wraps. Pairs without a value are left out. */
  pairs(entries: [name: string, value: Cell | null][], options: { indent?: number; nameStyle?: Style } = {}): void {
    const { indent = 0, nameStyle = "dim" } = options
    const shown = entries.filter((entry): entry is [string, Cell] => entry[1] !== null && entry[1] !== "")
    const nameWidth = Math.max(...shown.map(([name]) => Bun.stringWidth(name)))
    for (const [name, value] of shown) {
      const [text, style] = styled(value)
      const start = indent + nameWidth + GAP
      this.wrap(text, this.width - start).forEach((line, i) => {
        const left = i === 0 ? " ".repeat(indent) + this.paint(nameStyle, name) : ""
        const pad = " ".repeat(i === 0 ? start - indent - Bun.stringWidth(name) : start)
        this.line(left + pad + this.paint(style, line))
      })
    }
  }

  /** The lines of a table: a header, then one line for each row. */
  table<T>(rows: readonly T[], columns: Column<T>[]): string[] {
    const widest = Math.max(24, Math.floor(this.width / 6))
    let shown = columns
      .map((column) => {
        const cells = rows.map((row): [string, Style] => {
          const [text, style] = styled(column.cell(row))
          return [column.flex ? oneLine(text) : cut(oneLine(text), widest), style]
        })
        const width = Math.max(...[column.title, ...cells.map(([text]) => text)].map((text) => Bun.stringWidth(text)))
        return { ...column, cells, width }
      })
      .filter((column) => column.flex || column.cells.some(([text]) => text !== ""))
    const flex = shown.find((column) => column.flex)!
    const room = () => this.width - shown.reduce((sum, column) => sum + (column === flex ? 0 : column.width + GAP), 0)
    while (room() < Math.min(flex.width, COMFORTABLE)) {
      const last = shown.reduce((a, b) => ((b.drop ?? 0) > (a.drop ?? 0) ? b : a))
      if (last.drop === undefined) break
      shown = shown.filter((column) => column !== last)
    }
    flex.width = Math.max(1, Math.min(flex.width, room()))

    const render = (cells: [string, Style][]) => {
      const parts = cells.map(([full, style], i) => {
        const text = cut(full, shown[i]!.width)
        return this.paint(style, text) + " ".repeat(shown[i]!.width - Bun.stringWidth(text))
      })
      return cut(parts.join(" ".repeat(GAP)).trimEnd(), this.width)
    }
    return [
      render(shown.map((column) => [column.title, "dim"])),
      ...rows.map((_, i) => render(shown.map((column) => column.cells[i]!))),
    ]
  }

  printTable<T>(rows: readonly T[], columns: Column<T>[]): void {
    for (const line of this.table(rows, columns)) this.line(line)
  }

  /** A progress bar with its numbers: done, then started, then the rest. */
  progress(progress: Progress, size = 20): string {
    if (progress.total === 0) return this.paint("dim", "No issues yet")
    const done = Math.floor((progress.done / progress.total) * size)
    const started = Math.min(size - done, Math.ceil((progress.started / progress.total) * size))
    return [
      this.paint("green", "█".repeat(done)),
      this.paint("yellow", "▒".repeat(started)),
      this.paint("dim", "░".repeat(size - done - started)),
      `  ${progress.done} of ${progress.total} points done`,
    ].join("")
  }
}
