import type { MouseEvent } from "@opentui/core"
import { useRef } from "react"
import { healthOf } from "../../../core/model.ts"
import type { Hue } from "../../../core/schema.ts"
import { DAY, clamp, formatDate } from "../../../core/util.ts"
import { useSize, useTheme, useToday, useWorkspace } from "../../context.tsx"
import { avatarSeg, healthSegs, projectGlyph } from "../../kit/glyphs.ts"
import { Canvas, type Painter } from "../../kit/canvas.tsx"
import { Line, cutText, textWidth, type Seg, type Segs } from "../../kit/line.tsx"
import { Scrollbar } from "../../kit/virtual-list.tsx"
import { mix } from "../../theme/color.ts"
import type { Theme } from "../../theme/themes.ts"
import type { Plan, Shift } from "./plan.ts"
import { barCells, cellOf, dayNumber, headerOf, isWeekend, lastCellOf, type Scale, type Tone } from "./scale.ts"

export type ChartRow =
  | { kind: "group"; id: string; name: string; icon: Seg; hue: Hue; target: string | null; plans: Plan[] }
  | { kind: "project"; id: string; plan: Plan }

/** A place on the chart that the mouse pressed. */
export interface Grab {
  projectId: string
  /** The part of the bar under the mouse, or null next to it. */
  grip: Shift["grip"] | null
  x: number
}

interface ChartProps {
  rows: ChartRow[]
  /** Rows of cells per project: 1 for the bar alone, 2 with the milestones below it, 3 with some air. */
  lines: number
  scale: Scale
  /** The width of the column with the names. */
  side: number
  /** What stands above that column. */
  corner?: Segs
  /** What stands below a project's name. */
  detail?: "lead" | "team"
  /** The project with the cursor. */
  current?: string
  onPoint?: (projectId: string) => void
  onOpen?: (projectId: string) => void
  onGrab?: (grab: Grab) => void
  /** The mouse moved to this column with the button down. */
  onDrag?: (x: number) => void
  onRelease?: () => void
  onWheel?: (direction: "up" | "down" | "left" | "right") => void
}

const HEADER = 2
/** A day number in words: "Jan 17". */
export const dateText = (day: number, today: string) =>
  formatDate(new Date(day * DAY).toISOString().slice(0, 10), today)

/** Projects as bars on a timeline, next to a column with their names. */
export function RoadmapChart({ rows, lines, scale, side, corner = [], detail = "lead", current, ...on }: ChartProps) {
  const ws = useWorkspace()
  const theme = useTheme()
  const today = useToday()
  const { width, height } = useSize()
  const body = height - HEADER
  const top = useRef(0)

  let total = 0
  const placed = rows.map((row) => {
    const y = total
    total += row.kind === "group" ? 1 : lines
    return { row, y }
  })
  const at = placed.find(({ row }) => row.kind === "project" && row.id === current)
  // One more row on each side keeps the heading or the next project in view.
  if (at) top.current = clamp(top.current, at.y + lines + 1 - body, at.y - 1)
  top.current = clamp(top.current, 0, Math.max(0, total - body))
  const first = top.current
  const scrollable = total > body
  const chart = width - side - (scrollable ? 1 : 0)
  /** The row at a height, and which of its lines that is. */
  const rowAt = (y: number) => {
    const found = placed.findLast((entry) => entry.y <= y + first)
    return found && y + first < total ? { row: found.row, line: y + first - found.y } : undefined
  }

  const press = (event: MouseEvent) => {
    const row = rowAt(event.y - event.currentTarget!.y)?.row
    if (event.button !== 0 || row?.kind !== "project") return
    const x = event.x - event.currentTarget!.x
    const { span } = row.plan
    const from = span ? cellOf(scale, span.start) : 0
    const to = span ? Math.max(from, lastCellOf(scale, span.end)) : 0
    const grip = !span || x < from || x > to + 1 ? null : x >= to && to > from ? "end" : x <= to ? "bar" : null
    on.onGrab?.({ projectId: row.id, grip, x: event.x })
  }
  return (
    <box
      flexDirection="row"
      width={width}
      height={height}
      onMouseScroll={(event: MouseEvent) => {
        if (on.onWheel && event.scroll) {
          event.stopPropagation()
          on.onWheel(event.scroll.direction)
        }
      }}
    >
      <box flexDirection="column" width={side} height={height}>
        <Line width={side} segs={[{ text: "  " }, ...corner]} />
        <Line width={side} segs={[]} />
        {Array.from({ length: body }, (_, y) => {
          const found = rowAt(y)
          if (!found) return <Line key={y} width={side} segs={[]} />
          const { row, line } = found
          if (row.kind === "group")
            return (
              <Line
                key={y}
                width={side}
                segs={[{ text: " " }, row.icon, { text: ` ${row.name}`, bold: true, grow: true }, { text: " " }]}
              />
            )
          const { project } = row.plan
          const chosen = row.id === current
          const lead = ws.get("users", project.leadId)
          const health = healthOf(ws, project.id)
          const segs: Segs[] = [
            [
              { text: chosen ? " ▸ " : "   ", fg: theme.accent, bold: true },
              projectGlyph(theme, project),
              { text: ` ${project.name}`, grow: true, bold: chosen },
              { text: " " },
              health ? healthSegs(theme, health)[0] : { text: " " },
              { text: "  " },
            ],
            [
              { text: "     " },
              ...(detail === "team"
                ? [{ text: ws.get("teams", project.teamIds[0])?.name ?? "", fg: theme.faint }]
                : lead
                  ? [avatarSeg(theme, lead), { text: ` ${lead.name}`, fg: theme.faint }]
                  : [{ text: "No lead", fg: theme.faint }]),
              { text: "  " },
            ],
          ]
          return (
            <Line
              key={y}
              width={side}
              bg={chosen && line < 2 ? theme.cursor : undefined}
              onClick={on.onPoint && (() => on.onPoint!(row.id))}
              onDoubleClick={on.onOpen && (() => on.onOpen!(row.id))}
              segs={segs[line] ?? []}
            />
          )
        })}
      </box>
      <box flexDirection="column" width={chart} height={height}>
        <Canvas width={chart} height={HEADER} draw={(painter) => paintHeader(painter, theme, scale, today)} />
        <Canvas
          width={chart}
          height={body}
          draw={(painter) => paintBody(painter, theme, { placed, first, lines, scale, today, current })}
          onMouseDown={press}
          onMouseDrag={(event) => on.onDrag?.(event.x)}
          onMouseDragEnd={on.onRelease}
        />
      </box>
      {scrollable && (
        <box paddingTop={HEADER} height={height}>
          <Scrollbar height={body} first={first} visible={body} count={total} />
        </box>
      )}
    </box>
  )
}

