import { INITIATIVE_STATUSES, healthName, projectMilestones, projectStatusName } from "../model.ts"
import type { Health, Initiative, Milestone, Project, Update } from "../schema.ts"
import { addDays, newId, plural } from "../util.ts"
import type { Workspace } from "../workspace.ts"
import { removeCommentsOn } from "./comments.ts"
import { notify, recordActivity } from "./events.ts"
import { removeFavorites } from "./organize.ts"

// Projects

export type ProjectInput = Pick<Project, "name" | "teamIds"> &
  Partial<
    Pick<
      Project,
      "summary" | "description" | "hue" | "status" | "priority" | "leadId" | "memberIds" | "startDate" | "targetDate"
    >
  >

export type ProjectPatch = Partial<Omit<Project, "id" | "createdAt" | "updatedAt" | "completedAt">>

function checkDates({ startDate, targetDate }: Partial<Pick<Project, "startDate" | "targetDate">>): void {
  if (startDate && targetDate && targetDate < startDate) throw new Error("A project cannot end before it starts")
}

export function createProject(ws: Workspace, input: ProjectInput): Project {
  const name = input.name.trim()
  if (!name) throw new Error("A project needs a name")
  if (input.teamIds.length === 0) throw new Error("A project needs at least one team")
  checkDates(input)
  return ws.transact(`Created the project ${name}`, () => {
    const now = ws.now()
    const project = ws.insert("projects", {
      id: newId("prj"),
      summary: "",
      description: "",
      hue: "wheat",
      status: "planned",
      priority: 0,
      leadId: null,
      memberIds: [],
      startDate: null,
      targetDate: null,
      ...input,
      name,
      sortOrder: ws.all("projects").reduce((max, other) => Math.max(max, other.sortOrder), 0) + 1024,
      createdAt: now,
      updatedAt: now,
      completedAt: input.status === "completed" ? now : null,
      archivedAt: null,
    })
    recordActivity(ws, "project", project.id, "created", null, null)
    return project
  })
}

const TRACKED = ["name", "status", "priority", "leadId", "startDate", "targetDate"] as const

export function updateProject(ws: Workspace, id: string, patch: ProjectPatch): void {
  const project = ws.get("projects", id)
  if (!project) throw new Error(`There is no project with id ${id}`)
  if (patch.name !== undefined && !patch.name.trim()) throw new Error("A project needs a name")
  if (patch.teamIds?.length === 0) throw new Error("A project needs at least one team")
  if (patch.startDate !== undefined || patch.targetDate !== undefined) checkDates({ ...project, ...patch })
  const moved = patch.status !== undefined && patch.status !== project.status
  const label = moved ? `Moved ${project.name} to ${projectStatusName(patch.status!)}` : `Edited ${project.name}`
  ws.transact(label, () => {
    const now = ws.now()
    const before = ws.get("projects", id)!
    const completedAt = patch.status
      ? patch.status === "completed"
        ? (before.completedAt ?? now)
        : null
      : before.completedAt
    if (ws.update("projects", id, { ...patch, completedAt }) === before) return
    const saved = ws.update("projects", id, { updatedAt: now })
    for (const field of TRACKED) {
      if (saved[field] === before[field]) continue
      const text = (value: string | number | null) => (value === null ? null : String(value))
      recordActivity(ws, "project", id, field, text(before[field]), text(saved[field]))
    }
  })
}

/** Moves the dates of a project and of its milestones by a number of days. */
export function shiftProject(ws: Workspace, id: string, days: number): void {
  const project = ws.get("projects", id)
  if (!project) throw new Error(`There is no project with id ${id}`)
  const moved = (date: string | null) => date && addDays(date, days)
  ws.transact(`Moved ${project.name} ${plural(Math.abs(days), "day")} ${days < 0 ? "earlier" : "later"}`, () => {
    updateProject(ws, id, { startDate: moved(project.startDate), targetDate: moved(project.targetDate) })
    for (const milestone of ws.where("milestones", "projectId", id))
      ws.update("milestones", milestone.id, { targetDate: moved(milestone.targetDate) })
  })
}

/** Archives a project. Its issues stay and keep pointing at it. */
export function archiveProject(ws: Workspace, id: string): void {
  ws.transact(`Archived ${ws.get("projects", id)?.name}`, () => updateProject(ws, id, { archivedAt: ws.now() }))
}

export function restoreProject(ws: Workspace, id: string): void {
  ws.transact(`Restored ${ws.get("projects", id)?.name}`, () => updateProject(ws, id, { archivedAt: null }))
}

// Milestones

export function createMilestone(
  ws: Workspace,
  projectId: string,
  input: Pick<Milestone, "name"> & Partial<Milestone>,
): Milestone {
  const name = input.name.trim()
  if (!name) throw new Error("A milestone needs a name")
  return ws.transact(`Created the milestone ${name}`, () => {
    const siblings = ws.where("milestones", "projectId", projectId)
    return ws.insert("milestones", {
      id: newId("mls"),
      projectId,
      name,
      description: input.description ?? "",
      targetDate: input.targetDate ?? null,
      position: siblings.reduce((max, other) => Math.max(max, other.position), 0) + 1,
    })
  })
}

