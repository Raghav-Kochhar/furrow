import { projectMilestones, updatesOf } from "../../../core/model.ts"
import type { Project } from "../../../core/schema.ts"
import { plural } from "../../../core/util.ts"
import { UpdateView } from "../../comments/update.tsx"
import { useServices, useSize, useTheme, useToday } from "../../context.tsx"
import { projectGlyph } from "../../kit/glyphs.ts"
import { Line, wrapText } from "../../kit/line.tsx"
import { milestoneRow, projectFacts } from "./facts.ts"

/** The milestones and the latest update of a project, next to the list. */
export function ProjectPreview({ project }: { project: Project }) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width, height } = useSize()
  const inner = width - 3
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
      {milestones.map((milestone) => (
        <Line key={milestone.id} width={inner} segs={milestoneRow(ws, theme, today, project.hue, milestone)} />
      ))}
      {milestones.length > 0 && <Line width={inner} segs={[]} />}
      {latest ? (
        <UpdateView update={latest} width={inner} />
      ) : (
        <Line width={inner} segs={[{ text: "No update yet. Press u to write the first one", fg: theme.faint }]} />
      )}
    </box>
  )
}
