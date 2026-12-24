// Row types and the matching SQLite column specs.
//
// Conventions: timestamps are epoch milliseconds, calendar dates are "YYYY-MM-DD" strings,
// and colors are named hues that each theme maps to a real color.

export const HUES = ["clay", "amber", "wheat", "moss", "teal", "sky", "iris", "plum", "rose", "stone"] as const
export type Hue = (typeof HUES)[number]

export const STATUS_CATEGORIES = ["triage", "backlog", "unstarted", "started", "completed", "canceled"] as const
export type StatusCategory = (typeof STATUS_CATEGORIES)[number]

/** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
export type Priority = 0 | 1 | 2 | 3 | 4

export type EstimateScale = "none" | "linear" | "fibonacci" | "exponential" | "shirt"
export type RelationType = "blocks" | "relates" | "duplicates"
export type ProjectStatus = "backlog" | "planned" | "active" | "paused" | "completed" | "canceled"
export type InitiativeStatus = "planned" | "active" | "completed"
export type Health = "on_track" | "at_risk" | "off_track"
export type SubjectType = "issue" | "project" | "initiative" | "document" | "update"
export type Reactions = Record<string, string[]>

export interface User {
  id: string
  name: string
  handle: string
  email: string
  title: string
  hue: Hue
  kind: "human" | "agent"
  role: "admin" | "member" | "guest"
  active: boolean
  createdAt: number
}

export interface Team {
  id: string
  key: string
  name: string
  description: string
  hue: Hue
  position: number
  cycles: boolean
  cycleWeeks: number
  triage: boolean
  estimates: EstimateScale
  /** "owner/name" on GitHub, or null when the team has no linked repository. */
  repo: string | null
  /** Move issues when their pull requests open and merge. */
  repoAutomation: boolean
  nextNumber: number
  createdAt: number
}

export interface Status {
  id: string
  teamId: string
  name: string
  description: string
  category: StatusCategory
  hue: Hue
  position: number
}

export interface Label {
  id: string
  /** Null for a label that every team can use. */
  teamId: string | null
  name: string
  description: string
  hue: Hue
  /** Labels that share a group name are mutually exclusive on an issue. */
  group: string | null
}

export interface Issue {
  id: string
  teamId: string
  number: number
  title: string
  description: string
  statusId: string
  priority: Priority
  assigneeId: string | null
  creatorId: string
  estimate: number | null
  dueDate: string | null
  /** How often it repeats, such as "2w". When it is finished, the next issue takes this over. See repeat.ts. */
  repeat: string | null
  cycleId: string | null
  projectId: string | null
  milestoneId: string | null
  parentId: string | null
  labelIds: string[]
  subscriberIds: string[]
  sortOrder: number
  createdAt: number
  updatedAt: number
  startedAt: number | null
  completedAt: number | null
  canceledAt: number | null
  archivedAt: number | null
  deletedAt: number | null
  /** Hides the issue from triage until this time. */
  snoozedUntil: number | null
}

export interface Relation {
  id: string
  issueId: string
  otherId: string
  type: RelationType
  createdAt: number
}

export interface Comment {
  id: string
  subject: SubjectType
  subjectId: string
  parentId: string | null
  authorId: string
  body: string
  reactions: Reactions
  createdAt: number
  editedAt: number | null
  resolvedAt: number | null
}

export interface Activity {
  id: string
  subject: SubjectType
  subjectId: string
  actorId: string
  /** The field that changed, or "created", "archived", "relation", "unrelated", "link" and similar events. */
  field: string
  from: string | null
  to: string | null
  createdAt: number
}

export interface Project {
  id: string
  name: string
  summary: string
  description: string
  hue: Hue
  status: ProjectStatus
  priority: Priority
  leadId: string | null
  memberIds: string[]
  teamIds: string[]
  startDate: string | null
  targetDate: string | null
  sortOrder: number
  createdAt: number
  updatedAt: number
  completedAt: number | null
  archivedAt: number | null
}

export interface Milestone {
  id: string
  projectId: string
  name: string
  description: string
  targetDate: string | null
  position: number
}

export interface Update {
  id: string
  subject: "project" | "initiative"
  subjectId: string
  authorId: string
  health: Health
  body: string
  reactions: Reactions
  createdAt: number
  editedAt: number | null
}

export interface Initiative {
  id: string
  name: string
  summary: string
  description: string
  hue: Hue
  status: InitiativeStatus
  ownerId: string | null
  targetDate: string | null
  projectIds: string[]
  position: number
  createdAt: number
  updatedAt: number
}

export interface Cycle {
  id: string
  teamId: string
  number: number
  name: string | null
  startDate: string
  /** The last day of the cycle, inclusive. */
  endDate: string
  completedAt: number | null
}

