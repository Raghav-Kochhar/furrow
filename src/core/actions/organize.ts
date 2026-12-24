// Teams, people, statuses, labels, views, favorites, documents, templates, drafts, links and the inbox.

import { cycleName, everyRow, firstStatus, issueKey, teamLabels, teamStatuses } from "../model.ts"
import type {
  Display,
  Document,
  Draft,
  Favorite,
  FavoriteKind,
  Filter,
  Hue,
  Label,
  Link,
  Notification,
  Status,
  StatusCategory,
  TableName,
  Tables,
  Team,
  Template,
  User,
  View,
} from "../schema.ts"
import { HUES } from "../schema.ts"
import { cleanName, cleanPatch, newId, oneLine, slugify } from "../util.ts"
import { Workspace } from "../workspace.ts"
import { notifyIssue, recordActivity } from "./events.ts"
import { updateIssues } from "./issues.ts"

// People

export function createUser(ws: Workspace, input: Pick<User, "name"> & Partial<User>): User {
  const name = cleanName(input.name, "A person needs a name")
  return ws.transact(`Added ${name}`, () =>
    ws.insert("users", {
      id: newId("usr"),
      handle: slugify(name).split("-")[0] || "user",
      email: "",
      title: "",
      hue: HUES[ws.all("users").length % HUES.length]!,
      kind: "human",
      role: "member",
      active: true,
      createdAt: ws.now(),
      ...input,
      name,
    }),
  )
}

/** The user that stands for an agent, such as a coding assistant connected over MCP. Created on first use. */
export function ensureAgent(ws: Workspace, name: string): User {
  const handle = slugify(name) || "agent"
  const existing = ws.all("users").find((user) => user.kind === "agent" && user.handle === handle)
  return existing ?? createUser(ws, { name, handle, kind: "agent", title: "Agent", hue: "iris" })
}

export function updateUser(ws: Workspace, id: string, patch: Partial<Omit<User, "id" | "kind">>): void {
  if (patch.active === false && id === ws.me.id) throw new Error("You use this workspace, so you have to stay active")
  ws.transact(`Edited ${ws.get("users", id)?.name}`, () => ws.update("users", id, patch))
}

/** Adds a person, or edits one when there is an id. Mentions need a handle that is one word and belongs to one person. */
export function savePerson(
  ws: Workspace,
  input: Pick<User, "name" | "handle" | "title" | "email" | "role" | "hue"> & { id?: string },
): User {
  const { id, ...fields } = input
  const name = cleanName(fields.name, "A person needs a name")
  const handle = fields.handle.trim().replace(/^@/, "").toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(handle))
    throw new Error('A handle is one word of letters and digits, such as "ana"')
  if (ws.all("users").some((user) => user.id !== id && user.handle.toLowerCase() === handle))
    throw new Error(`The handle ${handle} is already in use`)
  if (!id) return createUser(ws, { ...fields, handle })
  updateUser(ws, id, { ...fields, name, handle })
  return ws.get("users", id)!
}

// Teams and statuses

export const DEFAULT_STATUSES: [string, StatusCategory, Hue][] = [
  ["Triage", "triage", "amber"],
  ["Backlog", "backlog", "stone"],
  ["Ready", "unstarted", "sky"],
  ["In progress", "started", "wheat"],
  ["In review", "started", "teal"],
  ["Done", "completed", "moss"],
  ["Canceled", "canceled", "stone"],
  ["Duplicate", "canceled", "stone"],
]

function checkRepo(repo: string | null | undefined): void {
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('A repository looks like "owner/name"')
}

/** A typed key the way it is stored. `ownId` is the team that may already have it. */
function checkKey(ws: Workspace, text: string, ownId?: string): string {
  const key = text.trim().toUpperCase()
  if (!/^[A-Z][A-Z0-9]{0,6}$/.test(key))
    throw new Error("A team key is 1 to 7 letters and digits, and starts with a letter")
  if (ws.all("teams").some((team) => team.key === key && team.id !== ownId))
    throw new Error(`The key ${key} is already in use`)
  return key
}

