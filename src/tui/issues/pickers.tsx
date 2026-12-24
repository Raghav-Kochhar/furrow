// Menus that change one property of the chosen issues. The lists of choices are shared with the form for new issues.

import { relateIssues, toggleLabel, updateIssues, type IssuePatch } from "../../core/actions/issues.ts"
import { createLabel } from "../../core/actions/organize.ts"
import {
  PRIORITIES,
  RELATION_NAMES,
  cycleName,
  cyclePhase,
  estimateOptions,
  isLive,
  issueKey,
  liveProjects,
  projectMilestones,
  statusOf,
  teamCycles,
  teamLabels,
  teamStatuses,
  type RelationSide,
} from "../../core/model.ts"
import { COMMON_REPEATS, continueRepeat, intervalOf, parseRepeat, repeatName } from "../../core/repeat.ts"
import type { Issue, Priority } from "../../core/schema.ts"
import { search } from "../../core/search.ts"
import { addDays, formatDate, fuzzy, parseDate, plural, weekStart } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useServices, useTheme, useToday, useWorkspace, type Services } from "../context.tsx"
import { avatarSeg, priorityBar, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Picker, matching, type PickerItem } from "../kit/picker.tsx"
import type { Theme } from "../theme/themes.ts"

interface Target {
  ids: string[]
}

/** The id that stands for "no value" in a menu. */
export const NONE = "none"

function rows(ws: Workspace, ids: string[]): Issue[] {
  return ids.flatMap((id) => ws.get("issues", id) ?? [])
}

function titled(ws: Workspace, verb: string, issues: Issue[]): string {
  return `${verb} ${issues.length === 1 ? issueKey(ws, issues[0]!) : plural(issues.length, "issue")}`
}

function apply({ ws, ui }: Services, ids: string[], patch: IssuePatch): void {
  ui.perform(() => updateIssues(ws, ids, patch))
}

export function statusItems(ws: Workspace, theme: Theme, teamId: string): PickerItem[] {
  return teamStatuses(ws, teamId).map((status) => ({
    id: status.id,
    name: status.name,
    icon: [statusSeg(ws, theme, status)],
  }))
}

export function StatusPicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const { ws } = services
  const issues = rows(ws, ids)
  return (
    <Picker
      title={titled(ws, "Status of", issues)}
      items={statusItems(ws, theme, issues[0]!.teamId)}
      checked={issues.map((issue) => issue.statusId)}
      onPick={(statusId) => apply(services, ids, { statusId })}
    />
  )
}

export function priorityItems(theme: Theme): PickerItem[] {
  return PRIORITIES.map(({ value, name }) => ({ id: String(value), name, icon: [priorityBar(theme, value)] }))
}

export function PriorityPicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const issues = rows(services.ws, ids)
  return (
    <Picker
      title={titled(services.ws, "Priority of", issues)}
      items={priorityItems(theme)}
      checked={issues.map((issue) => String(issue.priority))}
      onPick={(value) => apply(services, ids, { priority: Number(value) as Priority })}
    />
  )
}

/** People for a menu: the user first, then everyone by name, then agents. */
export function peopleItems(ws: Workspace, theme: Theme): PickerItem[] {
  return ws
    .all("users")
    .filter((user) => user.active)
    .toSorted(
      (a, b) =>
        Number(b.id === ws.me.id) - Number(a.id === ws.me.id) ||
        Number(a.kind === "agent") - Number(b.kind === "agent") ||
        a.name.localeCompare(b.name),
    )
    .map((user) => ({
      id: user.id,
      name: user.name,
      icon: [avatarSeg(theme, user)],
      keywords: user.handle,
      aside: [{ text: user.id === ws.me.id ? "you" : user.title, fg: theme.faint }],
    }))
}

export function assigneeItems(ws: Workspace, theme: Theme): PickerItem[] {
  return [{ id: NONE, name: "Unassigned", icon: [avatarSeg(theme, undefined)] }, ...peopleItems(ws, theme)]
}

