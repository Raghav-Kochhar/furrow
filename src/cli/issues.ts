import { addComment } from "../core/actions/comments.ts"
import { nextText, createIssue } from "../core/actions/issues.ts"
import { addLink } from "../core/actions/organize.ts"
import {
  InputError,
  issueDetail,
  issueSummary,
  projectSummary,
  resolveIssue,
  resolveTeam,
  toIssueFilter,
  toIssuePatch,
  updateIssuesFromFields,
  type IssueFields,
} from "../core/external.ts"
import {
  RELATION_NAMES,
  branchName,
  categoryOf,
  cycleName,
  estimateName,
  isOpen,
  issueKey,
  issueLabels,
  priorityName,
  relationsOf,
  statusOf,
  subIssues,
} from "../core/model.ts"
import { DEFAULT_DISPLAY, queryIssues } from "../core/query.ts"
import { repeatName } from "../core/repeat.ts"
import type { Issue, StatusCategory, Team } from "../core/schema.ts"
import { search, type SearchHit } from "../core/search.ts"
import { formatAge, formatDate, formatDue, toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { JSON_OPTION, LIMIT_OPTION, UsageError, choice, command, readLimit } from "./command.ts"
import { STATUS_MARKS, clean, oneLine, type Cell, type Column, type Style, type Ui } from "./ui.ts"

const PRIORITY_STYLES: Style[] = ["dim", "red", "yellow", "plain", "dim"]

function dueCell(ws: Workspace, issue: Issue): Cell {
  if (!issue.dueDate) return ""
  const today = toDate(ws.now())
  const style = !isOpen(ws, issue) || issue.dueDate > today ? "plain" : issue.dueDate === today ? "yellow" : "red"
  return [formatDue(issue.dueDate, today), style]
}

export function issueColumns(ws: Workspace): Column<Issue>[] {
  return [
    { title: "", cell: (issue) => STATUS_MARKS[categoryOf(ws, issue)] },
    { title: "Key", cell: (issue) => [issueKey(ws, issue), "cyan"] },
    { title: "Title", cell: (issue) => issue.title, flex: true },
    { title: "Status", cell: (issue) => statusOf(ws, issue).name, drop: 3 },
    {
      title: "Priority",
      cell: ({ priority }) => (priority === 0 ? "" : [priorityName(priority), PRIORITY_STYLES[priority]!]),
      drop: 1,
    },
    { title: "Assignee", cell: (issue) => ws.get("users", issue.assigneeId)?.handle ?? "", drop: 2 },
    { title: "Due", cell: (issue) => dueCell(ws, issue), drop: 4 },
    { title: "Project", cell: (issue) => ws.get("projects", issue.projectId)?.name ?? "", drop: 5 },
  ]
}

function printSaved(ws: Workspace, ui: Ui, verb: string, issues: Issue[]): void {
  for (const issue of issues) ui.row(`${verb} ${ui.paint("cyan", issueKey(ws, issue))}  ${oneLine(issue.title)}`)
}

const SORTS = ["priority", "updated", "created", "due"] as const

const list = command({
  name: "issue list",
  usage: "",
  about: "List issues",
  details: "Without --status, only open issues are listed.",
  words: { min: 0, max: 0 },
  options: {
    team: { type: "string", hint: "NAV", about: "Issues of one team" },
    status: { type: "string", multiple: true, hint: "NAME", about: "open, a status name, or a type such as started" },
    assignee: { type: "string", hint: "NAME", about: "A person, me or none" },
    priority: { type: "string", multiple: true, hint: "NAME", about: "urgent, high, medium, low or none" },
    label: { type: "string", multiple: true, hint: "NAME", about: "Issues with any of these labels" },
    project: { type: "string", hint: "NAME", about: "Issues of one project, or none" },
    cycle: { type: "string", hint: "NUMBER", about: "current, none, or a number together with --team" },
    search: { type: "string", hint: "TEXT", about: "Text in the key, title or description" },
    sort: { type: "string", hint: "FIELD", about: `${SORTS.join(", ")}. The first is the default` },
    limit: LIMIT_OPTION,
    json: JSON_OPTION,
  },
  examples: [
    "furrow issue list --team NAV --assignee me",
    "furrow issue list --priority urgent --priority high --sort due",
  ],
  run({ ws, values, ui, note }) {
    const limit = readLimit(values.limit)
    const orderBy = choice("sort", values.sort ?? "priority", SORTS)
    const { search: text, status = ["open"], team, assignee, priority, label, project, cycle } = values
    const filter = toIssueFilter(ws, { text, status, team, assignee, priority, label, project, cycle })
    const display = { ...DEFAULT_DISPLAY, groupBy: "none", orderBy, completed: "all" } as const
    const found = queryIssues(ws, { base: () => true, filter, display, now: ws.now() }).issues
    const shown = found.slice(0, limit)
    if (values.json) ui.json(shown.map((issue) => issueSummary(ws, issue)))
    else if (shown.length === 0) ui.line("No issues match")
    else ui.printTable(shown, issueColumns(ws))
    if (found.length > limit) note(`Showing ${limit} of ${found.length} issues. Use --limit to see more`)
  },
})

const view = command({
  name: "issue view",
  usage: "KEY",
  about: "Show one issue in full",
  words: { min: 1, max: 1, missing: "Say which issue to show" },
  options: { json: JSON_OPTION },
  examples: ["furrow issue view NAV-12"],
  run({ ws, values, words, ui }) {
    const issue = resolveIssue(ws, words[0]!)
    if (values.json) ui.json(issueDetail(ws, issue))
    else printIssue(ws, issue, ui)
  },
})

function printIssue(ws: Workspace, issue: Issue, ui: Ui): void {
  const today = toDate(ws.now())
  const person = (id: string | null) => ws.get("users", id)?.name ?? null
  const cycle = ws.get("cycles", issue.cycleId)
  const parent = ws.get("issues", issue.parentId)
  const [mark, markStyle] = STATUS_MARKS[categoryOf(ws, issue)]
  const ago = (ms: number) => {
    const age = formatAge(ms, ws.now())
    return age === "now" ? "just now" : `${age} ago`
  }

  ui.line(ui.paint("cyan", issueKey(ws, issue)))
  ui.paragraph(oneLine(issue.title), { style: "bold" })
  ui.line()
  ui.pairs([
    ["Status", [`${mark} ${statusOf(ws, issue).name}`, markStyle]],
    ["Priority", issue.priority === 0 ? null : [priorityName(issue.priority), PRIORITY_STYLES[issue.priority]!]],
    ["Assignee", person(issue.assigneeId)],
    [
      "Labels",
      issueLabels(ws, issue)
        .map((label) => label.name)
        .join(", "),
    ],
    ["Project", ws.get("projects", issue.projectId)?.name ?? null],
    ["Milestone", ws.get("milestones", issue.milestoneId)?.name ?? null],
    ["Cycle", cycle ? cycleName(cycle) : null],
    [
      "Estimate",
      issue.estimate === null ? null : estimateName(ws.get("teams", issue.teamId)!.estimates, issue.estimate),
    ],
    ["Due", dueCell(ws, issue)],
    ["Repeats", issue.repeat && repeatName(issue.repeat).toLowerCase()],
    ["Parent", parent ? `${issueKey(ws, parent)} ${parent.title}` : null],
    ["Created", `${formatDate(toDate(issue.createdAt), today)} by ${person(issue.creatorId) ?? "someone unknown"}`],
    ["Updated", ago(issue.updatedAt)],
    ["Archived", issue.archivedAt === null ? null : ago(issue.archivedAt)],
  ])

  if (issue.description.trim()) {
    ui.line()
    ui.paragraph(issue.description)
  }

  const subs = subIssues(ws, issue.id)
  if (subs.length) {
    const finished = subs.filter((sub) => !isOpen(ws, sub)).length
    ui.heading(`Sub-issues, ${finished} of ${subs.length} finished`)
    ui.printTable(subs, issueColumns(ws))
  }

  const relations = relationsOf(ws, issue.id)
  if (relations.length) {
    ui.heading("Relations")
    ui.printTable(relations, [
      { title: "", cell: ({ side }) => RELATION_NAMES[side] },
      { title: "Key", cell: ({ other }) => [issueKey(ws, other), "cyan"] },
      { title: "Title", cell: ({ other }) => other.title, flex: true },
      { title: "Status", cell: ({ other }) => statusOf(ws, other).name, drop: 1 },
    ])
  }

  const { links, comments } = issueDetail(ws, issue)
  if (links.length) {
    ui.heading("Links")
    for (const link of links) {
      const review = link.review && { approved: "approved", changes: "changes requested", required: "needs review" }
      const state = [link.state, link.checks && `checks ${link.checks}`, review && review[link.review!]]
      ui.paragraph([link.title, ...state.filter(Boolean)].join(", "))
      ui.paragraph(link.url, { indent: 2, style: "dim" })
    }
  }

  if (comments.length) {
    ui.heading("Comments")
    const threads = comments
      .filter((comment) => comment.replyTo === null)
      .flatMap((comment) => [comment, ...comments.filter((reply) => reply.replyTo === comment.id)])
    threads.forEach((comment, i) => {
      if (i > 0) ui.line()
      const indent = comment.replyTo === null ? 0 : 2
      ui.paragraph(`${comment.author}, ${ago(Date.parse(comment.createdAt))}`, { indent, style: "blue" })
      ui.paragraph(comment.body, { indent: indent + 2 })
    })
  }
}

const FIELD_OPTIONS = {
  team: { type: "string", hint: "NAV", about: "Team key or name" },
  description: { type: "string", hint: "TEXT", about: "Description, or - to read it from standard input" },
  status: { type: "string", hint: "NAME", about: "A status name, or a type such as started" },
  priority: { type: "string", hint: "NAME", about: "urgent, high, medium, low or none" },
  assignee: { type: "string", hint: "NAME", about: "A person, me or none" },
  label: { type: "string", multiple: true, hint: "NAME", about: "Label. Repeat it for several" },
  project: { type: "string", hint: "NAME", about: "Project name" },
  milestone: { type: "string", hint: "NAME", about: "Milestone name. Also sets its project" },
  cycle: { type: "string", hint: "NUMBER", about: "current, next, or a number" },
  estimate: { type: "string", hint: "SIZE", about: "A size on the team's scale" },
  due: { type: "string", hint: "DATE", about: '2027-01-31, "jan 31", friday or 2w' },
  repeat: { type: "string", hint: "INTERVAL", about: 'weekly, "2 weeks" or 3m. Finishing it creates the next one' },
  parent: { type: "string", hint: "KEY", about: "Makes it a sub-issue of this issue" },
  json: JSON_OPTION,
} as const

type FieldValues = Omit<IssueFields, "labels" | "estimate"> & { estimate?: string; label?: string[]; json?: boolean }

async function readFields(values: FieldValues, readInput: () => Promise<string>): Promise<IssueFields> {
  const { label, json: _, ...fields } = values
  return {
    ...fields,
    description: values.description === "-" ? (await readInput()).trimEnd() : values.description,
    labels: label?.length === 1 && label[0]!.trim().toLowerCase() === "none" ? [] : label,
  }
}

function chosenTeam(ws: Workspace, text: string | undefined): Team {
  if (text !== undefined) return resolveTeam(ws, text)
  const teams = ws.all("teams")
  if (teams.length === 1) return teams[0]!
  throw new UsageError(
    `Say which team gets the issue, with --team ${teams.map((team) => team.key).join(" or --team ")}`,
  )
}

const create = command({
  name: "issue create",
  usage: "TITLE",
  about: "Create an issue",
  details: "The team can be left out when there is only one.",
  words: { min: 1, max: Infinity, missing: "Give the issue a title" },
  options: FIELD_OPTIONS,
  examples: [
    'furrow issue create "Compass drifts near the harbor" --team NAV --priority high',
    'furrow issue create "Write the notes" --assignee me --due friday --description - < notes.md',
  ],
  async run({ ws, values, words, ui, readInput }) {
    const team = chosenTeam(ws, values.team)
    const patch = toIssuePatch(ws, team.id, await readFields(values, readInput))
    const issue = createIssue(ws, { ...patch, teamId: team.id, title: words.join(" ") })
    if (values.json) ui.json(issueSummary(ws, issue))
    else printSaved(ws, ui, "Created", [issue])
  },
})

const resolveIssues = (ws: Workspace, keys: string[]) => [...new Set(keys.map((key) => resolveIssue(ws, key)))]
const reread = (ws: Workspace, issues: Issue[]) => issues.map((issue) => ws.get("issues", issue.id)!)

const update = command({
  name: "issue update",
  usage: "KEY…",
  about: "Change one or more issues",
  details: "Several issues change together as one step. The value none clears a field. --label replaces all labels.",
  words: { min: 1, max: Infinity, missing: "Say which issues to change" },
  options: { title: { type: "string", hint: "TEXT", about: "New title" }, ...FIELD_OPTIONS },
  examples: [
    "furrow issue update NAV-12 --status started --assignee me",
    "furrow issue update NAV-3 NAV-4 --cycle next",
  ],
  async run({ ws, values, words, ui, note, readInput }) {
    const fields = await readFields(values, readInput)
    if (Object.values(fields).every((value) => value === undefined))
      throw new UsageError("Say what to change, for example --status done")
    const issues = resolveIssues(ws, words)
    const next = updateIssuesFromFields(ws, issues, fields)
    const saved = reread(ws, issues)
    if (values.json) ui.json(saved.map((issue) => issueSummary(ws, issue)))
    else printSaved(ws, ui, "Updated", saved)
    for (const issue of next) note(nextText(ws, issue))
  },
})

function moveCommand(name: string, about: string, category: StatusCategory, verb: string) {
  return command({
    name: `issue ${name}`,
    usage: "KEY…",
    about,
    words: { min: 1, max: Infinity, missing: `Say which issues to ${name === "done" ? "complete" : "start"}` },
    options: {},
    examples: [`furrow issue ${name} NAV-12`, `furrow issue ${name} NAV-12 NAV-15`],
    run({ ws, words, ui, note }) {
      const issues = resolveIssues(ws, words)
      // An issue in review is already started. Moving it to the first started status would be a step back.
      const [already, moving] = [true, false].map((same) =>
        issues.filter((issue) => (categoryOf(ws, issue) === category) === same),
      ) as [Issue[], Issue[]]
      const next = moving.length ? updateIssuesFromFields(ws, moving, { status: category }) : []
      printSaved(ws, ui, verb, reread(ws, moving))
      for (const issue of next) note(nextText(ws, issue))
      for (const issue of already) note(`${issueKey(ws, issue)} is already ${statusOf(ws, issue).name.toLowerCase()}`)
    },
  })
}

const comment = command({
  name: "issue comment",
  usage: "KEY TEXT",
  about: "Comment on an issue",
  details: "Use - as the text to read it from standard input. @handle mentions a person.",
  words: { min: 2, max: Infinity, missing: "Give an issue key and a text" },
  options: {},
  examples: ['furrow issue comment NAV-12 "Fixed on the test boat"', "git log -1 | furrow issue comment NAV-12 -"],
  async run({ ws, words: [key, ...text], ui, readInput }) {
    const issue = resolveIssue(ws, key!)
    const body = text.length === 1 && text[0] === "-" ? await readInput() : text.join(" ")
    addComment(ws, { subject: "issue", subjectId: issue.id, body })
    printSaved(ws, ui, "Commented on", [issue])
  },
})

const link = command({
  name: "issue link",
  usage: "KEY ADDRESS",
  about: "Add a web address to an issue",
  words: { min: 2, max: 2, missing: "Give an issue key and an address" },
  options: { title: { type: "string", hint: "TEXT", about: "Shown in place of the address" } },
  examples: ['furrow issue link NAV-12 https://example.com/chart --title "Test passage"'],
  run({ ws, values, words: [key, address], ui }) {
    const issue = resolveIssue(ws, key!)
    addLink(ws, issue.id, address!, values.title)
    printSaved(ws, ui, "Added a link to", [issue])
  },
})

const branch = command({
  name: "issue branch",
  usage: "KEY",
  about: "Print the git branch name of an issue",
  words: { min: 1, max: 1, missing: "Say which issue the branch is for" },
  options: {},
  examples: ["git switch -c $(furrow issue branch NAV-12)"],
  run({ ws, words, ui }) {
    ui.line(branchName(ws, resolveIssue(ws, words[0]!)))
  },
})

export const issueCommands = [
  list,
  view,
  create,
  update,
  comment,
  link,
  moveCommand("start", "Move issues to the first started status", "started", "Started"),
  moveCommand("done", "Complete issues", "completed", "Completed"),
  branch,
]

function hitJson(ws: Workspace, hit: SearchHit) {
  const passage = hit.passage.map((part) => part.text).join("")
  const { kind, source } = hit
  if (kind === "issue") return { kind, source, passage, issue: issueSummary(ws, ws.get("issues", hit.id)!) }
  if (kind === "project") return { kind, source, passage, project: projectSummary(ws, ws.get("projects", hit.id)!) }
  return { kind, source, passage, document: { id: hit.id, title: ws.get("documents", hit.id)!.title } }
}

export const searchCommand = command({
  name: "search",
  usage: "WORDS…",
  about: "Search issues, comments, projects and documents",
  words: { min: 1, max: Infinity, missing: "Say what to search for" },
  options: { limit: LIMIT_OPTION, json: JSON_OPTION },
  examples: ["furrow search compass drift", "furrow search anchor --limit 5"],
  run({ ws, values, words, ui }) {
    const text = words.join(" ")
    if (!/[\p{L}\p{N}]/u.test(text)) throw new InputError("Search for at least one letter or digit")
    const hits = search(ws, text, readLimit(values.limit))
    if (values.json) return ui.json(hits.map((hit) => hitJson(ws, hit)))
    if (hits.length === 0) return ui.line("Nothing found")

    const issueOf = (hit: SearchHit) => (hit.kind === "issue" ? ws.get("issues", hit.id) : undefined)
    const titleOf = (hit: SearchHit) =>
      issueOf(hit)?.title ?? ws.get("projects", hit.id)?.name ?? ws.get("documents", hit.id)!.title
    const [header, ...rows] = ui.table(hits, [
      { title: "", cell: (hit) => (hit.kind === "issue" ? STATUS_MARKS[categoryOf(ws, issueOf(hit)!)] : "") },
      {
        title: "Key",
        cell: (hit) => (hit.kind === "issue" ? [issueKey(ws, issueOf(hit)!), "cyan"] : [hit.kind, "dim"]),
      },
      { title: "Title", cell: titleOf, flex: true },
    ])
    ui.line(header)
    hits.forEach((hit, i) => {
      ui.line(rows[i])
      if (hit.passage.map((part) => part.text).join("") === titleOf(hit)) return
      const passage = hit.passage.map((part) => ui.paint(part.hit ? "bold" : "dim", clean(part.text)))
      ui.row(`   ${passage.join("")}`)
    })
  },
})
