import { projectMilestones, updatesOf } from "../../../core/model.ts"
import type { Project } from "../../../core/schema.ts"
import { formatDate, plural } from "../../../core/util.ts"
import { useServices, useSize, useTheme, useToday } from "../../context.tsx"
import { percent, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import { Line, wrapText } from "../../kit/line.tsx"
import { UpdateView } from "../project/update-view.tsx"
import { milestoneTally, projectFacts } from "./facts.ts"

/** The milestones and the latest update of a project, next to the list. */
export function ProjectPreview({ project }: { project: Project }) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width, height } = useSize()
  const inner = width - 3
  const color = theme.hues[project.hue]
  const { progress, done } = projectFacts(ws, project)
  const milestones = projectMilestones(ws, project.id)
  const [latest] = updatesOf(ws, project.id)
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={2} overflow="hidden">
      <Line
        width={inner}
        segs={[
          projectGlyph(theme, project),
          { text: ` ${project.name}`, bold: true, grow: true },
          { text: ` ${done} of ${plural(progress.issues, "issue")}`, fg: theme.faint },
        ]}
      />
      {wrapText(project.summary, inner, 2).map((line, i) => (
        <Line key={i} width={inner} segs={[{ text: line, fg: theme.soft }]} />
      ))}
      <Line width={inner} segs={[]} />
      {milestones.map((milestone) => {
        const part = milestoneTally(ws, milestone)
        const reached = part.progress.issues > 0 && part.open === 0
        return (
          <Line
            key={milestone.id}
            width={inner}
            segs={[
              { text: reached ? "◆ " : "◇ ", fg: color },
              { text: milestone.name, grow: true, fg: reached ? theme.soft : theme.text },
              { text: " " },
              ...progressSegs(theme, part.progress, 8, color),
              { text: percent(part.progress), width: 5, align: "right", fg: theme.soft },
              {
                text: milestone.targetDate ? formatDate(milestone.targetDate, today) : "",
                width: 8,
                align: "right",
                fg: theme.faint,
              },
            ]}
          />
        )
      })}
      {milestones.length > 0 && <Line width={inner} segs={[]} />}
      {latest ? (
        <UpdateView update={latest} width={inner} />
      ) : (
        <Line width={inner} segs={[{ text: "No update yet. Press u to write the first one", fg: theme.faint }]} />
      )}
    </box>
  )
}