export function AssigneePicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const issues = rows(services.ws, ids)
  return (
    <Picker
      title={titled(services.ws, "Assign", issues)}
      items={assigneeItems(services.ws, theme)}
      checked={issues.map((issue) => issue.assigneeId ?? NONE)}
      onPick={(id) => apply(services, ids, { assigneeId: id === NONE ? null : id })}
    />
  )
}

export function labelItems(ws: Workspace, theme: Theme, teamId: string): PickerItem[] {
  return teamLabels(ws, teamId).map((label) => ({
    id: label.id,
    name: label.name,
    icon: [{ text: "•", fg: theme.hues[label.hue] }],
    group: label.group ?? (label.teamId ? ws.get("teams", label.teamId)!.name : "Workspace"),
  }))
}

export function LabelPicker({ ids }: Target) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const issues = rows(ws, ids)
  const teamId = issues[0]!.teamId
  const toggle = (labelId: string) => ui.perform(() => toggleLabel(ws, ids, labelId))
  return (
    <Picker
      multi
      title={titled(ws, "Labels of", issues)}
      items={labelItems(ws, theme, teamId)}
      checked={teamLabels(ws, teamId)
        .filter((label) => issues.every((issue) => issue.labelIds.includes(label.id)))
        .map((label) => label.id)}
      onPick={toggle}
      createNoun="label"
      onCreate={(name) =>
        ui.perform(() =>
          ws.transact(`Created the label ${name}`, () => toggleLabel(ws, ids, createLabel(ws, { name }).id)),
        )
      }
    />
  )
}

export function estimateItems(ws: Workspace, theme: Theme, teamId: string): PickerItem[] {
  const scale = ws.get("teams", teamId)!.estimates
  return [
    { id: NONE, name: "No estimate" },
    ...estimateOptions(scale).map(({ value, name }) => ({
      id: String(value),
      name: scale === "shirt" ? name : plural(value, "point"),
      icon: [{ text: "▰".repeat(Math.min(8, value)).padEnd(8, "▱"), fg: theme.accent }],
    })),
  ]
}

export function EstimatePicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const { ws } = services
  const issues = rows(ws, ids)
  return (
    <Picker
      title={titled(ws, "Estimate", issues)}
      items={estimateItems(ws, theme, issues[0]!.teamId)}
      checked={issues.map((issue) => (issue.estimate === null ? NONE : String(issue.estimate)))}
      onPick={(value) => apply(services, ids, { estimate: value === NONE ? null : Number(value) })}
    />
  )
}

/** Date suggestions, or the date that the typed text means. Item ids are dates. */
export function dateItems(theme: Theme, today: string, query: string, clearable: boolean): PickerItem[] {
  const item = (date: string, name: string): PickerItem => ({
    id: date,
    name,
    aside: [{ text: formatDate(date, today), fg: theme.faint }],
  })
  const friday = addDays(weekStart(today), 4)
  const common = [
    item(today, "Today"),
    item(addDays(today, 1), "Tomorrow"),
    item(friday > today ? friday : addDays(friday, 7), friday > today ? "End of this week" : "End of next week"),
    item(addDays(today, 7), "In one week"),
    item(addDays(today, 14), "In two weeks"),
    item(addDays(today, 30), "In a month"),
    ...(clearable ? [{ id: NONE, name: "No date" }] : []),
  ]
  if (!query.trim()) return common
  const date = parseDate(query, today)
  const listed = matching(common, query).filter((entry) => entry.id !== date)
  if (!date) return listed
  return [item(date, new Date(`${date}T12:00`).toLocaleDateString("en", { weekday: "long" })), ...listed]
}

export const DATE_PLACEHOLDER = "friday, jan 12, 2w, 2027-01-31"

export function DuePicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const today = useToday()
  const issues = rows(services.ws, ids)
  return (
    <Picker
      title={titled(services.ws, "Due date of", issues)}
      placeholder={DATE_PLACEHOLDER}
      items={(query) =>
        dateItems(
          theme,
          today,
          query,
          issues.some((issue) => issue.dueDate !== null),
        )
      }
      checked={issues.map((issue) => issue.dueDate ?? NONE)}
      onPick={(date) => apply(services, ids, { dueDate: date === NONE ? null : date })}
    />
  )
}

