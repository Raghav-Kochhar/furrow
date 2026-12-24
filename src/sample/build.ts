// Turns the sample content into workspace rows. The same `now` always gives the same rows.

import { mentionedHandles } from "../core/actions/comments.ts"
import { DEFAULT_STATUSES } from "../core/actions/organize.ts"
import { healthName } from "../core/model.ts"
import { DEFAULT_DISPLAY } from "../core/query.ts"
import {
  TABLE_NAMES,
  type Activity,
  type Comment,
  type FilterRule,
  type Issue,
  type Link,
  type Notification,
  type NotificationKind,
  type Reactions,
  type SubjectType,
  type TableName,
  type Tables,
  type Update,
} from "../core/schema.ts"
import { DAY, HOUR, MINUTE, addDays, clamp, dateMs, slugify, toDate, weekStart } from "../core/util.ts"
import {
  DOCUMENTS,
  DRAFT,
  FAVORITES,
  INITIATIVE_NOTES,
  MILESTONE_NOTES,
  PROJECT_NOTES,
  TEMPLATES,
  UPDATES,
  VIEWS,
} from "./extras.ts"
import { HISTORY, PACE } from "./history.ts"
import { APP_ISSUES } from "./issues-app.ts"
import { HUB_ISSUES } from "./issues-hub.ts"
import { NAV_ISSUES } from "./issues-nav.ts"
import { OPS_ISSUES } from "./issues-ops.ts"
import type { CommentSeed, IssueSeed, SampleStatus } from "./types.ts"
import {
  AGENTS,
  INITIATIVES,
  LABELS,
  PEOPLE,
  PROJECTS,
  TEAMS,
  WORKSPACE_NAME,
  type PersonHandle,
  type TeamKey,
} from "./world.ts"

type SampleTables = { [T in TableName]: Tables[T][] }

/** The highest issue number of each team. The gaps in between are issues that no longer exist. */
const LAST_NUMBER: Record<TeamKey, number> = { NAV: 412, APP: 358, HUB: 236, OPS: 297 }

const TEAM_LEADS: Record<TeamKey, PersonHandle> = { NAV: "robin", APP: "robin", HUB: "freya", OPS: "lucia" }

const STATUS_NAMES: Record<SampleStatus, string> = {
  triage: "Triage",
  backlog: "Backlog",
  ready: "Ready",
  progress: "In progress",
  review: "In review",
  done: "Done",
  canceled: "Canceled",
  duplicate: "Duplicate",
}

const FIRST_CYCLE = -8
const LAST_CYCLE = 3
const CURRENT_CYCLE_NUMBER = 19

/** The written issues of a team, and its history as finished issues that bring every past cycle up to its pace. */
function withHistory(team: TeamKey, written: IssueSeed[]): IssueSeed[] {
  const all = written.flatMap((seed) => [seed, ...(seed.subs ?? [])])
  const doneIn = (cycle: number) =>
    all.reduce((sum, seed) => sum + (seed.status === "done" && seed.cycle === cycle ? (seed.size ?? 1) : 0), 0)
  let cycle = FIRST_CYCLE
  let points = doneIn(cycle)
  const history = HISTORY[team].map(([title, size, who, label, project]): IssueSeed => {
    if (cycle < 0 && points + size / 2 > PACE[team][cycle - FIRST_CYCLE]!) points = doneIn(++cycle)
    points += size
    const priority = label === "Bug" ? 2 : label === "Chore" ? 4 : 3
    return { title, status: "done", priority, who, size, labels: [label], project, cycle }
  })

  // Pull request numbers count back from the newest merged one. The gaps are work without an issue.
  const pulls = all.flatMap((seed) => seed.pr ?? [])
  const taken = new Set(pulls.map((pull) => pull.number))
  let number = Math.max(...pulls.filter((pull) => pull.state === "merged").map((pull) => pull.number))
  for (const seed of history.toReversed()) {
    if (seed.cycle! < -4 || seed.labels!.includes("Chore")) continue
    number -= 3
    while (taken.has(number)) number--
    seed.pr = { number, state: "merged", checks: "passing", review: "approved" }
  }
  return [...written, ...history]
}

const ISSUES: Record<TeamKey, IssueSeed[]> = {
  NAV: withHistory("NAV", NAV_ISSUES),
  APP: withHistory("APP", APP_ISSUES),
  HUB: withHistory("HUB", HUB_ISSUES),
  OPS: withHistory("OPS", OPS_ISSUES),
}

/** An issue on its way to becoming a row: its content, its place in time, and the row itself. */
interface Plan {
  seed: IssueSeed
  team: TeamKey
  parent: Plan | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  row: Issue
}

