import { healthOf, initiativeProjects, progressOf, projectIssues, type Progress } from "../../../core/model.ts"
import type { Initiative, Project } from "../../../core/schema.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { avatarSeg, dueSeg, healthSegs, percent, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import type { Seg, Segs } from "../../kit/line.tsx"
import type { Theme } from "../../theme/themes.ts"

/** The work in all projects of an initiative together. */
export function initiativeProgress(ws: Workspace, initiative: Initiative): Progress {
  return progressOf(
    ws,
    initiativeProjects(ws, initiative).flatMap((project) => projectIssues(ws, project.id)),
  )
}

interface Columns {
  subjectId: string
  progress: Progress
  color: string
  userId: string | null
  targetDate: string | null
  open: boolean
}

/** Progress, health, person and target date: the same columns for initiatives and their projects. */
export function factColumns(ws: Workspace, theme: Theme, today: string, columns: Columns): Segs {
  const { subjectId, progress, color, userId, targetDate, open } = columns
  const [mark, health] = healthSegs(theme, healthOf(ws, subjectId)) as [Seg, Seg | undefined]
  return [
    ...progressSegs(theme, progress, 10, color).map((seg) => ({ ...seg, drop: 1 })),
    { text: percent(progress), width: 5, align: "right", fg: theme.soft },
    { text: "   " },
    { text: mark.text[0]!, fg: mark.fg },
    { text: health?.text ?? " No update", fg: health ? theme.soft : theme.faint, width: 12, drop: 2 },
    { text: " " },
    avatarSeg(theme, ws.get("users", userId)),
    {
      ...(targetDate ? dueSeg(theme, targetDate, today, open) : { text: "·", fg: theme.faint }),
      width: 12,
      align: "right",
    },
    { text: " " },
  ]
}

/** A project as one row under its initiative. */
export function projectRow(ws: Workspace, theme: Theme, today: string, project: Project, chosen: boolean): Segs {
  return [
    projectGlyph(theme, project),
    { text: ` ${project.name}`, grow: true, min: 20, bold: chosen },
    { text: " " },
    ...factColumns(ws, theme, today, {
      subjectId: project.id,
      progress: progressOf(ws, projectIssues(ws, project.id)),
      color: theme.hues[project.hue],
      userId: project.leadId,
      targetDate: project.targetDate,
      open: project.status !== "completed" && project.status !== "canceled",
    }),
  ]
}