/** Intervals, each with the date that the next issue would get. */
export function repeatItems(theme: Theme, today: string, query: string, due: string | null, clearable: boolean) {
  const typed = parseRepeat(query)
  const common = COMMON_REPEATS.filter((repeat) => !query.trim() || fuzzy(query, repeatName(repeat)))
  const item = (repeat: string): PickerItem => ({
    id: repeat,
    name: repeatName(repeat),
    aside: [{ text: `next ${formatDate(continueRepeat(due, repeat, today).dueDate, today)}`, fg: theme.faint }],
  })
  return [
    ...[...new Set([...(typed ? [typed] : []), ...common])].map(item),
    ...(clearable && !query.trim() ? [{ id: NONE, name: "Does not repeat" }] : []),
  ]
}

export const REPEAT_PLACEHOLDER = "weekly, 10 days, 3m"

export function RepeatPicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const today = useToday()
  const issues = rows(services.ws, ids)
  const due = issues.length === 1 ? issues[0]!.dueDate : null
  return (
    <Picker
      title={titled(services.ws, "Repeat", issues)}
      placeholder={REPEAT_PLACEHOLDER}
      items={(query) =>
        repeatItems(
          theme,
          today,
          query,
          due,
          issues.some((issue) => issue.repeat !== null),
        )
      }
      checked={issues.map((issue) => (issue.repeat ? intervalOf(issue.repeat) : NONE))}
      onPick={(repeat) => apply(services, ids, { repeat: repeat === NONE ? null : repeat })}
    />
  )
}

/** The current and the coming cycles of a team. */
export function cycleItems(ws: Workspace, theme: Theme, teamId: string, today: string): PickerItem[] {
  const cycles = teamCycles(ws, teamId).filter((cycle) => cyclePhase(cycle, today) !== "past")
  return [
    { id: NONE, name: "No cycle" },
    ...cycles.map((cycle) => ({
      id: cycle.id,
      name: cycleName(cycle),
      keywords: cyclePhase(cycle, today),
      group: cyclePhase(cycle, today) === "current" ? "Current" : "Upcoming",
      aside: [
        { text: `${formatDate(cycle.startDate, today)} to ${formatDate(cycle.endDate, today)}`, fg: theme.faint },
      ],
    })),
  ]
}

export function CyclePicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const today = useToday()
  const { ws } = services
  const issues = rows(ws, ids)
  return (
    <Picker
      title={titled(ws, "Cycle of", issues)}
      items={cycleItems(ws, theme, issues[0]!.teamId, today)}
      checked={issues.map((issue) => issue.cycleId ?? NONE)}
      onPick={(id) => apply(services, ids, { cycleId: id === NONE ? null : id })}
    />
  )
}

/** Projects for a menu, with those of the team first. */
export function projectItems(ws: Workspace, theme: Theme, teamId: string): PickerItem[] {
  return liveProjects(ws)
    .toSorted(
      (a, b) => Number(b.teamIds.includes(teamId)) - Number(a.teamIds.includes(teamId)) || a.sortOrder - b.sortOrder,
    )
    .map((project) => ({
      id: project.id,
      name: project.name,
      icon: [projectGlyph(theme, project)],
      group: project.teamIds.includes(teamId) ? ws.get("teams", teamId)!.name : "Other teams",
    }))
}

export function ProjectPicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const { ws } = services
  const issues = rows(ws, ids)
  return (
    <Picker
      title={titled(ws, "Project of", issues)}
      items={[{ id: NONE, name: "No project" }, ...projectItems(ws, theme, issues[0]!.teamId)]}
      checked={issues.map((issue) => issue.projectId ?? NONE)}
      onPick={(id) => apply(services, ids, { projectId: id === NONE ? null : id })}
    />
  )
}

/** Milestones of a project, or of every project when there is none yet. */
export function milestoneItems(ws: Workspace, theme: Theme, projectId: string | null, today: string): PickerItem[] {
  const project = ws.get("projects", projectId)
  const projects = project ? [project] : liveProjects(ws)
  const milestones = projects.flatMap((entry) =>
    projectMilestones(ws, entry.id).map((milestone) => ({
      id: milestone.id,
      name: milestone.name,
      group: entry.name,
      icon: [{ text: "◆", fg: theme.hues[entry.hue] }],
      aside: [{ text: milestone.targetDate ? formatDate(milestone.targetDate, today) : "", fg: theme.faint }],
    })),
  )
  return [{ id: NONE, name: "No milestone" }, ...milestones]
}

