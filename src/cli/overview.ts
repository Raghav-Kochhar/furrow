// Projects, cycles, teams, people and labels.

import { postUpdate } from "../core/actions/projects.ts"
import { issueSummary, projectDetail, projectSummary, resolveProject, resolveTeam } from "../core/external.ts"
import {
  HEALTH,
  compareStatus,
  currentCycle,
  cycleIssues,
  cycleName,
  healthName,
  healthOf,
  isLive,
  isOpen,
  liveProjects,
  priorityName,
  progressOf,
  projectIssues,
  projectMilestones,
  projectStatusName,
  statusOf,
  teamStatuses,
  updatesOf,
} from "../core/model.ts"
import { compareIssues } from "../core/query.ts"
import type { Health, Project } from "../core/schema.ts"
import { daysBetween, formatDate, plural, toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { JSON_OPTION, NO_WORDS, UsageError, choice, command } from "./command.ts"
import { issueColumns } from "./issues.ts"
import type { Cell, Style, Ui } from "./ui.ts"

const HEALTH_STYLES: Record<Health, Style> = { on_track: "green", at_risk: "yellow", off_track: "red" }

function healthCell(health: Health | null): Cell {
  return health ? [healthName(health), HEALTH_STYLES[health]] : ""
}

/** Work in progress first, finished projects last. */
function projectsInOrder(ws: Workspace): Project[] {
  const order = ["active", "planned", "paused", "backlog", "completed", "canceled"]
  return liveProjects(ws).toSorted(
    (a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.sortOrder - b.sortOrder,
  )
}

const projectList = command({
  name: "project list",
  usage: "",
  about: "List projects",
  words: NO_WORDS,
  options: { json: JSON_OPTION },
  examples: ["furrow project list"],
  run({ ws, values, ui, now }) {
    const projects = projectsInOrder(ws)
    if (values.json) return ui.json(projects.map((project) => projectSummary(ws, project)))
    if (projects.length === 0) return ui.line("There are no projects yet")
    ui.printTable(projects, [
      { title: "Project", cell: (project) => project.name, flex: true },
      { title: "Status", cell: (project) => projectStatusName(project.status) },
      { title: "Health", cell: (project) => healthCell(healthOf(ws, project.id)), drop: 1 },
      {
        title: "Done",
        cell: (project) => {
          const { done, total } = progressOf(ws, projectIssues(ws, project.id))
          return total === 0 ? "" : `${Math.floor((done / total) * 100)}%`
        },
        drop: 2,
      },
      {
        title: "Target",
        cell: ({ targetDate }) => (targetDate ? formatDate(targetDate, toDate(now)) : ""),
        drop: 3,
      },
      { title: "Lead", cell: (project) => ws.get("users", project.leadId)?.handle ?? "", drop: 4 },
    ])
  },
})

const projectView = command({
  name: "project view",
  usage: "NAME",
  about: "Show one project with its milestones and updates",
  words: { min: 1, max: Infinity, missing: "Say which project to show" },
  options: { json: JSON_OPTION },
  examples: ['furrow project view "Night mode"'],
  run({ ws, values, words, ui, now }) {
    const project = resolveProject(ws, words.join(" "))
    if (values.json) ui.json(projectDetail(ws, project))
    else printProject(ws, project, ui, now)
  },
})

function printProject(ws: Workspace, project: Project, ui: Ui, now: number): void {
  const today = toDate(now)
  const date = (value: string | null) => value && formatDate(value, today)
  const names = (ids: string[]) => ids.map((id) => ws.get("users", id)?.name ?? "unknown").join(", ")

  ui.paragraph(project.name, { style: "bold" })
  if (project.summary) ui.paragraph(project.summary)
  ui.line()
  ui.pairs([
    ["Status", projectStatusName(project.status)],
    ["Health", healthCell(healthOf(ws, project.id))],
    ["Priority", project.priority === 0 ? null : priorityName(project.priority)],
    ["Lead", ws.get("users", project.leadId)?.name ?? null],
    ["Members", names(project.memberIds)],
    ["Teams", project.teamIds.map((id) => ws.get("teams", id)!.name).join(", ")],
    ["Start", date(project.startDate)],
    ["Target", date(project.targetDate)],
  ])
  ui.line()
  ui.row(ui.progress(progressOf(ws, projectIssues(ws, project.id))))

  if (project.description.trim()) {
    ui.line()
    ui.paragraph(project.description)
  }

  const milestones = projectMilestones(ws, project.id)
  if (milestones.length) {
    ui.heading("Milestones")
    ui.printTable(milestones, [
      { title: "Name", cell: (milestone) => milestone.name, flex: true },
      {
        title: "Finished",
        cell: (milestone) => {
          const issues = ws.where("issues", "milestoneId", milestone.id).filter(isLive)
          return `${issues.filter((issue) => !isOpen(ws, issue)).length} of ${issues.length}`
        },
      },
      { title: "Target", cell: (milestone) => date(milestone.targetDate) ?? "" },
    ])
  }

  const updates = updatesOf(ws, project.id)
  if (updates.length) ui.heading("Updates")
  updates.forEach((update, i) => {
    if (i > 0) ui.line()
    const heading = `${healthName(update.health)}, ${date(toDate(update.createdAt))}, ${names([update.authorId])}`
    ui.paragraph(heading, { style: HEALTH_STYLES[update.health] })
    ui.paragraph(update.body, { indent: 2 })
  })
}

const HEALTH_VALUES = HEALTH.map((entry) => entry.value)

const projectUpdate = command({
  name: "project update",
  usage: "NAME TEXT",
  about: "Post a status update on a project",
  words: { min: 2, max: 2, missing: "Give a project name and a text, each in quotes" },
  options: { health: { type: "string", hint: "HEALTH", about: `${HEALTH_VALUES.join(", ")}. Required` } },
  examples: ['furrow project update "Night mode" --health at_risk "Waiting for the new display"'],
  run({ ws, values, words: [name, text], ui }) {
    if (values.health === undefined) throw new UsageError(`Add --health with one of ${HEALTH_VALUES.join(", ")}`)
    const health = choice("health", values.health, HEALTH_VALUES)
    const project = resolveProject(ws, name!)
    postUpdate(ws, "project", project.id, health, text!)
    ui.paragraph(`Posted an update on ${project.name}: ${healthName(health).toLowerCase()}`)
  },
})

const cycle = command({
  name: "cycle",
  usage: "",
  about: "Show the current cycle of each team",
  words: NO_WORDS,
  options: { team: { type: "string", hint: "NAV", about: "Only this team" }, json: JSON_OPTION },
  examples: ["furrow cycle --team NAV"],
  run({ ws, values, ui, now }) {
    const today = toDate(now)
    const teams =
      values.team === undefined ? teamsInOrder(ws).filter((team) => team.cycles) : [resolveTeam(ws, values.team)]
    const found = teams.map((team) => {
      const current = currentCycle(ws, team.id, today)
      const issues = current ? cycleIssues(ws, current.id) : []
      const open = issues
        .filter((issue) => isOpen(ws, issue))
        .toSorted((a, b) => -compareStatus(statusOf(ws, a), statusOf(ws, b)) || compareIssues(ws, "priority")(a, b))
      return { team, current, progress: progressOf(ws, issues), open }
    })
    if (values.json) {
      return ui.json(
        found.flatMap(({ team, current, progress, open }) =>
          current
            ? {
                team: team.key,
                name: cycleName(current),
                number: current.number,
                start: current.startDate,
                end: current.endDate,
                progress: { doneIssuePoints: progress.done, totalIssuePoints: progress.total, issues: progress.issues },
                openIssues: open.map((issue) => issueSummary(ws, issue)),
              }
            : [],
        ),
      )
    }
    if (found.length === 0) return ui.line("No team uses cycles")
    found.forEach(({ team, current, progress, open }, i) => {
      if (i > 0) ui.line()
      if (!current) return ui.paragraph(`${team.name} has no current cycle`)
      const left = daysBetween(today, current.endDate)
      const dates = `${formatDate(current.startDate, today)} to ${formatDate(current.endDate, today)}`
      ui.paragraph(`${team.name}, ${cycleName(current)}`, { style: "bold" })
      ui.paragraph(`${dates}, ${left === 0 ? "last day" : `${plural(left, "day")} left`}`, { style: "dim" })
      ui.row(ui.progress(progress))
      if (open.length) ui.printTable(open, issueColumns(ws, now))
      else if (progress.total) ui.line("No open issues")
    })
  },
})

const teamsInOrder = (ws: Workspace) => ws.all("teams").toSorted((a, b) => a.position - b.position)

const teamList = command({
  name: "team list",
  usage: "",
  about: "List teams",
  words: NO_WORDS,
  options: { json: JSON_OPTION },
  examples: ["furrow team list"],
  run({ ws, values, ui }) {
    const rows = teamsInOrder(ws).map((team) => ({
      key: team.key,
      name: team.name,
      description: team.description,
      openIssues: ws.where("issues", "teamId", team.id).filter((issue) => isLive(issue) && isOpen(ws, issue)).length,
      statuses: teamStatuses(ws, team.id).map((status) => ({ name: status.name, type: status.category })),
      estimates: team.estimates,
      cycles: team.cycles,
      repo: team.repo,
    }))
    if (values.json) return ui.json(rows)
    ui.printTable(rows, [
      { title: "Key", cell: (team) => [team.key, "cyan"] },
      { title: "Name", cell: (team) => team.name, flex: true },
      { title: "Open", cell: (team) => String(team.openIssues), drop: 1 },
      { title: "Repository", cell: (team) => team.repo ?? "", drop: 2 },
    ])
  },
})

const userList = command({
  name: "user list",
  usage: "",
  about: "List people and agents",
  words: NO_WORDS,
  options: { json: JSON_OPTION },
  examples: ["furrow user list"],
  run({ ws, values, ui }) {
    const rows = ws.all("users").map(({ id, handle, name, email, title, kind, role, active }) => ({
      handle,
      name,
      email,
      title,
      kind,
      role,
      active,
      me: id === ws.me.id,
    }))
    if (values.json) return ui.json(rows)
    ui.printTable(rows, [
      { title: "Handle", cell: (user) => [user.handle, "cyan"] },
      { title: "Name", cell: (user) => (user.me ? `${user.name} (you)` : user.name), flex: true },
      { title: "Title", cell: (user) => user.title, drop: 1 },
      { title: "Email", cell: (user) => user.email, drop: 2 },
      { title: "", cell: (user) => (user.active ? "" : ["inactive", "dim"]) },
    ])
  },
})

const labelList = command({
  name: "label list",
  usage: "",
  about: "List labels",
  words: NO_WORDS,
  options: { json: JSON_OPTION },
  examples: ["furrow label list"],
  run({ ws, values, ui }) {
    const rows = ws
      .all("labels")
      .map((label) => ({
        name: label.name,
        group: label.group,
        team: ws.get("teams", label.teamId)?.key ?? null,
        description: label.description,
      }))
      .toSorted((a, b) => (a.group ?? "").localeCompare(b.group ?? "") || a.name.localeCompare(b.name))
    if (values.json) return ui.json(rows)
    if (rows.length === 0) return ui.line("There are no labels yet")
    ui.printTable(rows, [
      { title: "Label", cell: (label) => label.name },
      { title: "Group", cell: (label) => label.group ?? "", drop: 1 },
      { title: "Team", cell: (label) => label.team ?? "every team", drop: 2 },
      { title: "Description", cell: (label) => label.description, flex: true },
    ])
  },
})

export const overviewCommands = [projectList, projectView, projectUpdate, cycle, teamList, userList, labelList]