export interface Document {
  id: string
  title: string
  body: string
  hue: Hue
  projectId: string | null
  initiativeId: string | null
  teamId: string | null
  creatorId: string
  updatedById: string
  createdAt: number
  updatedAt: number
  archivedAt: number | null
}

export type FilterField =
  | "status"
  | "category"
  | "priority"
  | "assignee"
  | "creator"
  | "label"
  | "project"
  | "milestone"
  | "cycle"
  | "team"
  | "estimate"
  | "due"
  | "created"
  | "updated"
  | "completed"
  | "relation"
  | "subscriber"
  | "text"

/**
 * One filter condition. `is` and `not` match any of `values`. `before` and `after` compare a date field
 * with one value: "YYYY-MM-DD", "today", or a relative age such as "7d" (7 days ago) and "+7d" (in 7 days).
 */
export interface FilterRule {
  field: FilterField
  op: "is" | "not" | "before" | "after"
  /** Ids or literals. "none" matches an empty field, and "me" the current user. */
  values: string[]
}

export interface Filter {
  match: "all" | "any"
  rules: FilterRule[]
}

export type GroupBy =
  | "none"
  | "status"
  | "assignee"
  | "priority"
  | "project"
  | "milestone"
  | "cycle"
  | "label"
  | "team"
  | "parent"
export type OrderBy = "manual" | "priority" | "updated" | "created" | "due" | "estimate" | "title" | "status"
export const ISSUE_PROPS = [
  "id",
  "status",
  "priority",
  "assignee",
  "labels",
  "project",
  "milestone",
  "cycle",
  "estimate",
  "due",
  "links",
  "subissues",
  "created",
  "updated",
] as const
export type IssueProp = (typeof ISSUE_PROPS)[number]

export interface Display {
  layout: "list" | "board"
  groupBy: GroupBy
  /** Rows inside each list group, or swimlanes on a board. */
  subGroupBy: GroupBy
  orderBy: OrderBy
  descending: boolean
  subIssues: boolean
  emptyGroups: boolean
  /** How far back completed and canceled issues stay visible. */
  completed: "all" | "month" | "week" | "none"
  props: IssueProp[]
}

export interface View {
  id: string
  name: string
  description: string
  hue: Hue
  /** Null for a view of the whole workspace. */
  teamId: string | null
  filter: Filter
  display: Display
  ownerId: string
  shared: boolean
  createdAt: number
  updatedAt: number
}

export type FavoriteKind = "view" | "project" | "cycle" | "issue" | "document" | "initiative" | "label"

export interface Favorite {
  id: string
  kind: FavoriteKind
  targetId: string
  position: number
}

export type NotificationKind =
  | "assigned"
  | "mentioned"
  | "commented"
  | "status"
  | "due"
  | "blocked"
  | "unblocked"
  | "project_update"
  | "reaction"
  | "pr"
  | "reminder"

export interface Notification {
  id: string
  kind: NotificationKind
  actorId: string
  issueId: string | null
  projectId: string | null
  commentId: string | null
  /** A short extra detail, such as the new status name or the first words of a comment. */
  detail: string
  createdAt: number
  readAt: number | null
  archivedAt: number | null
  snoozedUntil: number | null
}

export interface TemplateFields {
  title: string
  description: string
  priority: Priority
  labelIds: string[]
  assigneeId: string | null
  projectId: string | null
  estimate: number | null
}

export interface Template {
  id: string
  teamId: string
  name: string
  description: string
  fields: TemplateFields
  position: number
}

export type LinkState = "open" | "draft" | "merged" | "closed"
export type LinkChecks = "passing" | "failing" | "pending"
export type LinkReview = "approved" | "changes" | "required"

export interface Link {
  id: string
  issueId: string
  kind: "pr" | "url"
  url: string
  title: string
  /** Pull request fields. Null for plain links. */
  repo: string | null
  number: number | null
  branch: string | null
  state: LinkState | null
  checks: LinkChecks | null
  review: LinkReview | null
  createdAt: number
  updatedAt: number
}

/** An unsent issue from the create form. */
export interface Draft {
  id: string
  teamId: string
  fields: TemplateFields & {
    statusId: string | null
    cycleId: string | null
    milestoneId: string | null
    dueDate: string | null
    repeat: string | null
    parentId: string | null
  }
  updatedAt: number
}

/** One workspace setting per row, keyed by id. */
export interface Setting {
  id: string
  value: unknown
}

export interface Tables {
  users: User
  teams: Team
  statuses: Status
  labels: Label
  issues: Issue
  relations: Relation
  comments: Comment
  activities: Activity
  projects: Project
  milestones: Milestone
  updates: Update
  initiatives: Initiative
  cycles: Cycle
  documents: Document
  views: View
  favorites: Favorite
  notifications: Notification
  templates: Template
  links: Link
  drafts: Draft
  settings: Setting
}

export type TableName = keyof Tables
export type ColumnKind = "text" | "int" | "real" | "bool" | "json"
type Columns<T> = { [K in keyof T]-?: ColumnKind }

