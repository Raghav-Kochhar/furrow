// What the project list, the board, the previews and the project page all show about a project.

import {
  HEALTH,
  PROJECT_STATUSES,
  healthOf,
  isLive,
  isOpen,
  milestoneReached,
  progressOf,
  projectIssues,
  projectMilestones,
  type Progress,
} from "../../../core/model.ts"
import type { Health, Hue, Issue, Milestone, Project, ProjectStatus } from "../../../core/schema.ts"
import { formatDate } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { avatarSeg, healthSegs, initiativeGlyph, percent, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import type { Seg, Segs } from "../../kit/line.tsx"
import type { Theme } from "../../theme/themes.ts"

export function projectIsOpen(project: Pick<Project, "status">): boolean {
  return project.status !== "completed" && project.status !== "canceled"
}

/** Progress in points, and the number of finished and open issues behind it. */
export interface Tally {
  progress: Progress
  done: number
  open: number
}

function tally(ws: Workspace, issues: readonly Issue[]): Tally {
  const progress = progressOf(ws, issues)
  const open = issues.filter((issue) => isOpen(ws, issue)).length
  return { progress, open, done: progress.issues - open }
}

export function milestoneTally(ws: Workspace, milestone: Milestone): Tally {
  return tally(ws, ws.where("issues", "milestoneId", milestone.id).filter(isLive))
}

/** A milestone as one row, for the panes next to a list. */
export function milestoneRow(ws: Workspace, theme: Theme, today: string, hue: Hue, milestone: Milestone): Segs {
  const { progress, open } = milestoneTally(ws, milestone)
  const reached = progress.issues > 0 && open === 0
  const date = milestone.targetDate ? formatDate(milestone.targetDate, today) : ""
  return [
    { text: reached ? "◆ " : "◇ ", fg: theme.hues[hue] },
    { text: milestone.name, grow: true, min: 20, fg: reached ? theme.soft : theme.text },
    { text: " " },
    ...progressSegs(theme, progress, 8, theme.hues[hue]).map((seg) => ({ ...seg, drop: 1 })),
    { text: percent(progress), width: 5, align: "right", fg: theme.soft },
    // Only a date in another year needs room for the year.
    { text: date, width: date.length > 6 ? 12 : 8, align: "right", fg: theme.faint },
  ]
}

export interface ProjectFacts extends Tally {
  health: Health | null
  /** The first milestone that still has work, while the project is open. */
  next: Milestone | undefined
}

export function projectFacts(ws: Workspace, project: Project): ProjectFacts {
  return {
    ...tally(ws, projectIssues(ws, project.id)),
    health: healthOf(ws, project.id),
    next: projectIsOpen(project)
      ? projectMilestones(ws, project.id).find((milestone) => !milestoneReached(ws, milestone))
      : undefined,
  }
}

// Groups

export const GROUPINGS = ["status", "lead", "health", "initiative"] as const
export type Grouping = (typeof GROUPINGS)[number]

/** The order in which people work through a list of projects. */
const WORKING_ORDER: ProjectStatus[] = ["active", "planned", "paused", "backlog", "completed", "canceled"]

export interface ProjectGroup {
  key: string
  name: string
  icon: Seg
  projects: Project[]
}

/** Sorts projects into groups. Only the grouping by initiative can show a project more than once. */
export function groupProjects(
  ws: Workspace,
  theme: Theme,
  projects: Project[],
  by: Grouping,
  board = false,
): ProjectGroup[] {
  const rank = (project: Project) => WORKING_ORDER.indexOf(project.status)
  const sorted = projects.toSorted((a, b) => rank(a) - rank(b) || a.sortOrder - b.sortOrder)
  const group = (key: string, name: string, icon: Seg, belongs: (project: Project) => boolean): ProjectGroup => ({
    key,
    name,
    icon,
    projects: sorted.filter(belongs),
  })
  const none: Seg = { text: "·", fg: theme.faint }
  const groups = () => {
    switch (by) {
      case "status":
        // A board runs from left to right, the way the work goes.
        return (board ? PROJECT_STATUSES.map(({ value }) => value) : WORKING_ORDER).map((status) => {
          const { name, hue } = PROJECT_STATUSES.find((entry) => entry.value === status)!
          return group(status, name, projectGlyph(theme, { status, hue }), (project) => project.status === status)
        })
      case "lead":
        return [
          ...ws
            .all("users")
            .toSorted((a, b) => a.name.localeCompare(b.name))
            .map((user) => group(user.id, user.name, avatarSeg(theme, user), (project) => project.leadId === user.id)),
          group("none", "No lead", none, (project) => project.leadId === null),
        ]
      case "health": {
        const health = new Map(projects.map((project) => [project.id, healthOf(ws, project.id)]))
        return [
          ...HEALTH.toReversed().map(({ value, name }) =>
            group(value, name, healthSegs(theme, value)[0]!, (project) => health.get(project.id) === value),
          ),
          group("none", "No update yet", none, (project) => health.get(project.id) === null),
        ]
      }
      case "initiative": {
        const initiatives = ws.all("initiatives").toSorted((a, b) => a.position - b.position)
        return [
          ...initiatives.map((entry) =>
            group(entry.id, entry.name, initiativeGlyph(theme, entry), (project) =>
              entry.projectIds.includes(project.id),
            ),
          ),
          group("none", "No initiative", none, (project) =>
            initiatives.every((entry) => !entry.projectIds.includes(project.id)),
          ),
        ]
      }
    }
  }
  return board ? groups() : groups().filter((entry) => entry.projects.length > 0)
}

// Order for [ and ]

const ORDER_KEY = "projects.order"

/** Remembers the list that a project is opened from, so that [ and ] walk through it. */
export function rememberOrder(memory: Map<string, unknown>, projects: Project[]): void {
  memory.set(ORDER_KEY, [...new Set(projects.map((project) => project.id))])
}

/** The projects around this one: those of the list the user came from, or else all of them. */
export function projectOrder(ws: Workspace, theme: Theme, memory: Map<string, unknown>, projectId: string): string[] {
  const live = (id: string) => ws.get("projects", id)?.archivedAt === null
  const remembered = ((memory.get(ORDER_KEY) as string[] | undefined) ?? []).filter(live)
  if (remembered.includes(projectId)) return remembered
  const all = ws.all("projects").filter((project) => project.archivedAt === null)
  return groupProjects(ws, theme, all, "status").flatMap((group) => group.projects.map((project) => project.id))
}