export function createTeam(ws: Workspace, input: Pick<Team, "key" | "name"> & Partial<Team>): Team {
  const key = checkKey(ws, input.key)
  const name = cleanName(input.name, "A team needs a name")
  checkRepo(input.repo)
  return ws.transact(`Created the team ${name}`, () => {
    const team = ws.insert("teams", {
      id: newId("tem"),
      description: "",
      hue: HUES[ws.all("teams").length % HUES.length]!,
      position: ws.all("teams").length,
      cycles: true,
      cycleWeeks: 2,
      triage: true,
      estimates: "fibonacci",
      repo: null,
      repoAutomation: true,
      nextNumber: 1,
      createdAt: ws.now(),
      ...input,
      key,
      name,
    })
    DEFAULT_STATUSES.forEach(([name, category, hue], position) => {
      ws.insert("statuses", { id: newId("sts"), teamId: team.id, name, description: "", category, hue, position })
    })
    return team
  })
}

export function updateTeam(
  ws: Workspace,
  id: string,
  patch: Partial<Omit<Team, "id" | "nextNumber" | "createdAt">>,
): void {
  checkRepo(patch.repo)
  const checked = { ...cleanPatch(patch, "A team needs a name") }
  if (checked.key !== undefined) checked.key = checkKey(ws, checked.key, id)
  ws.transact(`Edited the team ${ws.get("teams", id)?.name}`, () => ws.update("teams", id, checked))
}

/** Lists group statuses by name, so a team cannot have the same one twice. */
function checkStatusName(ws: Workspace, teamId: string, name: string, ownId?: string): void {
  const clash = teamStatuses(ws, teamId).find(
    (status) => status.id !== ownId && status.name.toLowerCase() === name.toLowerCase(),
  )
  if (clash) throw new Error(`There is already a status ${clash.name}`)
}

export function createStatus(ws: Workspace, teamId: string, text: string, category: StatusCategory, hue: Hue): Status {
  const name = cleanName(text, "A status needs a name")
  checkStatusName(ws, teamId, name)
  return ws.transact(`Created the status ${name}`, () => {
    const siblings = ws.where("statuses", "teamId", teamId)
    const position = siblings.reduce((max, status) => Math.max(max, status.position), 0) + 1
    return ws.insert("statuses", {
      id: newId("sts"),
      teamId,
      name,
      description: "",
      category,
      hue,
      position,
    })
  })
}

/** Another status of the same type. Every team needs at least one of each type, because automation relies on them. */
function sibling(ws: Workspace, status: Status): Status {
  const other = ws
    .where("statuses", "teamId", status.teamId)
    .find((entry) => entry.id !== status.id && entry.category === status.category)
  if (!other) throw new Error(`${status.name} is the only status of its type, so it has to stay`)
  return other
}

export function updateStatus(ws: Workspace, id: string, patch: Partial<Pick<Status, "name" | "hue">>): void {
  const status = ws.get("statuses", id)
  if (!status) return
  const checked = cleanPatch(patch, "A status needs a name")
  if (checked.name !== undefined) checkStatusName(ws, status.teamId, checked.name, id)
  ws.transact(`Edited the status ${status.name}`, () => ws.update("statuses", id, checked))
}

/** Moves a status one place up or down among those of its type. */
export function reorderStatus(ws: Workspace, id: string, by: 1 | -1): void {
  const status = ws.get("statuses", id)!
  const siblings = teamStatuses(ws, status.teamId).filter((entry) => entry.category === status.category)
  const other = siblings[siblings.findIndex((entry) => entry.id === id) + by]
  if (!other) return
  ws.transact(`Moved the status ${status.name}`, () => {
    ws.update("statuses", id, { position: other.position })
    ws.update("statuses", other.id, { position: status.position })
  })
}

/** Deletes a status and moves its issues to another status of the same type. */
export function deleteStatus(ws: Workspace, id: string): void {
  const status = ws.get("statuses", id)
  if (!status) return
  const replacement = sibling(ws, status)
  ws.transact(`Deleted the status ${status.name}`, () => {
    const ids = ws.where("issues", "statusId", id).map((issue) => issue.id)
    if (ids.length) updateIssues(ws, ids, { statusId: replacement.id })
    ws.remove("statuses", id)
  })
}