export function MilestonePicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const today = useToday()
  const { ws } = services
  const issues = rows(ws, ids)
  return (
    <Picker
      title={titled(ws, "Milestone of", issues)}
      items={milestoneItems(ws, theme, issues[0]!.projectId, today)}
      checked={issues.map((issue) => issue.milestoneId ?? NONE)}
      onPick={(id) => apply(services, ids, { milestoneId: id === NONE ? null : id })}
    />
  )
}

export function teamItems(ws: Workspace, theme: Theme): PickerItem[] {
  return ws.all("teams").map((team) => ({
    id: team.id,
    name: team.name,
    keywords: team.key,
    icon: [{ text: "■", fg: theme.hues[team.hue] }],
    aside: [{ text: team.key, fg: theme.faint }],
  }))
}

export function TeamPicker({ ids }: Target) {
  const services = useServices()
  const theme = useTheme()
  const { ws } = services
  const issues = rows(ws, ids)
  return (
    <Picker
      title={titled(ws, "Move", issues)}
      items={teamItems(ws, theme)}
      checked={issues.map((issue) => issue.teamId)}
      onPick={(teamId) => apply(services, ids, { teamId })}
    />
  )
}

// Choosing another issue

interface IssueSearchProps {
  title: string
  /** Issues that cannot be chosen. */
  exclude?: string[]
  /** Adds a first row for "no issue". */
  noneName?: string
  onPick: (issueId: string | null) => void
}

/** Finds any issue by key or text. Shows recently changed issues until something is typed. */
export function IssueSearch({ title, exclude = [], noneName, onPick }: IssueSearchProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const find = (query: string): PickerItem[] => {
    const issues = query.trim()
      ? search(ws, query, 40).flatMap((hit) => (hit.kind === "issue" ? (ws.get("issues", hit.id) ?? []) : []))
      : ws
          .all("issues")
          .filter(isLive)
          .toSorted((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 20)
    const found = issues
      .filter((issue) => !exclude.includes(issue.id))
      .map((issue) => ({
        id: issue.id,
        name: issue.title,
        icon: [
          statusSeg(ws, theme, statusOf(ws, issue)),
          { text: ` ${issueKey(ws, issue).padEnd(8)}`, fg: theme.faint },
        ],
      }))
    return noneName && !query.trim() ? [{ id: NONE, name: noneName }, ...found] : found
  }
  return (
    <Picker
      title={title}
      placeholder="Search issues"
      width={84}
      items={find}
      onPick={(id) => onPick(id === NONE ? null : id)}
    />
  )
}

export function ParentPicker({ ids }: Target) {
  const services = useServices()
  const issues = rows(services.ws, ids)
  return (
    <IssueSearch
      title={titled(services.ws, "Parent of", issues)}
      exclude={ids}
      noneName={issues.some((issue) => issue.parentId) ? "No parent" : undefined}
      onPick={(parentId) => apply(services, ids, { parentId })}
    />
  )
}

/** First asks how the issue relates, then to which one. */
export function RelationPicker({ issueId }: { issueId: string }) {
  const { ws, ui } = useServices()
  const key = issueKey(ws, ws.get("issues", issueId)!)
  const items = (Object.entries(RELATION_NAMES) as [RelationSide, string][])
    .filter(([side]) => side !== "duplicated_by")
    .map(([side, name]) => ({ id: side, name: `${name}…` }))
  const next = (side: RelationSide) =>
    ui.open(
      <IssueSearch
        title={`${key}: ${RELATION_NAMES[side].toLowerCase()}`}
        exclude={[issueId]}
        onPick={(otherId) => otherId && ui.perform(() => relateIssues(ws, issueId, side, otherId))}
      />,
    )
  return <Picker title={`Relate ${key}`} items={items} onPick={(side) => next(side as RelationSide)} />
}