export const TABLES: { [T in TableName]: Columns<Tables[T]> } = {
  users: {
    id: "text",
    name: "text",
    handle: "text",
    email: "text",
    title: "text",
    hue: "text",
    kind: "text",
    role: "text",
    active: "bool",
    createdAt: "int",
  },
  teams: {
    id: "text",
    key: "text",
    name: "text",
    description: "text",
    hue: "text",
    position: "real",
    cycles: "bool",
    cycleWeeks: "int",
    triage: "bool",
    estimates: "text",
    repo: "text",
    repoAutomation: "bool",
    nextNumber: "int",
    createdAt: "int",
  },
  statuses: {
    id: "text",
    teamId: "text",
    name: "text",
    description: "text",
    category: "text",
    hue: "text",
    position: "real",
  },
  labels: { id: "text", teamId: "text", name: "text", description: "text", hue: "text", group: "text" },
  issues: {
    id: "text",
    teamId: "text",
    number: "int",
    title: "text",
    description: "text",
    statusId: "text",
    priority: "int",
    assigneeId: "text",
    creatorId: "text",
    estimate: "real",
    dueDate: "text",
    repeat: "text",
    cycleId: "text",
    projectId: "text",
    milestoneId: "text",
    parentId: "text",
    labelIds: "json",
    subscriberIds: "json",
    sortOrder: "real",
    createdAt: "int",
    updatedAt: "int",
    startedAt: "int",
    completedAt: "int",
    canceledAt: "int",
    archivedAt: "int",
    deletedAt: "int",
    snoozedUntil: "int",
  },
  relations: { id: "text", issueId: "text", otherId: "text", type: "text", createdAt: "int" },
  comments: {
    id: "text",
    subject: "text",
    subjectId: "text",
    parentId: "text",
    authorId: "text",
    body: "text",
    reactions: "json",
    createdAt: "int",
    editedAt: "int",
    resolvedAt: "int",
  },
  activities: {
    id: "text",
    subject: "text",
    subjectId: "text",
    actorId: "text",
    field: "text",
    from: "text",
    to: "text",
    createdAt: "int",
  },
  projects: {
    id: "text",
    name: "text",
    summary: "text",
    description: "text",
    hue: "text",
    status: "text",
    priority: "int",
    leadId: "text",
    memberIds: "json",
    teamIds: "json",
    startDate: "text",
    targetDate: "text",
    sortOrder: "real",
    createdAt: "int",
    updatedAt: "int",
    completedAt: "int",
    archivedAt: "int",
  },
  milestones: {
    id: "text",
    projectId: "text",
    name: "text",
    description: "text",
    targetDate: "text",
    position: "real",
  },
  updates: {
    id: "text",
    subject: "text",
    subjectId: "text",
    authorId: "text",
    health: "text",
    body: "text",
    reactions: "json",
    createdAt: "int",
    editedAt: "int",
  },
  initiatives: {
    id: "text",
    name: "text",
    summary: "text",
    description: "text",
    hue: "text",
    status: "text",
    ownerId: "text",
    targetDate: "text",
    projectIds: "json",
    position: "real",
    createdAt: "int",
    updatedAt: "int",
  },
  cycles: {
    id: "text",
    teamId: "text",
    number: "int",
    name: "text",
    startDate: "text",
    endDate: "text",
    completedAt: "int",
  },
  documents: {
    id: "text",
    title: "text",
    body: "text",
    hue: "text",
    projectId: "text",
    initiativeId: "text",
    teamId: "text",
    creatorId: "text",
    updatedById: "text",
    createdAt: "int",
    updatedAt: "int",
    archivedAt: "int",
  },
  views: {
    id: "text",
    name: "text",
    description: "text",
    hue: "text",
    teamId: "text",
    filter: "json",
    display: "json",
    ownerId: "text",
    shared: "bool",
    createdAt: "int",
    updatedAt: "int",
  },
  favorites: { id: "text", kind: "text", targetId: "text", position: "real" },
  notifications: {
    id: "text",
    kind: "text",
    actorId: "text",
    issueId: "text",
    projectId: "text",
    commentId: "text",
    detail: "text",
    createdAt: "int",
    readAt: "int",
    archivedAt: "int",
    snoozedUntil: "int",
  },
  templates: { id: "text", teamId: "text", name: "text", description: "text", fields: "json", position: "real" },
  links: {
    id: "text",
    issueId: "text",
    kind: "text",
    url: "text",
    title: "text",
    repo: "text",
    number: "int",
    branch: "text",
    state: "text",
    checks: "text",
    review: "text",
    createdAt: "int",
    updatedAt: "int",
  },
  drafts: { id: "text", teamId: "text", fields: "json", updatedAt: "int" },
  settings: { id: "text", value: "json" },
}

export const TABLE_NAMES = Object.keys(TABLES) as TableName[]