// Labels

/** A team sees its own labels and those of the workspace, and no two of them can have the same name. */
function checkLabelName(ws: Workspace, teamId: string | null, name: string, ownId?: string): void {
  const near = teamId === null ? ws.all("labels") : teamLabels(ws, teamId)
  const clash = near.find((label) => label.id !== ownId && label.name.toLowerCase() === name.toLowerCase())
  if (!clash) return
  const owner = clash.teamId === teamId ? undefined : ws.get("teams", clash.teamId)
  throw new Error(`There is already a label ${clash.name}${owner ? ` in the team ${owner.name}` : ""}`)
}

export function createLabel(ws: Workspace, input: Pick<Label, "name"> & Partial<Label>): Label {
  const name = cleanName(input.name, "A label needs a name")
  checkLabelName(ws, input.teamId ?? null, name)
  return ws.transact(`Created the label ${name}`, () =>
    ws.insert("labels", {
      id: newId("lbl"),
      teamId: null,
      description: "",
      hue: HUES[ws.all("labels").length % HUES.length]!,
      group: null,
      ...input,
      name,
    }),
  )
}

export function updateLabel(ws: Workspace, id: string, patch: Partial<Omit<Label, "id" | "teamId">>): void {
  const label = ws.get("labels", id)
  if (!label) return
  const checked = cleanPatch(patch, "A label needs a name")
  if (checked.name !== undefined) checkLabelName(ws, label.teamId, checked.name, id)
  ws.transact(`Edited the label ${label.name}`, () => {
    ws.update("labels", id, checked)
    // In its new group the label may meet another one on the same issue, and only one can stay.
    if (patch.group)
      for (const issue of ws.where("issues", "labelIds", id)) updateIssues(ws, [issue.id], { labelIds: issue.labelIds })
  })
}

export function deleteLabel(ws: Workspace, id: string): void {
  ws.transact(`Deleted the label ${ws.get("labels", id)?.name}`, () => {
    for (const issue of ws.where("issues", "labelIds", id)) {
      ws.update("issues", issue.id, { labelIds: issue.labelIds.filter((labelId) => labelId !== id) })
    }
    removeFavorites(ws, id)
    ws.remove("labels", id)
  })
}

// Views and favorites

export function createView(
  ws: Workspace,
  input: { name: string; teamId: string | null; filter: Filter; display: Display } & Partial<View>,
): View {
  const name = cleanName(input.name, "A view needs a name")
  const now = ws.now()
  return ws.transact(`Created the view ${name}`, () =>
    ws.insert("views", {
      id: newId("viw"),
      description: "",
      hue: "teal",
      ownerId: ws.actorId,
      shared: true,
      createdAt: now,
      updatedAt: now,
      ...input,
      name,
    }),
  )
}

export function updateView(ws: Workspace, id: string, patch: Partial<Omit<View, "id" | "createdAt">>): void {
  ws.transact(`Edited the view ${ws.get("views", id)?.name}`, () =>
    ws.update("views", id, { ...cleanPatch(patch, "A view needs a name"), updatedAt: ws.now() }),
  )
}

export function deleteView(ws: Workspace, id: string): void {
  ws.transact(`Deleted the view ${ws.get("views", id)?.name}`, () => {
    removeFavorites(ws, id)
    ws.remove("views", id)
  })
}

export function isFavorite(ws: Workspace, targetId: string): boolean {
  return ws.where("favorites", "targetId", targetId).length > 0
}

function favoriteName(ws: Workspace, kind: FavoriteKind, id: string): string {
  if (kind === "issue") return issueKey(ws, ws.get("issues", id)!)
  if (kind === "cycle") return cycleName(ws.get("cycles", id)!)
  if (kind === "document") return ws.get("documents", id)!.title
  return ws.get(`${kind}s`, id)!.name
}

