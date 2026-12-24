import type { Project } from "../../../core/schema.ts"
import { formatDate, plural } from "../../../core/util.ts"
import { useServices, useSize, useTheme, useToday } from "../../context.tsx"
import { avatarSeg, healthSegs, percent, priorityBar, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import { Line, cutSegs, textWidth, type Segs } from "../../kit/line.tsx"
import { headingSegs } from "../../kit/screen.tsx"
import { VirtualList } from "../../kit/virtual-list.tsx"
import { milestoneTally, projectFacts, projectIsOpen, type ProjectGroup } from "./facts.ts"
import { targetSeg } from "./fields.tsx"

/** From this width on, the next milestone has a column of its own. */
const WIDE = 112
const MILESTONE_WIDTH = 34

interface ProjectListProps {
  groups: ProjectGroup[]
  cursorKey: string
  onPoint: (key: string) => void
  onOpen: (project: Project) => void
}

type Row =
  | { kind: "space" }
  | { kind: "group"; group: ProjectGroup }
  | { kind: "project"; key: string; project: Project; half: 0 | 1 }

/** Projects under the headings of their groups, two rows each. */
export function ProjectList({ groups, cursorKey, onPoint, onOpen }: ProjectListProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  const rows = groups.flatMap((group, i): Row[] => [
    ...(i > 0 ? [{ kind: "space" } as const] : []),
    { kind: "group", group },
    ...group.projects.flatMap((project): Row[] => {
      const key = `${group.key}/${project.id}`
      return [
        { kind: "project", key, project, half: 0 },
        { kind: "project", key, project, half: 1 },
      ]
    }),
  ])
  const names = groups.flatMap((group) => group.projects.map((project) => textWidth(project.name)))
  const nameWidth = Math.min(Math.max(...names), Math.max(20, width - 52))
  return (
    <VirtualList
      count={rows.length}
      cursor={rows.findIndex((row) => row.kind === "project" && row.key === cursorKey)}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]!
        if (row.kind === "space") return <Line width={inner} segs={[]} />
        if (row.kind === "group") {
          return (
            <Line
              width={inner}
              segs={[
                { text: "  " },
                row.group.icon,
                { text: " " },
                ...headingSegs(theme, row.group.name, row.group.projects.length),
              ]}
            />
          )
        }
        const on = row.key === cursorKey
        return (
          <ProjectRow
            project={row.project}
            half={row.half}
            width={inner}
            nameWidth={nameWidth}
            cursor={on}
            onClick={() => onPoint(row.key)}
            onDoubleClick={() => onOpen(row.project)}
          />
        )
      }}
    />
  )
}

interface ProjectRowProps {
  project: Project
  half: 0 | 1
  width: number
  /** The longest name in the list, so that the summaries line up. */
  nameWidth: number
  cursor: boolean
  onClick: () => void
  onDoubleClick: () => void
}

function ProjectRow({ project, half, width, nameWidth, cursor, onClick, onDoubleClick }: ProjectRowProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { progress, open, health, next } = projectFacts(ws, project)
  const lead = ws.get("users", project.leadId)
  const active = projectIsOpen(project)
  const color = theme.hues[project.hue]
  const wide = width >= WIDE
  const summaryFits = width - nameWidth >= 64
  const milestone: Segs = next
    ? [
        { text: "◇ ", fg: color },
        { text: next.name, fg: theme.soft },
      ]
    : []
  const nextDate = next?.targetDate ? formatDate(next.targetDate, today) : ""
  const nextColor = next?.targetDate && next.targetDate < today ? theme.danger : theme.faint
  const nextCount = () => {
    if (!next) return ""
    const { done, progress: part } = milestoneTally(ws, next)
    return part.issues > 0 ? `${done} of ${plural(part.issues, "issue")}` : "no issues"
  }
  const segs: Segs =
    half === 0
      ? [
          priorityBar(theme, project.priority),
          { text: cursor ? "▸" : " ", fg: theme.accent, bold: true },
          projectGlyph(theme, project),
          { text: " " },
          ...(wide
            ? [
                { text: project.name, bold: true, fg: active ? theme.text : theme.soft, grow: true },
                ...column(milestone, MILESTONE_WIDTH),
              ]
            : [
                { text: project.name, width: nameWidth, bold: true, fg: active ? theme.text : theme.soft },
                { text: summaryFits ? `  ${project.summary}` : "", grow: true, fg: theme.faint },
              ]),
          { text: "  " },
          ...column(healthSegs(theme, health), 17),
          { ...targetSeg(theme, today, project), width: 11, align: "right" },
          { text: "  " },
          avatarSeg(theme, lead),
          { text: " " },
        ]
      : [
          priorityBar(theme, project.priority),
          { text: "   " },
          ...(wide
            ? [
                { text: project.summary, grow: true, fg: theme.faint },
                { text: "  " },
                ...column(
                  [nextDate !== "" && { text: `${nextDate}  `, fg: nextColor }, { text: nextCount(), fg: theme.faint }],
                  MILESTONE_WIDTH - 2,
                ),
              ]
            : [
                // The date, the progress and the count next to it take the other cells.
                ...cutSegs(milestone, Math.max(12, width - 50)),
                { text: nextDate && `  ${nextDate}`, grow: true, fg: nextColor },
              ]),
          { text: "  " },
          ...(progress.issues > 0
            ? [...progressSegs(theme, progress, 10, color), { text: ` ${percent(progress)}`, width: 7, fg: theme.soft }]
            : [{ text: "", width: 17 }]),
          { text: open > 0 ? `${open} open` : "", width: 11, align: "right", fg: theme.faint },
          { text: "     " },
        ]
  return (
    <Line
      width={width}
      bg={cursor ? theme.cursor : undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      segs={segs}
    />
  )
}

/** Gives several segments a common width. The last one is cut or padded. */
function column(segs: Segs, width: number): Segs {
  const list = segs.filter((seg) => Boolean(seg)) as Exclude<Segs[number], false | null | undefined>[]
  const last = list.at(-1)
  if (!last) return [{ text: "", width }]
  const before = list.slice(0, -1)
  const used = before.reduce((sum, seg) => sum + textWidth(seg.text), 0)
  return [...before, { ...last, width: width - used }]
}