function paintHeader(painter: Painter, theme: Theme, scale: Scale, today: string): void {
  const { top, bottom } = headerOf(scale, painter.width)
  const now = cellOf(scale, dayNumber(today) + 0.5)
  const chip = ` ${Number(today.slice(8))} `
  const chipX = now - Math.floor(chip.length / 2)
  for (const tick of top) painter.text(tick.x, 0, tick.text, theme.soft, { bold: true })
  for (const tick of bottom) {
    const hidden = tick.x + tick.text.length >= chipX && tick.x <= chipX + chip.length
    if (!hidden) painter.text(tick.x, 1, tick.text, theme.faint)
  }
  if (now >= 0 && now < painter.width)
    painter.text(Math.max(0, chipX), 1, chip, theme.onAccent, { bg: theme.accent, bold: true })
}

interface BodyProps {
  placed: { row: ChartRow; y: number }[]
  /** The first visible row of cells. */
  first: number
  lines: number
  scale: Scale
  today: string
  current: string | undefined
}

function paintBody(painter: Painter, theme: Theme, { placed, first, lines, scale, today, current }: BodyProps): void {
  const { width, height } = painter
  if (scale.cells >= 2) {
    for (let day = Math.floor(scale.left); cellOf(scale, day) < width; day++) {
      const x = cellOf(scale, day)
      if (isWeekend(day)) painter.fill(x, 0, cellOf(scale, day + 1) - x, height, theme.hover)
    }
  }
  const chosen = placed.find(({ row }) => row.kind === "project" && row.id === current)
  if (chosen) painter.fill(0, chosen.y - first, width, Math.min(lines, 2), theme.cursor)
  const column = (x: number, color: string) => {
    for (let y = 0; y < height; y++) painter.text(x, y, "│", color)
  }
  for (const x of headerOf(scale, width).lines) column(x, theme.line)
  const now = cellOf(scale, dayNumber(today) + 0.5)
  column(now, mix(theme.bg, theme.accent, 0.75))
  for (const { row, y } of placed) {
    if (y - first >= height || y - first + lines <= 0) continue
    if (row.kind === "group") paintGroup(painter, theme, row, y - first, scale, today)
    else paintProject(painter, theme, row.plan, y - first, { lines, scale, today, now, chosen: row.id === current })
  }
}

/** A thin line from the first project of an initiative to the target date of the initiative. */
function paintGroup(
  painter: Painter,
  theme: Theme,
  row: Extract<ChartRow, { kind: "group" }>,
  y: number,
  scale: Scale,
  today: string,
): void {
  if (row.target === null) return
  const target = dayNumber(row.target)
  const starts = row.plans.flatMap((plan) => plan.span?.start ?? [])
  const from = Math.max(0, cellOf(scale, Math.min(...starts, target)))
  const to = cellOf(scale, target + 0.5)
  painter.text(
    from,
    y,
    "─".repeat(Math.max(0, Math.min(painter.width, to) - from)),
    mix(theme.bg, theme.hues[row.hue], 0.45),
  )
  painter.text(to, y, "◆", theme.hues[row.hue])
  const date = dateText(target, today)
  // Close to the right edge the date goes in front of its mark.
  const after = to + 2 + date.length <= painter.width
  if (to < painter.width) painter.text(after ? to + 2 : to - date.length - 1, y, date, theme.soft)
}

interface ProjectOptions {
  lines: number
  scale: Scale
  today: string
  /** The column of the line for today. */
  now: number
  chosen: boolean
}