export function toggleFavorite(ws: Workspace, kind: FavoriteKind, targetId: string): void {
  const remove = isFavorite(ws, targetId)
  const name = favoriteName(ws, kind, targetId)
  ws.transact(remove ? `Removed ${name} from the favorites` : `Added ${name} to the favorites`, () => {
    if (remove) removeFavorites(ws, targetId)
    else {
      const position = ws.all("favorites").reduce((max, favorite) => Math.max(max, favorite.position), 0) + 1
      ws.insert("favorites", { id: newId("fav"), kind, targetId, position })
    }
  })
}

/** Drops the favorites that point at something about to be deleted. */
export function removeFavorites(ws: Workspace, targetId: string): void {
  for (const favorite of ws.where("favorites", "targetId", targetId)) ws.remove("favorites", favorite.id)
}

/** Favorites in sidebar order. One in the archive or the trash is left out until it is restored. */
export function favorites(ws: Workspace): Favorite[] {
  const tables = {
    view: "views",
    project: "projects",
    cycle: "cycles",
    issue: "issues",
    document: "documents",
    initiative: "initiatives",
    label: "labels",
  } as const
  const shown = ({ kind, targetId }: Favorite) => {
    const target = ws.get(tables[kind], targetId)
    if (!target || ("archivedAt" in target && target.archivedAt !== null)) return false
    return !("deletedAt" in target && target.deletedAt !== null)
  }
  return ws
    .all("favorites")
    .filter(shown)
    .toSorted((a, b) => a.position - b.position)
}

// Documents

export function createDocument(ws: Workspace, input: Pick<Document, "title"> & Partial<Document>): Document {
  const title = oneLine(input.title) || "Untitled"
  const now = ws.now()
  return ws.transact(`Created the document ${title}`, () =>
    ws.insert("documents", {
      id: newId("doc"),
      body: "",
      hue: "sky",
      projectId: null,
      initiativeId: null,
      teamId: null,
      creatorId: ws.actorId,
      updatedById: ws.actorId,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      ...input,
      title,
    }),
  )
}

export function updateDocument(
  ws: Workspace,
  id: string,
  patch: Partial<Pick<Document, "title" | "body" | "hue" | "projectId" | "initiativeId" | "teamId">>,
): void {
  const checked = patch.title === undefined ? patch : { ...patch, title: oneLine(patch.title) || "Untitled" }
  ws.transact(`Edited ${ws.get("documents", id)?.title}`, () =>
    ws.update("documents", id, { ...checked, updatedById: ws.actorId, updatedAt: ws.now() }),
  )
}

export function archiveDocument(ws: Workspace, id: string): void {
  ws.transact(`Archived ${ws.get("documents", id)?.title}`, () => ws.update("documents", id, { archivedAt: ws.now() }))
}

export function restoreDocument(ws: Workspace, id: string): void {
  ws.transact(`Restored ${ws.get("documents", id)?.title}`, () => ws.update("documents", id, { archivedAt: null }))
}

// Templates and drafts

export function saveTemplate(ws: Workspace, input: Omit<Template, "id" | "position"> & { id?: string }): Template {
  const name = cleanName(input.name, "A template needs a name")
  return ws.transact(`Saved the template ${name}`, () => {
    if (input.id) return ws.update("templates", input.id, { ...input, name, id: input.id })
    const siblings = ws.where("templates", "teamId", input.teamId)
    const position = siblings.reduce((max, template) => Math.max(max, template.position), -1) + 1
    return ws.insert("templates", { ...input, name, id: newId("tpl"), position })
  })
}

export function deleteTemplate(ws: Workspace, id: string): void {
  ws.transact(`Deleted the template ${ws.get("templates", id)?.name}`, () => ws.remove("templates", id))
}

export function saveDraft(ws: Workspace, draft: Omit<Draft, "id" | "updatedAt"> & { id?: string }): Draft {
  const row = { ...draft, id: draft.id ?? newId("drf"), updatedAt: ws.now() }
  return ws.transact(
    "Saved a draft",
    () => (ws.get("drafts", row.id) ? ws.update("drafts", row.id, row) : ws.insert("drafts", row)),
    { undoable: false },
  )
}

export function deleteDraft(ws: Workspace, id: string): void {
  ws.transact("Deleted a draft", () => ws.remove("drafts", id), { undoable: false })
}

