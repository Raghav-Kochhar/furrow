import { progressOf, projectIssues, projectMilestones, projectedEnd } from "../../../core/model.ts"
import type { Project } from "../../../core/schema.ts"
import { toDate } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { percent } from "../../kit/glyphs.ts"
import { milestoneTally } from "../projects/facts.ts"
import { dayNumber } from "./scale.ts"

export interface PlanMilestone {
  id: string
  name: string
  day: number
  /** All of its work is finished. */
  reached: boolean
}

/** A project as the chart needs it, with dates as day numbers. */
export interface Plan {
  project: Project
  /** From the morning of the first day to the morning after the last. Null without a target date. */
  span: { start: number; end: number } | null
  /** The finished fraction of the work. */
  done: number
  /** The progress in words. It counts started work a little, like everywhere else. Empty before any work. */
  percent: string
  /** Where the current pace ends, when that is later than the target. */
  projected: number | null
  milestones: PlanMilestone[]
}

/** A change that the mouse is making: the whole project moves, or only its target date. */
export interface Shift {
  grip: "bar" | "end"
  days: number
}

export function planOf(ws: Workspace, project: Project, today: string, shift?: Shift): Plan {
  const progress = progressOf(ws, projectIssues(ws, project.id))
  const moved = shift?.grip === "bar" ? shift.days : 0
  const end = project.targetDate === null ? null : dayNumber(project.targetDate) + 1 + (shift?.days ?? 0)
  const start = dayNumber(project.startDate ?? toDate(project.createdAt)) + moved
  const projected = projectedEnd(ws, project, today)
  return {
    project,
    span: end === null ? null : { start: Math.min(start, end - 1), end },
    done: progress.total === 0 ? Number(project.status === "completed") : progress.done / progress.total,
    percent: progress.done + progress.started > 0 ? percent(progress) : "",
    projected: projected !== null && end !== null && dayNumber(projected) >= end ? dayNumber(projected) + 1 : null,
    milestones: projectMilestones(ws, project.id)
      .flatMap((milestone) => {
        if (!milestone.targetDate) return []
        const work = milestoneTally(ws, milestone)
        const reached = work.progress.issues === 0 ? project.status === "completed" : work.open === 0
        return [{ id: milestone.id, name: milestone.name, day: dayNumber(milestone.targetDate) + moved, reached }]
      })
      .toSorted((a, b) => a.day - b.day),
  }
}
