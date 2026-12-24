// What the MCP tools return: the shape of the structured results, and the same results as short text.

import { z } from "zod"

const name = z.string().nullable()
const date = z.string().nullable()

/** An issue in a list. `issueSummary` has more fields; parsing with this schema drops them. */
export const issueRow = z.object({
  key: z.string(),
  title: z.string(),
  status: z.string(),
  statusType: z.string(),
  priority: z.string(),
  assignee: name,
  labels: z.array(z.string()),
  project: name,
  cycle: name,
  due: date,
  updatedAt: z.string(),
})
type IssueRow = z.output<typeof issueRow>

export const issueList = z.object({ total: z.number(), issues: z.array(issueRow) })

export const comment = z.object({
  id: z.string(),
  replyTo: z.string().nullable(),
  author: z.string(),
  body: z.string(),
  createdAt: z.string(),
})

export const issueFull = issueRow.extend({
  team: z.string(),
  milestone: name,
  estimate: z.number().nullable(),
  repeat: z.string().nullable(),
  parent: name,
  creator: z.string(),
  createdAt: z.string(),
  completedAt: date,
  archivedAt: date,
  branch: z.string().describe("Suggested git branch name"),
  description: z.string(),
  subIssues: z.array(issueRow.pick({ key: true, title: true, status: true, assignee: true })),
  relations: z.array(z.object({ type: z.string(), key: z.string(), title: z.string(), status: z.string() })),
  links: z.array(
    z.object({ kind: z.string(), title: z.string(), url: z.string(), state: name, checks: name, review: name }),
  ),
  comments: z.array(comment),
})

const person = z.object({ handle: z.string(), name: z.string() })

export const workspaceInfo = z.object({
  workspace: z.string(),
  today: z.string(),
  me: person.describe("The user you work for"),
  you: person.describe("The agent user that your changes are recorded under"),
  members: z.array(person.extend({ kind: z.string() })),
  teams: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      statuses: z.array(z.object({ name: z.string(), type: z.string() })),
      labels: z.array(z.string()),
      estimates: z.array(z.string()),
      currentCycle: z.object({ name: z.string(), start: z.string(), end: z.string() }).nullable(),
    }),
  ),
})

export const projectRow = z.object({
  id: z.string(),
  name: z.string(),
  summary: z.string(),
  status: z.string(),
  health: name,
  lead: name,
  teams: z.array(z.string()),
  target: date,
  progress: z.object({ doneIssuePoints: z.number(), totalIssuePoints: z.number(), issues: z.number() }),
})

export const projectFull = projectRow.extend({
  priority: z.string(),
  start: date,
  description: z.string(),
  members: z.array(z.string()),
  milestones: z.array(z.object({ name: z.string(), target: date, issues: z.number() })),
  updates: z.array(z.object({ health: z.string(), author: z.string(), body: z.string(), createdAt: z.string() })),
})

export const documentRow = z.object({
  id: z.string(),
  title: z.string(),
  project: name,
  team: name,
  updatedBy: z.string(),
  updatedAt: z.string(),
})

export const documentFull = documentRow.extend({ body: z.string() })

export const searchHits = z.object({
  hits: z.array(
    z.object({
      kind: z.enum(["issue", "project", "document"]),
      ref: z.string().describe("Pass this to get_issue, get_project or get_document"),
      title: z.string(),
      passage: z.string(),
    }),
  ),
})

/** One line per issue: "NAV-12 [In progress] High, @ines, due 2027-01-31: Fix the compass". */
export function issueLine(issue: IssueRow): string {
  const facts = [issue.priority, issue.assignee ? `@${issue.assignee}` : "unassigned"]
  if (issue.due) facts.push(`due ${issue.due}`)
  return `${issue.key} [${issue.status}] ${facts.join(", ")}: ${issue.title}`
}

const isEmpty = (value: unknown) => value === null || value === "" || (Array.isArray(value) && value.length === 0)
const isNested = (value: unknown) => typeof value === "object" && value !== null
const isLong = (value: unknown) => typeof value === "string" && value.includes("\n")

/** An object as an indented list of its fields. Empty fields are left out. */
export function outline(value: object, indent = ""): string {
  const lines: string[] = []
  for (const [field, content] of Object.entries(value)) {
    if (isEmpty(content)) continue
    if (Array.isArray(content) && !content.some(isNested)) lines.push(`${indent}${field}: ${content.join(", ")}`)
    else if (Array.isArray(content)) lines.push(`${indent}${field}:`, ...content.map((item) => entry(item, indent)))
    else if (isNested(content)) lines.push(`${indent}${field}: ${flat(content)}`)
    else if (isLong(content)) lines.push(`${indent}${field}:`, String(content).replace(/^/gm, `${indent}  `))
    else lines.push(`${indent}${field}: ${content}`)
  }
  return lines.join("\n")
}

function flat(value: object): string {
  const fields = Object.entries(value).filter(([, content]) => !isEmpty(content))
  return fields.map(([field, content]) => `${field}: ${content}`).join(", ")
}

/** A list item: on one line when all its fields are short, else as an outline of its own. */
function entry(item: object, indent: string): string {
  const simple = !Object.values(item).some((content) => isNested(content) || isLong(content))
  return `${indent}- ${simple ? flat(item) : outline(item, `${indent}  `).trimStart()}`
}