// Links

/** Why a typed address cannot be a link, or null when it can. */
export const linkProblem = (url: string): string | null =>
  /^https?:\/\/\S+$/.test(url.trim()) ? null : "A link starts with http:// or https://"

export function addLink(ws: Workspace, issueId: string, url: string, title = ""): Link {
  const problem = linkProblem(url)
  if (problem) throw new Error(problem)
  return ws.transact(`Added a link to ${issueKey(ws, ws.get("issues", issueId)!)}`, () => {
    const link = ws.insert("links", {
      id: newId("lnk"),
      issueId,
      kind: "url",
      url: url.trim(),
      title: oneLine(title) || url.trim().replace(/^https?:\/\//, ""),
      repo: null,
      number: null,
      branch: null,
      state: null,
      checks: null,
      review: null,
      createdAt: ws.now(),
      updatedAt: ws.now(),
    })
    recordActivity(ws, "issue", issueId, "link", null, link.title)
    return link
  })
}

/** Pull requests that the user unlinked, so that the next sync does not link them again. */
const DISMISSED = "dismissedPullRequests"
const pullRequestId = (issueId: string, pr: Pick<Link, "repo" | "number">) => `${issueId} ${pr.repo}#${pr.number}`

export function removeLink(ws: Workspace, id: string): void {
  const link = ws.get("links", id)
  if (!link) return
  ws.transact("Removed a link", () => {
    ws.remove("links", id)
    if (link.kind === "pr")
      ws.setSetting(DISMISSED, [...ws.setting<string[]>(DISMISSED, []), pullRequestId(link.issueId, link)])
  })
}

export type PullRequest = Pick<Link, "url" | "title" | "repo" | "number" | "branch" | "state" | "checks" | "review">

/**
 * Links a pull request to an issue, or refreshes the link. With the team's automation on, opening a pull request
 * starts the issue and merging it completes the issue.
 */
export function linkPullRequest(ws: Workspace, issueId: string, pr: PullRequest): void {
  const issue = ws.get("issues", issueId)!
  const existing = ws
    .where("links", "issueId", issueId)
    .find((link) => link.kind === "pr" && link.repo === pr.repo && link.number === pr.number)
  if (!existing && ws.setting<string[]>(DISMISSED, []).includes(pullRequestId(issueId, pr))) return
  ws.transact(
    `Synced pull request #${pr.number}`,
    () => {
      const now = ws.now()
      if (existing) {
        if (ws.update("links", existing.id, pr) !== existing) ws.update("links", existing.id, { updatedAt: now })
      } else {
        ws.insert("links", { ...pr, id: newId("lnk"), issueId, kind: "pr", createdAt: now, updatedAt: now })
        recordActivity(ws, "issue", issueId, "link", null, `#${pr.number} ${pr.title}`)
      }
      if (existing?.state === pr.state) return
      if (existing || pr.state === "merged") notifyIssue(ws, issue, "pr", `#${pr.number} ${pr.state}`)
      if (!ws.get("teams", issue.teamId)?.repoAutomation) return
      const category = ws.get("statuses", issue.statusId)!.category
      const opened = pr.state === "open" || pr.state === "draft"
      if (pr.state === "merged" && category !== "completed" && category !== "canceled") {
        updateIssues(ws, [issueId], { statusId: firstStatus(ws, issue.teamId, "completed")!.id })
      } else if (opened && (category === "backlog" || category === "unstarted" || category === "triage")) {
        updateIssues(ws, [issueId], { statusId: firstStatus(ws, issue.teamId, "started")!.id })
      }
    },
    { undoable: false },
  )
}

// Inbox

/** Notifications to show now, newest first. Snoozed ones stay hidden until their time comes. */
export function inbox(ws: Workspace, now: number): Notification[] {
  return ws
    .all("notifications")
    .filter((item) => item.archivedAt === null && (item.snoozedUntil ?? 0) <= now)
    .toSorted((a, b) => (b.snoozedUntil ?? b.createdAt) - (a.snoozedUntil ?? a.createdAt))
}

/** Notifications that wait for their time, the next one first. */
export function snoozedNotifications(ws: Workspace, now: number): Notification[] {
  return ws
    .all("notifications")
    .filter((item) => item.archivedAt === null && (item.snoozedUntil ?? 0) > now)
    .toSorted((a, b) => a.snoozedUntil! - b.snoozedUntil!)
}

export function unreadCount(ws: Workspace, now: number): number {
  return inbox(ws, now).filter((item) => item.readAt === null).length
}

export function markRead(ws: Workspace, ids: string[], read: boolean): void {
  const stale = ids.filter((id) => (ws.get("notifications", id)?.readAt !== null) !== read)
  if (stale.length === 0) return
  ws.transact(
    read ? "Marked as read" : "Marked as unread",
    () => {
      for (const id of stale) ws.update("notifications", id, { readAt: read ? ws.now() : null })
    },
    { undoable: false },
  )
}

export function archiveNotifications(ws: Workspace, ids: string[]): void {
  ws.transact(`Cleared ${ids.length === 1 ? "a notification" : `${ids.length} notifications`}`, () => {
    for (const id of ids)
      ws.update("notifications", id, {
        archivedAt: ws.now(),
        readAt: ws.get("notifications", id)!.readAt ?? ws.now(),
      })
  })
}

/** Hides notifications until a time. Null brings them back now. */
export function snoozeNotifications(ws: Workspace, ids: string[], until: number | null): void {
  ws.transact(until ? "Snoozed a notification" : "Brought back a notification", () => {
    for (const id of ids) ws.update("notifications", id, { snoozedUntil: until, readAt: null })
  })
}

/** Puts an issue back in the inbox at a later time. */
export function remindAboutIssue(ws: Workspace, issueId: string, at: number): void {
  ws.transact("Set a reminder", () => {
    ws.insert("notifications", {
      id: newId("ntf"),
      kind: "reminder",
      actorId: ws.actorId,
      issueId,
      projectId: null,
      commentId: null,
      detail: "",
      createdAt: ws.now(),
      readAt: null,
      archivedAt: null,
      snoozedUntil: at,
    })
  })
}

// Starting a workspace

export interface WorkspaceInput {
  name: string
  userName: string
  teamName: string
  teamKey: string
}

/** Sets up a workspace with one person and one team, and nothing else. */
export function createWorkspace(ws: Workspace, input: WorkspaceInput): void {
  const name = cleanName(input.name, "A workspace needs a name")
  ws.transact(
    `Created the workspace ${name}`,
    () => {
      const user = createUser(ws, { name: input.userName, role: "admin" })
      ws.insert("settings", { id: "me", value: user.id })
      ws.insert("settings", { id: "workspaceName", value: name })
      ws.actorId = user.id
      createTeam(ws, { key: input.teamKey, name: input.teamName })
      for (const [label, hue] of [
        ["Bug", "clay"],
        ["Feature", "teal"],
        ["Improvement", "sky"],
      ] as const)
        createLabel(ws, { name: label, hue })
    },
    { undoable: false },
  )
}

/** Replaces everything with a new workspace. It is built apart, so that an error leaves the current one as it was. */
export function startEmpty(ws: Workspace, input: WorkspaceInput): void {
  const fresh = new Workspace(":memory:")
  try {
    createWorkspace(fresh, input)
    replaceWorkspace(ws, `Created the workspace ${input.name}`, everyRow(fresh))
  } finally {
    fresh.close()
  }
}

const PREFERENCES = ["theme", "motion", "sidebar"]

/** Replaces all data and keeps how the app looks. It cannot be undone. */
export function replaceWorkspace(ws: Workspace, label: string, tables: { [T in TableName]: Tables[T][] }): void {
  const kept = ws.all("settings").filter((setting) => PREFERENCES.includes(setting.id))
  ws.replaceAll(label, { ...tables, settings: [...tables.settings, ...kept] })
}

export function renameWorkspace(ws: Workspace, name: string): void {
  if (!name) throw new Error("A workspace needs a name")
  ws.transact(`Renamed the workspace to ${name}`, () => ws.setSetting("workspaceName", name))
}
