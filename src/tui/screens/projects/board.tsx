import type { Project } from "../../../core/schema.ts"
import { useServices, useTheme, useToday } from "../../context.tsx"
import { Columns, type CardProps } from "../../kit/columns.tsx"
import { avatarSeg, healthSegs, percent, priorityBar, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../../kit/line.tsx"
import { projectFacts, projectIsOpen, type ProjectGroup } from "./facts.ts"
import { targetSeg } from "./fields.tsx"

interface ProjectBoardProps {
  groups: ProjectGroup[]
  column: number
  row: number
  onPoint: (group: ProjectGroup, row: number) => void
  onOpen: (project: Project) => void
  /** Moves a card that was dragged onto another column. */
  onDrop: (project: Project, group: ProjectGroup) => void
}

/** Projects as cards, with one column per status. */
export function ProjectBoard({ groups, column, row, onPoint, onOpen, onDrop }: ProjectBoardProps) {
  return (
    <Columns
      columns={groups.map(({ key, icon, name, projects }) => ({ key, icon, name, cards: projects }))}
      column={column}
      row={row}
      cardHeight={5}
      card={(project, card) => <Card project={project} {...card} />}
      onPoint={(to, at) => onPoint(groups[to]!, at)}
      onOpen={onOpen}
      onDrop={(project, to) => onDrop(project, groups[to]!)}
    />
  )
}

function Card({ project, width, cursor, lifted, onClick, onDoubleClick }: CardProps & { project: Project }) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { progress, open, health } = projectFacts(ws, project)
  const bg = cursor ? theme.cursor : lifted ? theme.hover : theme.raised
  const edge = { ...priorityBar(theme, project.priority), bg }
  const [first = "", second = ""] = wrapText(project.summary, width - 3, 2)
  const rows: Segs[] = [
    [
      edge,
      { text: " " },
      projectGlyph(theme, project),
      { text: ` ${project.name}`, bold: true, grow: true, fg: projectIsOpen(project) ? theme.text : theme.soft },
      { text: " " },
      avatarSeg(theme, ws.get("users", project.leadId)),
      { text: " " },
    ],
    [edge, { text: " " }, { text: first, grow: true, fg: theme.soft }],
    [edge, { text: " " }, { text: second, grow: true, fg: theme.soft }],
    [
      edge,
      { text: " " },
      ...healthSegs(theme, health),
      { text: "", grow: true },
      targetSeg(theme, today, project),
      { text: " " },
    ],
    [
      edge,
      { text: " " },
      ...(progress.issues > 0
        ? [...progressSegs(theme, progress, 10, theme.hues[project.hue]), { text: ` ${percent(progress)}` }]
        : []),
      { text: "", grow: true },
      open > 0 && { text: `${open} open`, fg: theme.faint },
      { text: " " },
    ],
  ]
  return rows.map((segs, i) => (
    <Line key={i} width={width} bg={bg} segs={segs} onClick={onClick} onDoubleClick={onDoubleClick} />
  ))
}
