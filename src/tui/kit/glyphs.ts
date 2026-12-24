// Furrow's symbols. Statuses are plots of land that fill up as the work grows, and priority is a bar at the edge of
// a row that gets thicker with urgency. Each symbol differs in shape as well as color.

import { firstStatus, healthName, priorityName, progressRatio, type Progress } from "../../core/model.ts"
import type {
  Health,
  Hue,
  InitiativeStatus,
  Label,
  Link,
  Priority,
  Project,
  ProjectStatus,
  Status,
  StatusCategory,
  User,
} from "../../core/schema.ts"
import { daysBetween, formatDue } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import type { Theme } from "../theme/themes.ts"
import type { Seg } from "./line.tsx"

const CATEGORY_GLYPHS: Record<StatusCategory, string> = {
  triage: "◈",
  backlog: "⬚",
  unstarted: "▢",
  started: "◧",
  completed: "■",
  canceled: "▨",
}

export function categorySeg(theme: Theme, category: StatusCategory, hue: Hue): Seg {
  return { text: CATEGORY_GLYPHS[category], fg: theme.hues[hue] }
}

/** The mark of a status. A team's second started status, usually review, has its own shape. */
export function statusSeg(ws: Workspace, theme: Theme, status: Status): Seg {
  const late = status.category === "started" && firstStatus(ws, status.teamId, "started")?.id !== status.id
  return late ? { text: "▣", fg: theme.hues[status.hue] } : categorySeg(theme, status.category, status.hue)
}

const PRIORITY_BARS: Record<Priority, string> = { 1: "█", 2: "▊", 3: "▌", 4: "▎", 0: " " }

export function priorityColor(theme: Theme, priority: Priority): string {
  return { 1: theme.danger, 2: theme.warn, 3: theme.hues.wheat, 4: theme.hues.stone, 0: theme.faint }[priority]
}

export function priorityBar(theme: Theme, priority: Priority): Seg {
  return { text: PRIORITY_BARS[priority], fg: priorityColor(theme, priority) }
}

/** The priority bar with its name, for detail panels and menus. */
export function prioritySegs(theme: Theme, priority: Priority): Seg[] {
  const bar = priority === 0 ? { text: "·", fg: theme.faint } : priorityBar(theme, priority)
  return [bar, { text: ` ${priorityName(priority)}`, fg: priority === 0 ? theme.faint : theme.text }]
}

export function initials(name: string): string {
  const words = name.split(/\s+/)
  return (words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : name.slice(0, 2)).toUpperCase()
}

/** Two letters on the person's color. A missing person shows as a faint pair of dots. */
export function avatarSeg(theme: Theme, user: User | undefined): Seg {
  if (!user) return { text: "··", fg: theme.faint }
  return { text: initials(user.name), fg: theme.hues[user.hue], bg: theme.tints[user.hue], bold: true }
}

/** Up to `max` labels as colored dots with names, then "+2" for the rest. */
export function labelSegs(theme: Theme, labels: Label[], max: number): Seg[] {
  const segs = labels.slice(0, max).flatMap((label): Seg[] => [
    { text: "•", fg: theme.hues[label.hue] },
    { text: `${label.name} `, fg: theme.soft },
  ])
  return labels.length > max ? [...segs, { text: `+${labels.length - max} `, fg: theme.faint }] : segs
}

const PROJECT_GLYPHS: Record<ProjectStatus, string> = {
  backlog: "⬚",
  planned: "▢",
  active: "◧",
  paused: "◫",
  completed: "■",
  canceled: "▨",
}

export function projectGlyph(theme: Theme, project: Pick<Project, "status" | "hue">): Seg {
  return { text: PROJECT_GLYPHS[project.status], fg: theme.hues[project.hue] }
}

export function initiativeGlyph(theme: Theme, initiative: { status: InitiativeStatus; hue: Hue }): Seg {
  const glyph = { planned: "◇", active: "◈", completed: "◆" }[initiative.status]
  return { text: glyph, fg: theme.hues[initiative.hue] }
}

/** Health points up, sideways or down, so it reads without color. */
export function healthSegs(theme: Theme, health: Health | null): Seg[] {
  if (!health) return [{ text: "· No update", fg: theme.faint }]
  const [glyph, color] = {
    on_track: ["▲", theme.ok],
    at_risk: ["◆", theme.warn],
    off_track: ["▼", theme.danger],
  }[health] as [string, string]
  return [
    { text: glyph, fg: color },
    { text: ` ${healthName(health)}`, fg: theme.soft },
  ]
}

/** A bar of `width` plots: filled for done, half for started, empty for the rest. */
export function progressSegs(theme: Theme, progress: Progress, width: number, color = theme.accent): Seg[] {
  const cells = (value: number) => (progress.total === 0 ? 0 : Math.round((value / progress.total) * width))
  const done =
    progress.done > 0 && progress.done < progress.total
      ? Math.min(width - 1, Math.max(1, cells(progress.done)))
      : cells(progress.done)
  const started = Math.min(width - done, cells(progress.done + progress.started) - done)
  return [
    { text: "▰".repeat(done), fg: color },
    { text: "▰".repeat(Math.max(0, started)), fg: theme.edge },
    { text: "▱".repeat(Math.max(0, width - done - Math.max(0, started))), fg: theme.edge },
  ]
}

export function percent(progress: Progress): string {
  return `${Math.round(progressRatio(progress) * 100)}%`
}

/** A due date in words, red when overdue and amber within three days. Finished work stays quiet. */
export function dueSeg(theme: Theme, date: string, today: string, open: boolean): Seg {
  const days = daysBetween(today, date)
  return {
    text: formatDue(date, today),
    fg: !open ? theme.faint : days < 0 ? theme.danger : days <= 3 ? theme.warn : theme.soft,
  }
}

/** A pull request as its number, colored by state, with a mark for its checks. */
export function linkSegs(theme: Theme, link: Link): Seg[] {
  if (link.kind === "url") return [{ text: "↗", fg: theme.soft }]
  const color = { open: theme.ok, draft: theme.hues.stone, merged: theme.hues.iris, closed: theme.danger }[
    link.state ?? "open"
  ]
  const checks = link.state === "merged" || link.state === "closed" ? null : link.checks
  const mark =
    checks &&
    {
      passing: { text: "✓", fg: theme.ok },
      failing: { text: "✗", fg: theme.danger },
      pending: { text: "•", fg: theme.warn },
    }[checks]
  return [{ text: `#${link.number}`, fg: color }, ...(mark ? [mark] : [])]
}

/** A key name for hints and help. */
export function keySeg(theme: Theme, key: string): Seg {
  return { text: ` ${key} `, fg: theme.text, bg: theme.line }
}