function paintProject(
  painter: Painter,
  theme: Theme,
  plan: Plan,
  y: number,
  { lines, scale, today, now, chosen }: ProjectOptions,
): void {
  const { width } = painter
  const { project, span, percent } = plan
  const hue = theme.hues[project.hue]
  if (!span) {
    const hint = project.startDate ? "no target date, press " : "no dates, press "
    const x = now >= 0 && now + hint.length + 4 < width ? now + 2 : 2
    painter.text(x, y, hint, theme.faint)
    painter.text(x + hint.length, y, "d", theme.accent, { bold: true })
    return
  }
  const over = project.status === "completed" || project.status === "canceled"
  const surface = chosen ? theme.cursor : theme.bg
  const tones: Record<Tone, string> = {
    done: over ? mix(theme.bg, hue, 0.6) : hue,
    rest: mix(theme.bg, hue, over ? 0.2 : 0.36),
    ground: surface,
  }
  const cells = barCells(scale, span.start, span.end, plan.done, width)
  const from = cellOf(scale, span.start)
  const to = Math.max(from, lastCellOf(scale, span.end))
  const dates = [dateText(span.start, today), dateText(span.end - 1, today)] as const

  if (to < 0 || from >= width) {
    const text = `${dates[0]} to ${dates[1]}`
    if (to < 0) painter.text(0, y, "◂", hue)
    else painter.text(width - 1, y, "▸", hue)
    painter.text(to < 0 ? 2 : width - text.length - 2, y, text, theme.faint)
    return
  }
  /** The last cell of the bar and the line to its projected end. */
  const end = plan.projected === null ? to : Math.max(to, lastCellOf(scale, plan.projected))
  for (const cell of cells) {
    // The first cell covers the shaded weekend behind it, so the surface there has to be the real one.
    const weekend = !chosen && scale.cells >= 2 && isWeekend(Math.floor(scale.left + cell.x / scale.cells))
    const color = (tone: Tone) => (tone === "ground" && weekend ? theme.hover : tones[tone])
    // The line to the projected end starts at a whole cell, and the bar reaches up to it.
    const char = end > to && cell.x === to && cell.paper === "ground" ? "█" : cell.char
    painter.text(cell.x, y, char, color(cell.ink), cell.paper === "ground" ? {} : { bg: color(cell.paper) })
  }
  /** The bar behind a mark on it, and a color that shows up there. */
  const behind = (x: number) => {
    const cell = cells.find((entry) => entry.x === x)
    if (!cell) return null
    const tone = cell.paper === "ground" ? cell.ink : cell.paper
    return { bg: tones[tone], ink: tone === "done" ? theme.bg : hue }
  }

  if (end > to) {
    const whisker = `${"─".repeat(end - to - 1)}┤`.slice(0, Math.max(0, width - to - 1))
    painter.text(to + 1, y, whisker, mix(theme.bg, hue, 0.7))
  }
  const crossing = behind(now)
  if (crossing) painter.text(now, y, "│", crossing.ink, { bg: crossing.bg })
  for (const milestone of plan.milestones) {
    const x = Math.min(to, cellOf(scale, milestone.day + 0.5))
    const spot = behind(x)
    if (spot) painter.text(x, y, milestone.reached ? "◆" : "◇", spot.ink, { bg: spot.bg, bold: true })
  }

  if (chosen && from - dates[0].length - 1 >= 0) painter.text(from - dates[0].length - 1, y, dates[0], theme.soft)
  if (chosen && end + 2 + dates[1].length <= width) painter.text(end + 2, y, dates[1], theme.text, { bold: true })
  const percentX = end + 2 + (chosen ? dates[1].length + 1 : 0)
  if (percentX + percent.length <= width) painter.text(percentX, y, percent, theme.faint)
  if (from < 0) painter.text(0, y, "◂", behind(0)!.ink, { bg: behind(0)!.bg })
  if (to >= width) {
    const last = behind(width - 1)!
    const text = chosen ? ` ${dates[1]} ▸` : "▸"
    painter.text(width - text.length, y, text, chosen ? theme.text : last.ink, { bg: last.bg })
  }
  if (lines > 1) paintMilestoneNames(painter, theme, plan, y + 1, scale)
}

/** The names below the bar. Each one may run up to the next milestone. */
function paintMilestoneNames(painter: Painter, theme: Theme, plan: Plan, y: number, scale: Scale): void {
  const visible = plan.milestones
    .map((milestone) => ({ ...milestone, x: cellOf(scale, milestone.day + 0.5) }))
    .filter(({ x }) => x >= 0 && x < painter.width)
  let free = 0
  visible.forEach(({ name, x, reached }, i) => {
    const next = visible[i + 1]
    const length = textWidth(name)
    // The last name may start further left to fit on the screen.
    const start = next ? x : Math.max(free, Math.min(x, painter.width - length))
    const room = (next ? next.x - 1 : painter.width) - start
    if (room < Math.min(length, 8)) return
    painter.text(start, y, cutText(name, room), reached ? theme.faint : theme.soft)
    free = start + Math.min(length, room) + 1
  })
}
