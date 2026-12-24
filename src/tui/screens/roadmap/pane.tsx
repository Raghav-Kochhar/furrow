import { projectMilestones, updatesOf } from "../../../core/model.ts"
import type { Project } from "../../../core/schema.ts"
import { formatAge } from "../../../core/util.ts"
import { useNow, useSize, useTheme, useToday, useWorkspace } from "../../context.tsx"
import { avatarSeg, healthSegs } from "../../kit/glyphs.ts"
import { Line, type Segs } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { milestoneRow } from "../projects/facts.ts"

/** The milestones of a project and what its latest update says, side by side. */
export function ProjectPane({ project }: { project: Project }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const today = useToday()
  const { width, height } = useSize()
  const left = Math.floor((width - 3) * 0.48)
  const right = width - 3 - left - 3
  const update = updatesOf(ws, project.id)[0]
  const author = update && ws.get("users", update.authorId)

  const steps = projectMilestones(ws, project.id).map((milestone) =>
    milestoneRow(ws, theme, today, project.hue, milestone),
  )
  const heading = (text: string): Segs => [{ text, fg: theme.faint }]
  return (
    <box flexDirection="column" width={width} height={height}>
      <Line
        width={width}
        segs={[
          { text: "── ", fg: theme.edge },
          { text: project.name, bold: true },
          { text: " " },
          { text: "─", grow: true, fill: true, fg: theme.edge },
        ]}
      />
      <box flexDirection="row" width={width} height={height - 1} paddingLeft={3} columnGap={2}>
        <box flexDirection="column" width={left}>
          {[heading("Milestones"), ...(steps.length > 0 ? steps : [heading("None yet")])]
            .slice(0, height - 1)
            .map((segs, i) => (
              <Line key={i} width={left} segs={segs} />
            ))}
        </box>
        <box flexDirection="column" width={right} height={height - 1} overflow="hidden">
          <Line width={right} segs={heading("Latest update")} />
          {update ? (
            <>
              <Line
                width={right}
                segs={[
                  ...healthSegs(theme, update.health),
                  { text: "   " },
                  avatarSeg(theme, author),
                  { text: ` ${author?.name ?? ""}`, fg: theme.soft, grow: true },
                  { text: ` ${formatAge(update.createdAt, now)} ago`, fg: theme.faint },
                ]}
              />
              <Markdown text={update.body} width={right} />
            </>
          ) : (
            <Line width={right} segs={heading("Nobody has written one yet")} />
          )}
        </box>
      </box>
    </box>
  )
}