/** A small seeded generator (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function lookup<V>(map: Map<string, V>, key: string, kind: string, where: string): V {
  const value = map.get(key)
  if (value === undefined) throw new Error(`${where} refers to the ${kind} "${key}", which does not exist`)
  return value
}

const isWeekend = (ms: number) => [0, 6].includes(new Date(ms).getDay())

/** `issues` is only passed by tests, which check how broken content is reported. */
export function buildSample(now: number, issues: Record<TeamKey, IssueSeed[]> = ISSUES): SampleTables {
  const random = seededRandom(20_260)
  const idRandom = seededRandom(77)
  const today = toDate(now)
  const tables = Object.fromEntries(TABLE_NAMES.map((name) => [name, []])) as unknown as SampleTables

  const newId = (prefix: string) => {
    let id = `${prefix}_`
    for (let i = 0; i < 12; i++) id += "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(idRandom() * 32)]
    return id
  }
  const chance = (share: number) => random() < share
  const between = (low: number, high: number) => low + random() * (high - low)
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!

  /** A moment between two times, on a weekday between 9:00 and 18:00 when the span has one. */
  const workTime = (low: number, high: number): number => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const time = Math.floor(between(low, high))
      const hour = new Date(time).getHours()
      if (hour >= 9 && hour < 18 && !isWeekend(time)) return time
    }
    return Math.floor(between(low, high))
  }
  /** A working moment on the day that lies this many days back, or on the Friday before a weekend. */
  const daysAgo = (days: number): number => {
    let date = addDays(today, -days)
    while (isWeekend(dateMs(date))) date = addDays(date, -1)
    const start = dateMs(date) + 9 * HOUR
    return start < now - HOUR
      ? workTime(start, Math.min(start + 8 * HOUR, now))
      : now - Math.floor(between(5, 50)) * MINUTE
  }
  const inDays = (days: number | null | undefined) =>
    days === null || days === undefined ? null : addDays(today, days)

  // People, teams, labels

  const userIds = new Map<string, string>()
  const addUser = (person: (typeof PEOPLE)[number] | (typeof AGENTS)[number], kind: "human" | "agent", age: number) => {
    const { handle, name, title, hue } = person
    const id = newId("usr")
    userIds.set(handle, id)
    tables.users.push({
      id,
      name,
      handle,
      email: `${handle}@driftline.example`,
      title,
      hue,
      kind,
      role: handle === "robin" ? "admin" : handle === "dev" ? "guest" : "member",
      active: true,
      createdAt: daysAgo(age),
    })
  }
  PEOPLE.forEach((person, i) => addUser(person, "human", 620 - i * 31))
  AGENTS.forEach((agent) => addUser(agent, "agent", 210))
  const user = (handle: string, where: string) => lookup(userIds, handle, "person", where)
  const me = user("robin", "The sample")
  const bosun = user("bosun", "The sample")
  const dev = user("dev", "The sample")

  const teamIds = new Map<string, string>()
  const statusIds = new Map<string, string>()
  const cycleIds = new Map<string, string>()
  const thisWeek = weekStart(today)
  const currentStart = today >= addDays(thisWeek, 5) ? thisWeek : addDays(thisWeek, -7)
  const cycleStart = (offset: number) => addDays(currentStart, offset * 14)
  TEAMS.forEach(({ key, name, description, hue, repo }, position) => {
    const teamId = newId("tem")
    teamIds.set(key, teamId)
    tables.teams.push({
      id: teamId,
      key,
      name,
      description,
      hue,
      position,
      cycles: true,
      cycleWeeks: 2,
      triage: true,
      estimates: "fibonacci",
      repo,
      repoAutomation: true,
      nextNumber: 1,
      createdAt: daysAgo(610 - position * 40),
    })
    DEFAULT_STATUSES.forEach(([statusName, category, statusHue], index) => {
      const id = newId("sts")
      statusIds.set(`${key} ${statusName}`, id)
      tables.statuses.push({
        id,
        teamId,
        name: statusName,
        description: "",
        category,
        hue: statusHue,
        position: index,
      })
    })
    for (let offset = FIRST_CYCLE; offset <= LAST_CYCLE; offset++) {
      const id = newId("cyc")
      cycleIds.set(`${key} ${offset}`, id)
      tables.cycles.push({
        id,
        teamId,
        number: CURRENT_CYCLE_NUMBER + offset,
        name: null,
        startDate: cycleStart(offset),
        endDate: addDays(cycleStart(offset), 13),
        completedAt: offset < 0 ? dateMs(cycleStart(offset + 1)) + 5 * MINUTE : null,
      })
    }
  })

  const labels = new Map<string, Tables["labels"]>()
  for (const { name, hue, group, team } of LABELS) {
    const label = { id: newId("lbl"), teamId: team && teamIds.get(team)!, name, description: "", hue, group }
    labels.set(name, label)
    tables.labels.push(label)
  }

  // Projects, milestones, initiatives

  const projectIds = new Map<string, string>()
  const milestones = new Map<string, Tables["milestones"]>()

  const record = (
    subject: SubjectType,
    subjectId: string,
    actorId: string,
    field: string,
    from: string | null,
    to: string | null,
    createdAt: number,
  ): Activity => {
    const activity = { id: newId("act"), subject, subjectId, actorId, field, from, to, createdAt }
    tables.activities.push(activity)
    return activity
  }
  const toReactions = (seed: Record<string, PersonHandle[]> | undefined, where: string): Reactions =>
    Object.fromEntries(
      Object.entries(seed ?? {}).map(([emoji, handles]) => [emoji, handles.map((handle) => user(handle, where))]),
    )

  PROJECTS.forEach((seed, index) => {
    const where = `The project ${seed.name}`
    const id = newId("prj")
    projectIds.set(seed.slug, id)
    const leadId = user(seed.lead, where)
    const createdAgo = seed.start === null ? 41 : Math.max(9, 12 - seed.start)
    const createdAt = daysAgo(createdAgo)
    const events = [record("project", id, leadId, "created", null, null, createdAt)]
    const change = (field: string, from: string | null, to: string | null, at: number) =>
      events.push(record("project", id, leadId, field, from, to, at))
    if (seed.priority > 1) change("priority", "0", String(seed.priority), createdAt + 20 * MINUTE)
    if (seed.start !== null && seed.start < 0) change("status", "planned", "active", daysAgo(-seed.start))
    if (seed.status === "paused") change("status", "active", "paused", daysAgo(26))
    // A project in trouble has moved its target before.
    if (seed.health !== null && seed.health !== "on_track")
      change("targetDate", inDays(seed.target - 21), inDays(seed.target), daysAgo(17))
    const completedAt = seed.status === "completed" ? daysAgo(-seed.target) : null
    if (completedAt) change("status", "active", "completed", completedAt)
    tables.projects.push({
      id,
      name: seed.name,
      summary: seed.summary,
      description: PROJECT_NOTES[seed.slug],
      hue: seed.hue,
      status: seed.status,
      priority: seed.priority,
      leadId,
      memberIds: seed.members.map((handle) => user(handle, where)),
      teamIds: seed.teams.map((key) => teamIds.get(key)!),
      startDate: inDays(seed.start),
      targetDate: inDays(seed.target),
      sortOrder: (index + 1) * 1024,
      createdAt,
      updatedAt: Math.max(...events.map((event) => event.createdAt)),
      completedAt,
      archivedAt: null,
    })
    seed.milestones.forEach(({ name, target }, position) => {
      const milestone = {
        id: newId("mls"),
        projectId: id,
        name,
        description: MILESTONE_NOTES[name],
        targetDate: inDays(target),
        position: position + 1,
      }
      milestones.set(name, milestone)
      tables.milestones.push(milestone)
    })
  })
  const project = (slug: string, where: string) => lookup(projectIds, slug, "project", where)

  const initiativeIds = new Map<string, string>()
  INITIATIVES.forEach((seed, index) => {
    const where = `The initiative ${seed.name}`
    const id = newId("ini")
    initiativeIds.set(seed.name, id)
    const createdAt = daysAgo(130 - index * 20)
    tables.initiatives.push({
      id,
      name: seed.name,
      summary: seed.summary,
      description: lookup(new Map(Object.entries(INITIATIVE_NOTES)), seed.name, "description", where),
      hue: seed.hue,
      status: seed.status,
      ownerId: user(seed.owner, where),
      targetDate: inDays(seed.target),
      projectIds: seed.projects.map((slug) => project(slug, where)),
      position: index + 1,
      createdAt,
      updatedAt: createdAt,
    })
  })
  const initiative = (name: string, where: string) => lookup(initiativeIds, name, "initiative", where)

  for (const seed of UPDATES) {
    const where = `A status update from ${seed.ago} days ago`
    const isProject = seed.project !== undefined
    const subjectId = isProject ? project(seed.project!, where) : initiative(seed.initiative!, where)
    const owner = isProject
      ? tables.projects.find((row) => row.id === subjectId)!.leadId
      : tables.initiatives.find((row) => row.id === subjectId)!.ownerId
    const update: Update = {
      id: newId("upd"),
      subject: isProject ? "project" : "initiative",
      subjectId,
      authorId: owner!,
      health: seed.health,
      body: seed.body,
      reactions: toReactions(seed.reactions, where),
      createdAt: daysAgo(seed.ago),
      editedAt: null,
    }
    tables.updates.push(update)
  }

  // Issues: first decide when everything happened, then number them, then write their history.

  const plans: Plan[] = []
  const refs = new Map<string, Plan>()

  /** Roughly how long the discussion of an issue takes, with nights in between. */
  const discussionTime = (seed: IssueSeed) => {
    const comments = (seed.comments ?? []).flatMap((comment) => [comment, ...(comment.replies ?? [])])
    return comments.reduce((sum, comment) => sum + (comment.after ?? 10), 0) * 1.5 * HOUR
  }

  const scheduleIssue = (seed: IssueSeed, team: TeamKey, parent: Plan | null) => {
    const where = `The issue "${seed.title}"`
    const { status, cycle } = seed
    const finished = status === "done" || status === "canceled" || status === "duplicate"
    if (cycle !== undefined && !cycleIds.has(`${team} ${cycle}`))
      throw new Error(`${where} is in cycle ${cycle}, but cycles run from ${FIRST_CYCLE} to ${LAST_CYCLE}`)
    if (cycle !== undefined && (finished ? cycle > 0 : cycle < 0))
      throw new Error(`${where} is ${status}, so it cannot be in ${finished ? "an upcoming" : "a finished"} cycle`)

    const latest = now - 10 * MINUTE
    const size = seed.size ?? 2
    let createdAt: number | null = null
    if (seed.age !== undefined) {
      const time = now - seed.age * DAY
      const day = dateMs(toDate(time))
      createdAt = seed.age < 1 ? Math.min(time, latest) : workTime(day, Math.min(day + DAY, now - HOUR))
    }
    const agedAt = createdAt
    if (finished) {
      const took = seed.took ?? Math.max(0.3, size * between(0.4, 1.3))
      let low = cycle === undefined ? now - 100 * DAY : dateMs(cycleStart(cycle)) + 10 * HOUR
      let high = cycle === undefined || cycle === 0 ? latest : dateMs(cycleStart(cycle + 1)) - 6 * HOUR
      // A finished parent leaves its sub-issues time to finish first.
      if (seed.subs?.some((sub) => sub.cycle === cycle)) low += 3 * DAY
      if (parent?.finishedAt && parent.finishedAt > low + HOUR) high = Math.min(high, parent.finishedAt)
      if (agedAt !== null) low = clamp(agedAt + took * DAY, low, Math.max(low, high - 2 * DAY))
      const finishedAt = workTime(low, high)
      const wasStarted = status === "done" || seed.took !== undefined || seed.pr !== undefined
      let startedAt: number | null = null
      if (wasStarted) {
        let day = toDate(finishedAt - took * DAY)
        while (isWeekend(dateMs(day))) day = addDays(day, -1)
        startedAt = workTime(dateMs(day) + 9 * HOUR, dateMs(day) + 18 * HOUR)
        if (startedAt > finishedAt - 30 * MINUTE) startedAt = finishedAt - Math.floor(between(40, 170)) * MINUTE
      }
      const first = startedAt ?? finishedAt
      if (createdAt === null || createdAt > first - HOUR) {
        const days = status === "duplicate" ? between(0.2, 3) : 2 + 37 * random() ** 1.7
        createdAt = workTime(first - (days + 3) * DAY, first - days * DAY)
      }
      return { createdAt, startedAt, finishedAt }
    }
    if (status === "progress" || status === "review") {
      const high = latest - discussionTime(seed) - (status === "review" ? 18 : 2) * HOUR
      const startedAt = workTime(Math.min(Math.max(now - (size + 3) * DAY, agedAt ?? 0), high - 2 * DAY), high)
      if (createdAt === null || createdAt >= startedAt) {
        // Urgent work does not wait for weeks.
        const days = seed.priority === 1 ? between(0.2, 2) : 2 + 30 * random() ** 1.5
        createdAt = workTime(startedAt - (days + 3) * DAY, startedAt - days * DAY)
      }
      return { createdAt, startedAt, finishedAt: null }
    }
    const [youngest, oldest] = status === "triage" ? [0.1, 5] : status === "ready" ? [2, 40] : [4, 110]
    createdAt ??= workTime(now - oldest * DAY, now - youngest * DAY)
    return { createdAt, startedAt: null, finishedAt: null }
  }

  const planIssue = (seed: IssueSeed, team: TeamKey, parent: Plan | null) => {
    const where = `The issue "${seed.title}"`
    const teamId = teamIds.get(team)!
    const times = scheduleIssue(seed, team, parent)
    const milestone = seed.milestone && lookup(milestones, seed.milestone, "milestone", where)
    const projectId = seed.project ? project(seed.project, where) : (milestone?.projectId ?? null)
    if (milestone && milestone.projectId !== projectId)
      throw new Error(`${where} has the milestone "${milestone.name}", which belongs to another project`)
    const issueLabels = (seed.labels ?? []).map((name) => lookup(labels, name, "label", where))
    const foreign = issueLabels.find((label) => label.teamId !== null && label.teamId !== teamId)
    if (foreign) throw new Error(`${where} has the label "${foreign.name}", which belongs to another team`)
    const groups = issueLabels.flatMap((label) => label.group ?? [])
    if (new Set(groups).size < groups.length) throw new Error(`${where} has two labels of the same group`)
    const teammates = PEOPLE.filter((person) => (person.teams as readonly TeamKey[]).includes(team))
    const creator = seed.by ?? (seed.labels?.includes("Customer") ? "dev" : pick(teammates).handle)
    const canceled = seed.status === "canceled" || seed.status === "duplicate"
    const row: Issue = {
      id: newId("iss"),
      teamId,
      number: 0,
      title: seed.title,
      description: seed.body ?? "",
      statusId: statusIds.get(`${team} ${STATUS_NAMES[seed.status]}`)!,
      priority: seed.priority,
      assigneeId: seed.who ? user(seed.who, where) : null,
      creatorId: user(creator, where),
      estimate: seed.size ?? null,
      dueDate: inDays(seed.due),
      repeat: seed.repeat ?? null,
      cycleId: seed.cycle === undefined ? null : cycleIds.get(`${team} ${seed.cycle}`)!,
      projectId,
      milestoneId: milestone?.id ?? null,
      parentId: parent?.row.id ?? null,
      labelIds: issueLabels.map((label) => label.id),
      subscriberIds: [],
      sortOrder: plans.length * 1024,
      createdAt: 0,
      updatedAt: 0,
      startedAt: times.startedAt,
      completedAt: canceled ? null : times.finishedAt,
      canceledAt: canceled ? times.finishedAt : null,
      archivedAt: null,
      deletedAt: null,
      snoozedUntil: null,
    }
    const plan: Plan = { seed, team, parent, ...times, row }
    plans.push(plan)
    if (seed.ref) {
      if (refs.has(seed.ref))
        throw new Error(`${where} defines the ref "${seed.ref}", which another issue already uses`)
      refs.set(seed.ref, plan)
    }
    if ("subs" in seed) for (const sub of seed.subs ?? []) planIssue(sub, team, plan)
  }
  for (const { key } of TEAMS) for (const seed of issues[key]) planIssue(seed, key, null)

  const relations = plans.flatMap((plan) => {
    const target = (ref: string) => lookup(refs, ref, "ref", `The issue "${plan.seed.title}"`)
    return [
      ...(plan.seed.blocks ?? []).map((ref) => ({ type: "blocks" as const, from: plan, to: target(ref) })),
      ...(plan.seed.relates ?? []).map((ref) => ({ type: "relates" as const, from: plan, to: target(ref) })),
      ...(plan.seed.duplicateOf
        ? [{ type: "duplicates" as const, from: plan, to: target(plan.seed.duplicateOf) }]
        : []),
    ]
  })
  for (const { type, from, to } of relations) {
    if (type === "relates" || from.finishedAt === null) continue
    // Somebody reports a duplicate after the original, unless there is no time left for that.
    const shift = Math.ceil((to.createdAt - from.createdAt) / DAY + 1) * DAY
    if (type === "duplicates" && from.seed.cycle === undefined && shift > 0 && from.finishedAt + shift < now - HOUR) {
      from.createdAt += shift
      from.row.canceledAt = from.finishedAt += shift
    }
    to.createdAt = Math.min(to.createdAt, from.finishedAt - Math.floor(between(3, 30)) * HOUR)
  }
  for (const { seed, row, finishedAt } of plans) {
    if (!seed.gone) continue
    if (finishedAt === null) throw new Error(`The issue "${seed.title}" has to be finished before it can be put away`)
    row[seed.gone === "archived" ? "archivedAt" : "deletedAt"] = Math.min(now - HOUR, finishedAt + 2 * DAY)
  }
  // Work on a parent starts with its first sub-issue.
  for (const { parent, createdAt, startedAt } of plans) {
    if (!parent) continue
    parent.createdAt = Math.min(parent.createdAt, createdAt - Math.floor(between(4, 50)) * MINUTE)
    if (parent.startedAt !== null && startedAt !== null)
      parent.row.startedAt = parent.startedAt = Math.min(parent.startedAt, startedAt)
  }

  for (const team of tables.teams) {
    const key = team.key as TeamKey
    const ordered = plans.filter((plan) => plan.team === key).toSorted((a, b) => a.createdAt - b.createdAt)
    const steps = ordered.map((_, i) => (i === 0 ? 0 : random()))
    const total = steps.reduce((sum, step) => sum + step, 0) || 1
    const gaps = Math.max(0, LAST_NUMBER[key] - ordered.length)
    let sum = 0
    ordered.forEach((plan, i) => {
      sum += steps[i]!
      plan.row.number = i + 1 + Math.floor((gaps * sum) / total)
    })
    team.nextNumber = (ordered.at(-1)?.row.number ?? 0) + 1
  }

  const keyOf = (plan: Plan) => `${plan.team}-${plan.row.number}`
  const addSubscriber = (row: Issue, id: string) => {
    if (!row.subscriberIds.includes(id)) row.subscriberIds.push(id)
  }

  const writeComments = (plan: Plan) => {
    const { seed, row } = plan
    const where = `A comment on "${seed.title}"`
    // Most of the talking happens near the end of the work, or lately when the work goes on.
    const end = plan.finishedAt ?? now - (1 + 130 * random() ** 2) * HOUR
    const start = Math.max(plan.startedAt ?? plan.createdAt, end - discussionTime(seed))
    const limit = Math.min(now - 3 * MINUTE, (plan.finishedAt ?? now) + 2 * DAY)
    const flat: { seed: Omit<CommentSeed, "replies">; reply: boolean; at: number }[] = []
    let at = start
    const add = (comment: Omit<CommentSeed, "replies">, reply: boolean) => {
      at += Math.max(0.05, comment.after ?? between(0.5, reply ? 5 : 26)) * HOUR
      // Nobody writes in the middle of the night.
      const hour = new Date(at).getHours()
      if (hour >= 23 || hour < 7) at += (((31 - hour) % 24) + random()) * HOUR
      flat.push({ seed: comment, reply, at })
    }
    for (const comment of seed.comments ?? []) {
      add(comment, false)
      for (const reply of comment.replies ?? []) add(reply, true)
    }
    const squeeze = at > limit ? ((limit - start) / (at - start)) * between(0.75, 0.98) : 1
    let threadId: string | null = null
    for (const entry of flat) {
      const comment: Comment = {
        id: newId("cmt"),
        subject: "issue",
        subjectId: row.id,
        parentId: entry.reply ? threadId : null,
        authorId: user(entry.seed.by, where),
        body: entry.seed.text,
        reactions: toReactions(entry.seed.reactions, where),
        createdAt: Math.floor(start + (entry.at - start) * squeeze),
        editedAt: null,
        resolvedAt: null,
      }
      if (!entry.reply) threadId = comment.id
      tables.comments.push(comment)
      addSubscriber(row, comment.authorId)
      for (const handle of mentionedHandles(comment.body)) addSubscriber(row, user(handle, where))
      row.updatedAt = Math.max(row.updatedAt, comment.createdAt)
    }
  }

  const writeLinks = (
    plan: Plan,
    reviewAt: number | null,
    log: (field: string, from: string | null, to: string | null, at: number) => void,
  ) => {
    const { seed, row } = plan
    const low = plan.startedAt ?? plan.createdAt
    const high = plan.finishedAt ?? now - 5 * MINUTE
    const add = (link: Omit<Link, "id" | "issueId">) => {
      tables.links.push({ id: newId("lnk"), issueId: row.id, ...link })
      log("link", null, link.kind === "pr" ? `#${link.number} ${link.title}` : link.title, link.createdAt)
      row.updatedAt = Math.max(row.updatedAt, link.updatedAt)
    }
    if (seed.link) {
      const at = workTime(plan.createdAt, Math.min(plan.createdAt + 2 * DAY, high))
      const plain = { repo: null, number: null, branch: null, state: null, checks: null, review: null }
      add({ ...plain, kind: "url", ...seed.link, createdAt: at, updatedAt: at })
    }
    if (seed.pr) {
      const { repo } = TEAMS.find((team) => team.key === plan.team)!
      const { number, state, checks, review } = seed.pr
      const createdAt = reviewAt
        ? Math.max(low, reviewAt - 4 * MINUTE)
        : workTime(low + (high - low) * 0.3, low + (high - low) * 0.7)
      const closed = state === "merged" || state === "closed"
      add({
        kind: "pr",
        url: `https://example.com/${repo}/pull/${number}`,
        title: seed.title,
        repo,
        number,
        branch: `${seed.who ?? "robin"}/${keyOf(plan).toLowerCase()}-${slugify(seed.title, 32)}`,
        state,
        checks: checks ?? null,
        review: review ?? null,
        createdAt,
        updatedAt: closed && plan.finishedAt ? plan.finishedAt : workTime(createdAt, high),
      })
    }
  }

  const writeHistory = (plan: Plan) => {
    const { seed, team, row } = plan
    const { createdAt, startedAt, finishedAt } = plan
    const first = startedAt ?? finishedAt ?? now - 5 * MINUTE
    const last = finishedAt ?? now - 5 * MINUTE
    const worker = row.assigneeId ?? row.creatorId
    const lead = user(TEAM_LEADS[team], "The sample")
    // Dev and Bosun report issues, but the lead of the team plans them.
    const human = row.creatorId === bosun || row.creatorId === dev ? lead : row.creatorId
    const log = (field: string, from: string | null, to: string | null, at: number, actorId = worker) => {
      const activity = record("issue", row.id, actorId, field, from, to, Math.floor(at))
      row.updatedAt = Math.max(row.updatedAt, activity.createdAt)
    }
    row.createdAt = createdAt
    row.updatedAt = createdAt
    log("created", null, null, createdAt, row.creatorId)

    // The way through the workflow. Reports from outside the team start in triage.
    const status = (name: SampleStatus) => statusIds.get(`${team} ${STATUS_NAMES[name]}`)!
    const outside = seed.labels?.includes("Customer") || seed.by === "dev" || seed.by === "bosun"
    const triaged = seed.status !== "triage" && outside
    const waits = seed.status === "backlog" || (seed.status !== "ready" && chance(0.4))
    const path: SampleStatus[] = []
    if (triaged) path.push("triage")
    if (seed.status === "triage" || seed.status === "backlog") path.push(seed.status)
    else if (finishedAt === null || startedAt !== null) {
      if (waits || (seed.status === "ready" && chance(0.5))) path.push("backlog")
      if (seed.status === "ready" || !waits || chance(0.6)) path.push("ready")
    } else if (!triaged) path.push(chance(0.5) ? "backlog" : "ready")
    const early = path
      .slice(1)
      .map((_, i) => workTime(createdAt, i === 0 && triaged ? Math.min(createdAt + 2 * DAY, first) : first))
      .toSorted((a, b) => a - b)
    early.forEach((at, i) =>
      log("statusId", status(path[i]!), status(path[i + 1]!), at, triaged && i === 0 ? bosun : human),
    )
    let current = path.at(-1)!
    const moveTo = (next: SampleStatus, at: number, actorId?: string) => {
      log("statusId", status(current), status(next), at, actorId)
      current = next
    }
    let reviewAt: number | null = null
    if (startedAt !== null) {
      moveTo("progress", startedAt)
      const span = last - startedAt
      if (seed.status === "review") reviewAt = workTime(startedAt + span * 0.05, startedAt + span * 0.3)
      if (seed.status === "done" && (seed.pr || chance(0.8)))
        reviewAt = workTime(startedAt + span * 0.4, startedAt + span * 0.95)
      if (reviewAt !== null) moveTo("review", reviewAt)
    }
    if (finishedAt !== null) moveTo(seed.status, finishedAt, seed.status === "done" ? worker : human)

    // Work is handed out shortly before it starts.
    if (row.assigneeId !== null && row.assigneeId !== row.creatorId) {
      const low = Math.max(createdAt, first - 8 * DAY, triaged ? (early[0] ?? 0) : 0)
      const byCreator = row.assigneeId === me || chance(0.5)
      const actorId = triaged && chance(0.4) ? bosun : byCreator ? row.creatorId : worker
      log("assigneeId", null, row.assigneeId, workTime(low, first), actorId)
    }
    if (seed.priority !== 0 && chance(0.22)) {
      const before = pick([0, 2, 3, 4].filter((priority) => priority !== seed.priority))
      log("priority", String(before), String(seed.priority), workTime(createdAt, first), human)
    }
    if (seed.size && chance(0.25)) log("estimate", null, String(seed.size), workTime(createdAt, first))
    for (const id of row.labelIds) {
      if (chance(0.2)) log("label", null, id, workTime(createdAt, Math.min(createdAt + 3 * DAY, first)), human)
    }
    if (seed.due !== undefined && chance(0.5)) log("dueDate", null, row.dueDate, workTime(createdAt, first), human)

    if (seed.cycle !== undefined) {
      const start = dateMs(cycleStart(seed.cycle))
      if (startedAt !== null && startedAt < start && seed.cycle > FIRST_CYCLE) {
        // The work began in the cycle before and rolled over.
        const previous = cycleIds.get(`${team} ${seed.cycle - 1}`)!
        const planned = Math.max(createdAt, start - 14 * DAY)
        log("cycleId", null, previous, workTime(planned, planned < startedAt ? startedAt : start), human)
        log("cycleId", previous, row.cycleId, start + Math.floor(between(1, 9)) * MINUTE, human)
      } else {
        const joinsLate = chance(0.25)
        const low = Math.max(createdAt, joinsLate ? start + DAY : start - 4 * DAY)
        const high = Math.min(first, joinsLate ? now : start + 10 * HOUR)
        log("cycleId", null, row.cycleId, low < high ? workTime(low, high) : between(createdAt, first), human)
      }
    }
    writeLinks(plan, reviewAt, log)

    // Robin follows the project Robin leads, work that waits for other work, and some of the rest.
    addSubscriber(row, row.creatorId)
    if (row.assigneeId) addSubscriber(row, row.assigneeId)
    writeComments(plan)
    if (seed.project === "offline-routing" || waiting.has(plan) || chance(0.1)) addSubscriber(row, me)
  }
  const waiting = new Set(relations.filter(({ type }) => type === "blocks").map(({ to }) => to))
  for (const plan of plans) {
    writeHistory(plan)
    tables.issues.push(plan.row)
  }

  for (const { type, from, to } of relations) {
    const low = Math.max(from.createdAt, to.createdAt)
    const high = Math.min(from.finishedAt ?? now, to.finishedAt ?? now, now)
    const createdAt =
      type === "duplicates" ? from.finishedAt! : low < high ? workTime(low, Math.min(high, low + 9 * DAY)) : low
    tables.relations.push({ id: newId("rel"), issueId: from.row.id, otherId: to.row.id, type, createdAt })
    const actorId = from.row.assigneeId ?? from.row.creatorId
    const reverse = { blocks: "blocked_by", relates: "relates", duplicates: "duplicated_by" }[type]
    record("issue", from.row.id, actorId, "relation", type, to.row.id, createdAt)
    record("issue", to.row.id, actorId, "relation", reverse, from.row.id, createdAt)
    for (const { row } of [from, to]) row.updatedAt = Math.max(row.updatedAt, createdAt)
  }

  // Views, documents, templates and the rest of the written content

  const documentIds = new Map<string, string>()
  for (const seed of DOCUMENTS) {
    const where = `The document "${seed.title}"`
    const id = newId("doc")
    documentIds.set(seed.title, id)
    tables.documents.push({
      id,
      title: seed.title,
      body: seed.body,
      hue: seed.hue,
      projectId: seed.project ? project(seed.project, where) : null,
      initiativeId: seed.initiative ? initiative(seed.initiative, where) : null,
      teamId: seed.team ? teamIds.get(seed.team)! : null,
      creatorId: user(seed.by, where),
      updatedById: user(seed.editedBy ?? seed.by, where),
      createdAt: daysAgo(seed.created),
      updatedAt: daysAgo(seed.updated),
      archivedAt: null,
    })
  }

  const viewIds = new Map<string, string>()
  VIEWS.forEach((seed, index) => {
    const where = `The view "${seed.name}"`
    const id = newId("viw")
    viewIds.set(seed.name, id)
    const toRule = (rule: FilterRule): FilterRule =>
      rule.field === "label"
        ? { ...rule, values: rule.values.map((name) => lookup(labels, name, "label", where).id) }
        : rule.field === "project"
          ? { ...rule, values: rule.values.map((slug) => project(slug, where)) }
          : rule
    tables.views.push({
      id,
      name: seed.name,
      description: seed.description,
      hue: seed.hue,
      teamId: seed.team ? teamIds.get(seed.team)! : null,
      filter: { match: "all", rules: seed.rules.map(toRule) },
      display: { ...DEFAULT_DISPLAY, ...seed.display },
      ownerId: user(seed.by, where),
      shared: true,
      createdAt: daysAgo(90 - index * 9),
      updatedAt: daysAgo(40 - index * 4),
    })
  })

  const templateFields = (seed: (typeof TEMPLATES)[number]["fields"], where: string) => ({
    title: seed.title,
    description: seed.body,
    priority: seed.priority,
    labelIds: seed.labels.map((name) => lookup(labels, name, "label", where).id),
    assigneeId: null,
    projectId: seed.project ? project(seed.project, where) : null,
    estimate: seed.size ?? null,
  })
  for (const { team, name, description, fields } of TEMPLATES) {
    tables.templates.push({
      id: newId("tpl"),
      teamId: teamIds.get(team)!,
      name,
      description,
      fields: templateFields(fields, `The template "${name}"`),
      position: 0,
    })
  }
  tables.drafts.push({
    id: newId("drf"),
    teamId: teamIds.get(DRAFT.team)!,
    fields: {
      ...templateFields(DRAFT.fields, "The draft"),
      statusId: statusIds.get(`${DRAFT.team} Ready`)!,
      cycleId: null,
      milestoneId: null,
      dueDate: null,
      repeat: null,
      parentId: null,
    },
    updatedAt: now - 3 * HOUR,
  })

  FAVORITES.forEach((favorite, index) => {
    const targetId =
      favorite.kind === "cycle"
        ? cycleIds.get(`${favorite.name} 0`)!
        : lookup(
            { project: projectIds, view: viewIds, document: documentIds }[favorite.kind],
            favorite.name,
            favorite.kind,
            "A favorite",
          )
    tables.favorites.push({ id: newId("fav"), kind: favorite.kind, targetId, position: index + 1 })
  })

  tables.notifications = buildInbox(tables, plans, relations, me, now, newId)
  tables.settings = [
    { id: "me", value: me },
    { id: "workspaceName", value: WORKSPACE_NAME },
    { id: "sample", value: true },
  ]
  return tables
}

