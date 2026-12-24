// The MCP server: a coding agent reads and changes the workspace while the user watches the changes arrive in the app.

import { McpServer, type ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"
import pkg from "../../package.json"
import { addComment } from "../core/actions/comments.ts"
import { createIssue, relateIssues } from "../core/actions/issues.ts"
import { addLink, createDocument, ensureAgent, updateDocument } from "../core/actions/organize.ts"
import { createProject, postUpdate } from "../core/actions/projects.ts"
import {
  InputError,
  issueDetail,
  issueSummary,
  projectDetail,
  projectSummary,
  resolveDate,
  resolveIssue,
  resolvePriority,
  resolveProject,
  resolveTeam,
  resolveUser,
  toIssueFilter,
  toIssuePatch,
  updateIssuesFromFields,
} from "../core/external.ts"
import {
  HEALTH,
  PROJECT_STATUSES,
  RELATION_NAMES,
  branchName,
  currentCycle,
  cycleName,
  estimateOptions,
  issueKey,
  liveProjects,
  teamLabels,
  teamStatuses,
  type RelationSide,
} from "../core/model.ts"
import { DEFAULT_DISPLAY, queryIssues } from "../core/query.ts"
import type { Document, Health, Team } from "../core/schema.ts"
import { search } from "../core/search.ts"
import { plural, toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import {
  comment,
  documentFull,
  documentRow,
  issueFull,
  issueLine,
  issueList,
  issueRow,
  outline,
  projectFull,
  projectRow,
  searchHits,
  workspaceInfo,
} from "./results.ts"

const INSTRUCTIONS = `Furrow is the user's issue tracker. The user sees your changes live, recorded under your own name.

- Call get_workspace first to learn the team keys, statuses, labels and people.
- Issues go by key, such as NAV-12. Teams go by key or name, people by handle, everything else by name.
- "me" is the user, not you. To assign an issue to yourself, use your own handle.
- "none" clears an optional field. In a filter it finds issues where the field is empty.
- Dates are YYYY-MM-DD, or words like "friday" and "2w".
- Texts are Markdown. Mention people as @handle.
- You cannot delete anything. Deleting is left to the user, so ask them.`

const READ: ToolAnnotations = { readOnlyHint: true, openWorldHint: false }
/** Adds something and overwrites nothing. */
const ADD: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}
/** Replaces earlier values, which the agent cannot bring back. */
const REPLACE: ToolAnnotations = { ...ADD, destructiveHint: true }

const text = z.string().trim().min(1)
const issueKeyInput = text.describe("Issue key, such as NAV-12")
const projectInput = text.describe("Project name")

const issueFields = {
  description: z.string().describe("Description in Markdown. Replaces the current one").optional(),
  status: text.describe('Status name of the team, such as "In progress", or a type such as "started"').optional(),
  priority: text.describe("Urgent, High, Medium, Low or none").optional(),
  assignee: text.describe('Handle or name of a person, "me" for the user, or "none"').optional(),
  estimate: z.union([z.string(), z.number()]).describe('A value from the estimates of the team, or "none"').optional(),
  due: text.describe('Due date: YYYY-MM-DD, "friday", "2w", or "none"').optional(),
  repeat: text
    .describe('Interval: "weekly", "2 weeks", "3m", or "none". Finishing the issue creates the next one')
    .optional(),
  cycle: text.describe('Cycle number or name, "current", "next", or "none"').optional(),
  project: text.describe('Project name, or "none"').optional(),
  milestone: text.describe('Milestone name, or "none". Give the project too').optional(),
  parent: text.describe('Key of the parent issue, or "none"').optional(),
  labels: z.array(text).describe("Label names. Replaces all labels of the issue").optional(),
}

const names = <T extends { name: string }>(entries: T[]) => entries.map((entry) => entry.name)

/** The named team, or the only one. */
function teamOrOnly(ws: Workspace, name: string | undefined): Team {
  if (name !== undefined) return resolveTeam(ws, name)
  const teams = ws.all("teams")
  if (teams.length !== 1) throw new InputError(`Say which team: ${teams.map((team) => team.key).join(", ")}`)
  return teams[0]!
}

function resolveDocument(ws: Workspace, reference: string): Document {
  const wanted = reference.toLowerCase()
  const found = ws
    .all("documents")
    .filter((doc) => doc.archivedAt === null && (doc.id === reference || doc.title.toLowerCase() === wanted))
  if (found.length === 1) return found[0]!
  if (found.length === 0)
    throw new InputError(`There is no document "${reference}". Call list_documents to see ids and titles`)
  throw new InputError(`"${reference}" matches more than one document. Use an id: ${found.map((d) => d.id).join(", ")}`)
}

function documentDetail(ws: Workspace, doc: Document) {
  return {
    id: doc.id,
    title: doc.title,
    project: ws.get("projects", doc.projectId)?.name ?? null,
    team: ws.get("teams", doc.teamId)?.key ?? null,
    updatedBy: ws.get("users", doc.updatedById)?.handle ?? "unknown",
    updatedAt: new Date(doc.updatedAt).toISOString(),
    body: doc.body,
  }
}

export function createMcpServer(ws: Workspace): McpServer {
  const server = new McpServer(
    { name: "furrow", title: "Furrow", version: pkg.version },
    { instructions: INSTRUCTIONS },
  )

  const identify = () => {
    const client = server.server.getClientVersion()
    const agent = ensureAgent(ws, client?.title || client?.name || "Agent")
    ws.actorId = agent.id
    return agent
  }
  server.server.oninitialized = () => {
    ws.sync()
    identify()
  }

  /** Registers a tool. Errors thrown by `run` reach the agent as a tool result with `isError`. */
  function tool<I extends z.ZodObject, O extends z.ZodObject>(
    name: string,
    config: { title: string; description: string; input: I; output: O; annotations: ToolAnnotations },
    run: (args: z.output<I>) => z.input<O>,
    toText: (result: z.output<O>) => string = outline,
  ) {
    const { title, description, input, output, annotations } = config
    const handler = (args: z.output<I>) => {
      ws.sync()
      // The user can replace the whole workspace while the agent is connected, and the agent's user with it.
      identify()
      const result = output.parse(run(args))
      return { structuredContent: result, content: [{ type: "text" as const, text: toText(result) }] }
    }
    server.registerTool(
      name,
      { title, description, inputSchema: input, outputSchema: output, annotations },
      handler as unknown as ToolCallback<I>,
    )
  }

  const updatedIssues = (ids: string[]) => ids.map((id) => issueSummary(ws, ws.get("issues", id)!))

  tool(
    "get_workspace",
    {
      title: "Get workspace",
      description:
        "Shows who the user is, who you are, and the vocabulary of every team: statuses, labels, estimates and current cycle. Call it once before other tools.",
      input: z.strictObject({}),
      output: workspaceInfo,
      annotations: READ,
    },
    () => {
      const today = toDate(ws.now())
      return {
        workspace: ws.setting("workspaceName", ""),
        today,
        me: ws.me,
        you: ws.get("users", ws.actorId)!,
        members: ws.all("users").filter((user) => user.active),
        teams: ws
          .all("teams")
          .toSorted((a, b) => a.position - b.position)
          .map((team) => {
            const cycle = currentCycle(ws, team.id, today)
            return {
              key: team.key,
              name: team.name,
              statuses: teamStatuses(ws, team.id).map((status) => ({ name: status.name, type: status.category })),
              labels: names(teamLabels(ws, team.id)),
              estimates: names(estimateOptions(team.estimates)),
              currentCycle: cycle ? { name: cycleName(cycle), start: cycle.startDate, end: cycle.endDate } : null,
            }
          }),
      }
    },
  )

  // Issues

  tool(
    "list_issues",
    {
      title: "List issues",
      description:
        'Lists issues that match all given filters. Without filters it covers every team and includes finished issues, so pass status ["open"] for current work. "total" counts all matches: when it is higher than the number of issues returned, narrow the filters or raise the limit.',
      input: z.strictObject({
        team: text.describe("Team key or name").optional(),
        status: z
          .array(text)
          .describe(
            'Any of these: status names, or types (triage, backlog, unstarted, started, completed, canceled). "open" means not finished',
          )
          .optional(),
        assignee: text.describe('Handle or name of a person, "me" for the user, or "none"').optional(),
        creator: text.describe('Handle or name of a person, or "me" for the user').optional(),
        priority: z.array(text).describe("Any of these: Urgent, High, Medium, Low, none").optional(),
        label: z.array(text).describe("Label names. An issue matches when it has any of them").optional(),
        project: text.describe('Project name, or "none"').optional(),
        cycle: text.describe('"current", "none", or a cycle number or name together with a team').optional(),
        text: text.describe("Text that the key, title or description contains").optional(),
        order: z
          .enum(["updated", "created", "priority", "due", "status", "estimate", "title", "manual"])
          .default("updated")
          .describe("Sort order: latest first for dates, most urgent, earliest due, largest estimate"),
        limit: z.int().min(1).max(200).default(30).describe("The most issues to return"),
      }),
      output: issueList,
      annotations: READ,
    },
    ({ order, limit, ...fields }) => {
      const { issues } = queryIssues(ws, {
        base: () => true,
        filter: toIssueFilter(ws, fields),
        display: { ...DEFAULT_DISPLAY, groupBy: "none", orderBy: order, completed: "all" },
        now: ws.now(),
      })
      return { total: issues.length, issues: issues.slice(0, limit).map((issue) => issueSummary(ws, issue)) }
    },
    ({ total, issues }) => {
      const count =
        issues.length < total
          ? `Showing ${issues.length} of ${total} issues. Narrow the filters or raise the limit to see the rest.`
          : plural(total, "issue")
      return [count, ...issues.map(issueLine)].join("\n")
    },
  )

  tool(
    "get_issue",
    {
      title: "Get issue",
      description:
        "Shows one issue in full: description, sub-issues, relations, links, comments and a suggested git branch name.",
      input: z.strictObject({ key: issueKeyInput }),
      output: issueFull,
      annotations: READ,
    },
    ({ key }) => {
      const issue = resolveIssue(ws, key)
      return { ...issueDetail(ws, issue), branch: branchName(ws, issue) }
    },
  )

  tool(
    "create_issue",
    {
      title: "Create issue",
      description:
        "Creates an issue and returns its key. Without a status it starts in the first unstarted status of the team. Search first to avoid duplicates.",
      input: z.strictObject({
        team: text.describe("Team key or name. Optional when there is only one team").optional(),
        title: text.describe("Short title that says what should change"),
        ...issueFields,
      }),
      output: issueRow,
      annotations: ADD,
    },
    ({ team: teamName, title, ...fields }) => {
      const team = teamOrOnly(ws, teamName)
      const issue = createIssue(ws, { ...toIssuePatch(ws, team.id, fields), teamId: team.id, title })
      return issueSummary(ws, issue)
    },
    (issue) => `Created ${issueLine(issue)}`,
  )

  tool(
    "update_issues",
    {
      title: "Update issues",
      description:
        "Makes the same change to one or more issues. Fields you leave out stay as they are. A description or a list of labels replaces the current one, so read the issue first. Moving an issue to another team gives it a new key. When one key or value is wrong, nothing changes.",
      input: z.strictObject({
        keys: z.array(issueKeyInput).min(1).describe("Keys of the issues to change"),
        team: text.describe("Team key or name to move the issues to").optional(),
        title: text.describe("New title").optional(),
        ...issueFields,
      }),
      output: z.object({
        issues: z.array(issueRow),
        next: z.array(issueRow).describe("New issues that follow the repeating ones that are finished now"),
      }),
      annotations: REPLACE,
    },
    ({ keys, ...fields }) => {
      if (Object.values(fields).every((value) => value === undefined))
        throw new InputError("Give at least one field to change, such as status")
      const issues = [...new Set(keys.map((key) => resolveIssue(ws, key)))]
      const next = updateIssuesFromFields(ws, issues, fields)
      return {
        issues: updatedIssues(issues.map((issue) => issue.id)),
        next: updatedIssues(next.map((issue) => issue.id)),
      }
    },
    ({ issues, next }) =>
      [
        `Updated ${plural(issues.length, "issue")}`,
        ...issues.map(issueLine),
        ...(next.length > 0 ? ["Next in the series", ...next.map(issueLine)] : []),
      ].join("\n"),
  )

  tool(
    "add_comment",
    {
      title: "Add comment",
      description: "Comments on an issue, or replies to a comment. People mentioned as @handle start to follow it.",
      input: z.strictObject({
        key: issueKeyInput,
        body: text.describe("Comment in Markdown"),
        replyTo: text.describe("Id of the comment to reply to, from get_issue").optional(),
      }),
      output: comment.extend({ key: z.string() }),
      annotations: ADD,
    },
    ({ key, body, replyTo }) => {
      const issue = resolveIssue(ws, key)
      if (replyTo !== undefined && ws.get("comments", replyTo)?.subjectId !== issue.id)
        throw new InputError(
          `${issueKey(ws, issue)} has no comment with id "${replyTo}". Call get_issue to see the ids`,
        )
      const { id } = addComment(ws, { subject: "issue", subjectId: issue.id, body, parentId: replyTo ?? null })
      return { ...issueDetail(ws, issue).comments.find((entry) => entry.id === id)!, key: issueKey(ws, issue) }
    },
    ({ key, id }) => `Commented on ${key} (${id})`,
  )

  tool(
    "add_link",
    {
      title: "Add link",
      description: "Adds a web address to an issue, such as a design or a log. Pull requests link themselves.",
      input: z.strictObject({
        key: issueKeyInput,
        url: text.describe("Address that starts with http:// or https://"),
        title: text.describe("Shown in place of the address").optional(),
      }),
      output: z.object({ key: z.string(), url: z.string(), title: z.string() }),
      annotations: ADD,
    },
    ({ key, url, title }) => {
      const issue = resolveIssue(ws, key)
      const link = addLink(ws, issue.id, url, title)
      return { key: issueKey(ws, issue), url: link.url, title: link.title }
    },
    ({ key, title }) => `Added ${title} to ${key}`,
  )

  tool(
    "relate_issues",
    {
      title: "Relate issues",
      description:
        'Relates two issues, read as "key relation other": NAV-1 blocks NAV-2. Marking an issue as a duplicate also cancels it: with "duplicates" that is key, with "duplicated_by" it is other.',
      input: z.strictObject({
        key: issueKeyInput,
        relation: z
          .enum(Object.keys(RELATION_NAMES) as [RelationSide, ...RelationSide[]])
          .describe("How the first issue relates to the other one"),
        other: text.describe("Key of the other issue"),
      }),
      output: z.object({ relation: z.string(), issue: issueRow, other: issueRow }),
      annotations: { ...ADD, idempotentHint: true },
    },
    ({ key, relation, other }) => {
      const ids = [resolveIssue(ws, key).id, resolveIssue(ws, other).id] as const
      relateIssues(ws, ids[0], relation, ids[1])
      const [first, second] = updatedIssues([...ids])
      return { relation, issue: first!, other: second! }
    },
    ({ relation, issue, other }) => `${relation}:\n${issueLine(issue)}\n${issueLine(other)}`,
  )

  tool(
    "search",
    {
      title: "Search",
      description:
        "Finds issues, projects and documents that contain all the given words, best match first. It also looks in issue comments. Archived items are left out.",
      input: z.strictObject({
        query: text.describe("Words to look for, or an issue key"),
        limit: z.int().min(1).max(50).default(15).describe("The most results to return"),
      }),
      output: searchHits,
      annotations: READ,
    },
    ({ query, limit }) => ({
      hits: search(ws, query, limit).map(({ kind, id, passage }) => {
        const found = { kind, passage: passage.map((part) => part.text).join("") }
        if (kind === "document") return { ...found, ref: id, title: ws.get("documents", id)!.title }
        if (kind === "project") return { ...found, ref: id, title: ws.get("projects", id)!.name }
        const issue = ws.get("issues", id)!
        return { ...found, ref: issueKey(ws, issue), title: issue.title }
      }),
    }),
    ({ hits }) =>
      [
        plural(hits.length, "result"),
        ...hits.map(({ kind, ref, title, passage }) =>
          passage === title ? `${kind} ${ref}: ${title}` : `${kind} ${ref}: ${title} | ${passage}`,
        ),
      ].join("\n"),
  )

  // Projects

  tool(
    "list_projects",
    {
      title: "List projects",
      description: "Lists all projects with their status, health, lead, target date and progress.",
      input: z.strictObject({}),
      output: z.object({ projects: z.array(projectRow) }),
      annotations: READ,
    },
    () => ({
      projects: liveProjects(ws)
        .toSorted((a, b) => a.sortOrder - b.sortOrder)
        .map((project) => projectSummary(ws, project)),
    }),
    ({ projects }) =>
      [
        plural(projects.length, "project"),
        ...projects.map(({ name, status, health, lead, target, progress }) => {
          const facts = [status, health, lead && `@${lead}`, target && `target ${target}`].filter(Boolean)
          return `${name}: ${facts.join(", ")}, ${progress.doneIssuePoints} of ${progress.totalIssuePoints} points done`
        }),
      ].join("\n"),
  )

  tool(
    "get_project",
    {
      title: "Get project",
      description:
        "Shows one project in full: description, members, milestones and status updates. For its issues, call list_issues with the project name.",
      input: z.strictObject({ project: projectInput }),
      output: projectFull,
      annotations: READ,
    },
    ({ project }) => projectDetail(ws, resolveProject(ws, project)),
  )

  tool(
    "create_project",
    {
      title: "Create project",
      description:
        "Creates a project, which groups issues of one or more teams towards one result. Check list_projects first to avoid duplicates.",
      input: z.strictObject({
        name: text.describe("Project name"),
        teams: z.array(text).min(1).describe("Team keys or names. Optional when there is only one team").optional(),
        summary: z.string().describe("One sentence about the result").optional(),
        description: z.string().describe("Description in Markdown").optional(),
        status: z
          .enum(names(PROJECT_STATUSES) as [string, ...string[]])
          .default("Planned")
          .describe("Project status"),
        priority: text.describe("Urgent, High, Medium, Low or none").optional(),
        lead: text.describe('Handle or name of the person in charge, or "me" for the user').optional(),
        members: z.array(text).describe("Handles or names of the people who work on it").optional(),
        start: text.describe('Start date: YYYY-MM-DD, or words like "friday"').optional(),
        target: text.describe('Target date: YYYY-MM-DD, or words like "2w"').optional(),
      }),
      output: projectRow,
      annotations: ADD,
    },
    ({ name, teams, summary, description, status, priority, lead, members, start, target }) => {
      const today = toDate(ws.now())
      const project = createProject(ws, {
        name,
        teamIds: teams ? [...new Set(teams.map((team) => resolveTeam(ws, team).id))] : [teamOrOnly(ws, undefined).id],
        summary: summary ?? "",
        description: description ?? "",
        status: PROJECT_STATUSES.find((entry) => entry.name === status)!.value,
        priority: priority === undefined ? 0 : resolvePriority(priority),
        leadId: lead === undefined ? null : resolveUser(ws, lead).id,
        memberIds: [...new Set((members ?? []).map((member) => resolveUser(ws, member).id))],
        startDate: start === undefined ? null : resolveDate(start, today),
        targetDate: target === undefined ? null : resolveDate(target, today),
      })
      return projectSummary(ws, project)
    },
    ({ name, id }) => `Created the project ${name} (${id})`,
  )

  tool(
    "post_project_update",
    {
      title: "Post project update",
      description:
        "Posts a status update on a project and sets its health. The user may get a notification, so post only when there is news.",
      input: z.strictObject({
        project: projectInput,
        health: z
          .enum(HEALTH.map((entry) => entry.value) as [Health, ...Health[]])
          .describe("How the project is doing against its target"),
        body: text.describe("What happened and what comes next, in Markdown"),
      }),
      output: projectRow,
      annotations: ADD,
    },
    ({ project: name, health, body }) => {
      const project = resolveProject(ws, name)
      postUpdate(ws, "project", project.id, health, body)
      return projectSummary(ws, project)
    },
    ({ name, health }) => `Posted an update on ${name}: ${health}`,
  )

  // Documents

  tool(
    "list_documents",
    {
      title: "List documents",
      description: "Lists documents without their text, latest change first.",
      input: z.strictObject({
        project: text.describe("Only documents of this project").optional(),
      }),
      output: z.object({ documents: z.array(documentRow) }),
      annotations: READ,
    },
    ({ project: name }) => {
      const project = name === undefined ? null : resolveProject(ws, name)
      return {
        documents: ws
          .all("documents")
          .filter((doc) => doc.archivedAt === null && (!project || doc.projectId === project.id))
          .toSorted((a, b) => b.updatedAt - a.updatedAt)
          .map((doc) => documentDetail(ws, doc)),
      }
    },
    ({ documents }) =>
      [
        plural(documents.length, "document"),
        ...documents.map(({ id, title, project }) => `${id}: ${title}${project ? ` (${project})` : ""}`),
      ].join("\n"),
  )

  tool(
    "get_document",
    {
      title: "Get document",
      description: "Shows one document with its full text.",
      input: z.strictObject({ document: text.describe("Document id or exact title") }),
      output: documentFull,
      annotations: READ,
    },
    ({ document }) => documentDetail(ws, resolveDocument(ws, document)),
  )

  tool(
    "save_document",
    {
      title: "Save document",
      description:
        "Creates a document, or changes an existing one when you pass its id or title as document. The body replaces the whole text, so call get_document first and keep what should stay.",
      input: z.strictObject({
        document: text
          .describe("Id or exact title of the document to change. Leave out to create a new one")
          .optional(),
        title: text.describe("Title. Required for a new document").optional(),
        body: z.string().describe("The whole text in Markdown").optional(),
        project: text.describe('Project the document belongs to, or "none"').optional(),
      }),
      output: documentRow,
      annotations: REPLACE,
    },
    ({ document, title, body, project }) => {
      const patch = {
        ...(title !== undefined && { title }),
        ...(body !== undefined && { body }),
        ...(project !== undefined && {
          projectId: project.toLowerCase() === "none" ? null : resolveProject(ws, project).id,
        }),
      }
      if (document === undefined) {
        if (title === undefined)
          throw new InputError("A new document needs a title. To change an existing one, pass its id as document")
        return documentDetail(ws, createDocument(ws, { ...patch, title }))
      }
      if (Object.keys(patch).length === 0) throw new InputError("Give a title, a body or a project to change")
      const { id } = resolveDocument(ws, document)
      updateDocument(ws, id, patch)
      return documentDetail(ws, ws.get("documents", id)!)
    },
    ({ id, title }) => `Saved ${title} (${id})`,
  )

  return server
}

/** Serves one client over standard input and output, until the client disconnects. */
export async function serveMcp(ws: Workspace): Promise<void> {
  const server = createMcpServer(ws)
  const closed = new Promise<void>((resolve) => (server.server.onclose = resolve))
  // The transport does not notice the end of the input, which is how a client says goodbye.
  process.stdin.once("end", () => void server.close())
  await server.connect(new StdioServerTransport())
  await closed
}