export function updateMilestone(ws: Workspace, id: string, patch: Partial<Omit<Milestone, "id" | "projectId">>): void {
  if (patch.name !== undefined && !patch.name.trim()) throw new Error("A milestone needs a name")
  ws.transact(`Edited the milestone ${ws.get("milestones", id)?.name}`, () => ws.update("milestones", id, patch))
}

/** Swaps a milestone with the one before it (-1) or after it (1). Nothing happens at the ends of the list. */
export function moveMilestone(ws: Workspace, id: string, by: -1 | 1): void {
  const milestone = ws.get("milestones", id)
  if (!milestone) return
  const siblings = projectMilestones(ws, milestone.projectId)
  const other = siblings[siblings.findIndex((entry) => entry.id === id) + by]
  if (!other) return
  ws.transact(`Moved the milestone ${milestone.name}`, () => {
    ws.update("milestones", id, { position: other.position })
    ws.update("milestones", other.id, { position: milestone.position })
  })
}

/** Deletes a milestone. Its issues stay in the project. */
export function deleteMilestone(ws: Workspace, id: string): void {
  ws.transact(`Deleted the milestone ${ws.get("milestones", id)?.name}`, () => {
    for (const issue of ws.where("issues", "milestoneId", id)) ws.update("issues", issue.id, { milestoneId: null })
    ws.remove("milestones", id)
  })
}

// Status updates

export function postUpdate(
  ws: Workspace,
  subject: Update["subject"],
  subjectId: string,
  health: Health,
  body: string,
): Update {
  const text = body.trim()
  if (!text) throw new Error("An update needs some text")
  const name = (subject === "project" ? ws.get("projects", subjectId) : ws.get("initiatives", subjectId))?.name
  return ws.transact(`Posted an update on ${name}`, () => {
    const update = ws.insert("updates", {
      id: newId("upd"),
      subject,
      subjectId,
      authorId: ws.actorId,
      health,
      body: text,
      reactions: {},
      createdAt: ws.now(),
      editedAt: null,
    })
    if (subject === "project") {
      const project = ws.get("projects", subjectId)!
      if (project.leadId === ws.me.id || project.memberIds.includes(ws.me.id)) {
        notify(ws, { kind: "project_update", projectId: subjectId, detail: healthName(health) })
      }
    }
    return update
  })
}

export function editUpdate(ws: Workspace, id: string, health: Health, body: string): void {
  const text = body.trim()
  if (!text) throw new Error("An update needs some text")
  ws.transact("Edited an update", () => ws.update("updates", id, { health, body: text, editedAt: ws.now() }))
}

/** Removes an update together with its comments. */
function removeUpdate(ws: Workspace, id: string): void {
  removeCommentsOn(ws, id)
  ws.remove("updates", id)
}

export function deleteUpdate(ws: Workspace, id: string): void {
  ws.transact("Deleted an update", () => removeUpdate(ws, id))
}

// Initiatives

export type InitiativeInput = Pick<Initiative, "name"> &
  Partial<Pick<Initiative, "summary" | "description" | "hue" | "status" | "ownerId" | "targetDate" | "projectIds">>

export function createInitiative(ws: Workspace, input: InitiativeInput): Initiative {
  const name = input.name.trim()
  if (!name) throw new Error("An initiative needs a name")
  return ws.transact(`Created the initiative ${name}`, () => {
    const now = ws.now()
    return ws.insert("initiatives", {
      id: newId("ini"),
      summary: "",
      description: "",
      hue: "teal",
      status: "planned",
      ownerId: null,
      targetDate: null,
      projectIds: [],
      ...input,
      name,
      position: ws.all("initiatives").reduce((max, other) => Math.max(max, other.position), 0) + 1,
      createdAt: now,
      updatedAt: now,
    })
  })
}

export function updateInitiative(
  ws: Workspace,
  id: string,
  patch: Partial<Omit<Initiative, "id" | "createdAt" | "updatedAt">>,
): void {
  const initiative = ws.get("initiatives", id)
  if (!initiative) throw new Error(`There is no initiative with id ${id}`)
  if (patch.name !== undefined && !patch.name.trim()) throw new Error("An initiative needs a name")
  const status = patch.status !== initiative.status && INITIATIVE_STATUSES.find(({ value }) => value === patch.status)
  ws.transact(status ? `Moved ${initiative.name} to ${status.name}` : `Edited ${initiative.name}`, () => {
    if (ws.update("initiatives", id, patch) !== initiative) ws.update("initiatives", id, { updatedAt: ws.now() })
  })
}

/** Deletes an initiative. Its projects and documents stay. */
export function deleteInitiative(ws: Workspace, id: string): void {
  ws.transact(`Deleted the initiative ${ws.get("initiatives", id)?.name}`, () => {
    for (const update of ws.where("updates", "subjectId", id)) removeUpdate(ws, update.id)
    for (const document of ws.where("documents", "initiativeId", id))
      ws.update("documents", document.id, { initiativeId: null })
    removeCommentsOn(ws, id)
    removeFavorites(ws, id)
    ws.remove("initiatives", id)
  })
}