/** How many notifications of each kind the inbox shows. */
const INBOX: [NotificationKind, number][] = [
  ["assigned", 3],
  ["mentioned", 3],
  ["pr", 2],
  ["unblocked", 1],
  ["blocked", 1],
  ["project_update", 1],
  ["reaction", 1],
  ["commented", 2],
  ["status", 2],
]
const INBOX_DAYS = 9
/** Places in the inbox, newest first, that Robin has not read yet. */
const UNREAD = [0, 1, 2, 3, 5, 6, 9]

/** Robin's inbox, taken from things that really happened in the last days. */
function buildInbox(
  tables: SampleTables,
  plans: Plan[],
  relations: { type: string; from: Plan; to: Plan }[],
  me: string,
  now: number,
  newId: (prefix: string) => string,
): Notification[] {
  type Event = Pick<Notification, "kind" | "actorId" | "createdAt" | "detail"> &
    Partial<Pick<Notification, "issueId" | "projectId" | "commentId">>
  const events: Event[] = []
  const byId = new Map(plans.map((plan) => [plan.row.id, plan]))
  const names = new Map(tables.statuses.map((status) => [status.id, status.name]))
  const key = (plan: Plan) => `${plan.team}-${plan.row.number}`
  const follows = (plan: Plan) => plan.row.subscriberIds.includes(me)

  for (const { subjectId, field, to, actorId, createdAt } of tables.activities) {
    const plan = byId.get(subjectId)
    if (!plan || !follows(plan)) continue
    const event = { actorId, createdAt, issueId: subjectId }
    if (field === "assigneeId" && to === me) events.push({ ...event, kind: "assigned", detail: "" })
    if (field === "statusId") events.push({ ...event, kind: "status", detail: names.get(to!)! })
  }
  for (const comment of tables.comments) {
    const { id, body, authorId, createdAt } = comment
    const event = { createdAt, issueId: comment.subjectId, commentId: id }
    const preview = body.split("\n")[0]!.slice(0, 120)
    if (authorId === me) {
      const [emoji, people] = Object.entries(comment.reactions)[0] ?? []
      if (emoji && people)
        events.push({ ...event, kind: "reaction", actorId: people[0]!, detail: emoji, createdAt: createdAt + HOUR })
    } else if (mentionedHandles(body).has("robin"))
      events.push({ ...event, kind: "mentioned", actorId: authorId, detail: preview })
    else if (follows(byId.get(comment.subjectId)!))
      events.push({ ...event, kind: "commented", actorId: authorId, detail: preview })
  }
  for (const link of tables.links) {
    const plan = byId.get(link.issueId)!
    if (link.state !== "merged" || !follows(plan)) continue
    const actorId = plan.row.assigneeId ?? plan.row.creatorId
    const detail = `#${link.number} merged`
    events.push({ kind: "pr", actorId, createdAt: link.updatedAt, issueId: link.issueId, detail })
  }
  const blockers = relations.filter((relation) => relation.type === "blocks")
  for (const { from, to } of blockers) {
    if (to.finishedAt !== null || !follows(to)) continue
    const { id: issueId } = to.row
    const actorId = from.row.assigneeId ?? from.row.creatorId
    const siblings = blockers.filter((relation) => relation.to === to).map((relation) => relation.from.finishedAt)
    if (from.finishedAt !== null && siblings.every((at) => at !== null && at <= from.finishedAt!))
      events.push({ kind: "unblocked", actorId, createdAt: from.finishedAt, issueId, detail: key(from) })
    if (from.finishedAt === null) {
      const { createdAt } = tables.relations.find((row) => row.issueId === from.row.id && row.otherId === issueId)!
      events.push({ kind: "blocked", actorId, createdAt, issueId, detail: key(from) })
    }
  }
  const followed = new Set(tables.initiatives.filter((row) => row.ownerId === me).flatMap((row) => row.projectIds))
  for (const { subject, subjectId, authorId, health, createdAt } of tables.updates) {
    if (subject === "project" && followed.has(subjectId))
      events.push({
        kind: "project_update",
        actorId: authorId,
        createdAt,
        projectId: subjectId,
        detail: healthName(health),
      })
  }

  const recent = events
    .filter((event) => event.actorId !== me && event.createdAt > now - INBOX_DAYS * DAY && event.createdAt < now)
    .toSorted((a, b) => b.createdAt - a.createdAt)
  const chosen: Event[] = []
  const take = (count: number, candidates: Event[]) => {
    // One busy issue should not fill the inbox.
    const isNew = (event: Event) => !chosen.some((other) => event.issueId && other.issueId === event.issueId)
    for (const event of candidates) if (count > 0 && isNew(event)) count -= chosen.push(event) && 1
  }
  for (const [kind, count] of INBOX) {
    // Spread the picks over the whole period instead of taking only this morning's.
    const all = recent.filter((event) => event.kind === kind)
    const spread = Array.from(
      { length: Math.min(count, all.length) },
      (_, i) => all[Math.floor((i * all.length) / count)]!,
    )
    take(count, [...new Set([...spread, ...all])])
  }
  const total = INBOX.reduce((sum, [, count]) => sum + count, 0)
  take(total - chosen.length, recent)

  return chosen
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .map((event, index) => ({
      id: newId("ntf"),
      issueId: null,
      projectId: null,
      commentId: null,
      ...event,
      readAt: UNREAD.includes(index) ? null : Math.min(now - MINUTE, event.createdAt + (index + 2) * HOUR),
      archivedAt: null,
      snoozedUntil: null,
    }))
}
