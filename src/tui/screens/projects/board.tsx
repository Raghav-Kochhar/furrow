import { useState } from "react"
import type { Project } from "../../../core/schema.ts"
import { clamp } from "../../../core/util.ts"
import { useServices, useSize, useTheme, useToday } from "../../context.tsx"
import { avatarSeg, healthSegs, percent, priorityBar, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../../kit/line.tsx"
import { VirtualList } from "../../kit/virtual-list.tsx"
import { projectFacts, projectIsOpen, type ProjectGroup } from "./facts.ts"
import { targetSeg } from "./fields.tsx"

const MIN_COLUMN = 32
/** Five rows of card and one of space. */
const CARD_ROWS = 6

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
  const theme = useTheme()
  const { width, height } = useSize()
  const [dragged, setDragged] = useState<Project | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const visible = clamp(Math.floor(width / MIN_COLUMN), 1, groups.length)
  // Keep the first columns in place until the cursor moves past them.
  const start = clamp(column - visible + 1, 0, groups.length - visible)
  const columnWidth = Math.floor((width - 1) / visible)
  const finish = () => {
    setDragged(null)
    setTarget(null)
  }
  return (
    <box flexDirection="row" width={width} height={height} paddingLeft={1}>
      {groups.slice(start, start + visible).map((group, i) => {
        const on = start + i === column
        const more = i === visible - 1 ? groups.length - start - visible : 0
        return (
          <box
            key={group.key}
            flexDirection="column"
            width={columnWidth}
            height={height}
            backgroundColor={dragged && target === group.key ? theme.marked : undefined}
            onMouseOver={() => dragged && setTarget(group.key)}
            onMouseDrop={() => {
              if (dragged && !group.projects.includes(dragged)) onDrop(dragged, group)
              finish()
            }}
          >
            <Line
              width={columnWidth - 1}
              segs={[
                i === 0 && start > 0 && { text: `◂ ${start}  `, fg: theme.accent },
                group.icon,
                { text: ` ${group.name}`, bold: true, fg: on ? theme.text : theme.soft, grow: true },
                { text: ` ${group.projects.length}`, fg: theme.faint },
                more > 0 && { text: `  ${more} ▸`, fg: theme.accent },
              ]}
            />
            <Line
              width={columnWidth - 1}
              segs={[{ text: on ? "━" : "─", grow: true, fill: true, fg: on ? theme.accent : theme.line }]}
            />
            <VirtualList
              count={group.projects.length}
              cursor={on ? row : -1}
              width={columnWidth - 1}
              height={height - 2}
              rowHeight={CARD_ROWS}
              render={(index, inner) => {
                const project = group.projects[index]!
                return (
                  <box
                    flexDirection="column"
                    width={inner}
                    height={CARD_ROWS}
                    onMouseDrag={() => dragged?.id !== project.id && setDragged(project)}
                    onMouseDragEnd={finish}
                  >
                    <Card
                      project={project}
                      width={inner}
                      cursor={on && index === row}
                      lifted={dragged?.id === project.id}
                      onClick={() => onPoint(group, index)}
                      onDoubleClick={() => onOpen(project)}
                    />
                  </box>
                )
              }}
            />
          </box>
        )
      })}
    </box>
  )
}

interface CardProps {
  project: Project
  width: number
  cursor: boolean
  lifted: boolean
  onClick: () => void
  onDoubleClick: () => void
}

function Card({ project, width, cursor, lifted, onClick, onDoubleClick }: CardProps) {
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
