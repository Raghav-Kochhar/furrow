// Links pull requests to issues. GitHub is only ever read, through the user's own "gh" command.

import { z } from "zod"
import { ensureAgent, linkPullRequest, type PullRequest } from "../core/actions/organize.ts"
import { mentionedIssues } from "../core/model.ts"
import type { LinkChecks, LinkReview } from "../core/schema.ts"
import type { Workspace } from "../core/workspace.ts"
import { browserCommand, runCommand } from "./command.ts"

export interface SyncResult {
  repo: string
  /** Pull requests that were read. */
  checked: number
  /** New links between a pull request and an issue. */
  linked: number
  /** Existing links that were out of date. */
  changed: number
}

/** A problem with GitHub or its command line. The message tells the user what to do. */
export class GitHubError extends Error {}

const TIMEOUT_SECONDS = 20
/** How many pull requests one sync lists, the newest first. */
const LISTED = 100

// GitHub reports two kinds of checks in one list: check runs (GitHub Actions and apps) and commit statuses.
const checkSchema = z.discriminatedUnion("__typename", [
  z.object({ __typename: z.literal("CheckRun"), conclusion: z.string() }),
  z.object({ __typename: z.literal("StatusContext"), state: z.string() }),
])

const pullRequestSchema = z.object({
  number: z.int(),
  title: z.string(),
  state: z.enum(["OPEN", "MERGED", "CLOSED"]),
  isDraft: z.boolean(),
  headRefName: z.string(),
  url: z.string(),
  body: z.string(),
  reviewDecision: z.string(),
  statusCheckRollup: z.array(checkSchema).nullable(),
})
type ListedPullRequest = z.infer<typeof pullRequestSchema>

const FIELDS = Object.keys(pullRequestSchema.shape).join(",")

/** Runs gh and returns what it printed. */
export type RunGh = (args: string[]) => Promise<string>
const runGh: RunGh = (args) => runCommand(["gh", ...args], TIMEOUT_SECONDS * 1000)

/**
 * Reads the newest pull requests of the team's repository and links them to the issues they name. Older ones are read
 * one by one, as long as they are linked and open.
 */
export async function syncTeam(ws: Workspace, teamId: string, run = runGh): Promise<SyncResult> {
  const { name, repo } = ws.get("teams", teamId)!
  if (!repo) throw new GitHubError(`${name} has no repository. Set one for the team first, such as "owner/name"`)
  if (!/^\w[\w-]*\/[\w.-]+$/.test(repo))
    throw new GitHubError(`"${repo}" is not a repository. Set one for ${name} that looks like "owner/name"`)

  const read = <T>(schema: z.ZodType<T>, ...args: string[]) =>
    run([...args, "--repo", repo, "--json", FIELDS]).then(
      (output) => parse(schema, output),
      (error) => {
        throw explain(error, repo)
      },
    )
  const newest = await read(z.array(pullRequestSchema), "pr", "list", "--state", "all", "--limit", String(LISTED))
  const listed = new Set(newest.map((item) => item.number))
  const older = ws
    .where("links", "repo", repo)
    .filter((link) => (link.state === "open" || link.state === "draft") && !listed.has(link.number!))
    .map((link) => link.number!)
  // Fewer than the limit means that GitHub listed all there are.
  const missing = newest.length < LISTED ? [] : [...new Set(older)]
  const others = await Promise.all(missing.map((number) => read(pullRequestSchema, "pr", "view", String(number))))
  // Nothing below may await: the app shares this workspace, and its own changes must not count as GitHub's.
  return save(ws, repo, [...newest, ...others])
}

export async function openInBrowser(url: string): Promise<void> {
  const command = browserCommand(url, process.platform)
  if (!command) throw new GitHubError(`"${url}" is not a web address. It must start with http:// or https://`)
  try {
    Bun.spawn(command, { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref()
  } catch {
    throw new GitHubError(`No browser could be started. Open this address yourself: ${url}`)
  }
}

function save(ws: Workspace, repo: string, listed: ListedPullRequest[]): SyncResult {
  const result: SyncResult = { repo, checked: listed.length, linked: 0, changed: 0 }
  const actorId = ws.actorId
  try {
    ws.transact(
      `Synced pull requests from ${repo}`,
      () => {
        // Oldest first, so the history of an issue reads in order.
        for (const item of listed.toSorted((a, b) => a.number - b.number)) {
          const linkOf = (issueId: string) =>
            ws
              .where("links", "issueId", issueId)
              .find((link) => link.kind === "pr" && link.repo === repo && link.number === item.number)
          const linkedIds = ws
            .where("links", "repo", repo)
            .filter((link) => link.kind === "pr" && link.number === item.number)
            .map((link) => link.issueId)
          for (const issueId of new Set([...linkedIds, ...namedIssues(ws, item)])) {
            if (ws.get("issues", issueId)?.deletedAt !== null) continue
            ws.actorId = ensureAgent(ws, "GitHub").id
            const before = linkOf(issueId)
            linkPullRequest(ws, issueId, toPullRequest(repo, item))
            const after = linkOf(issueId)
            // A pull request that the user unlinked stays unlinked.
            if (after && !before) result.linked++
            else if (after !== before) result.changed++
          }
        }
      },
      { undoable: false },
    )
  } finally {
    ws.actorId = actorId
  }
  return result
}

const KEY = String.raw`[a-z][a-z0-9]*-\d+(?![a-z0-9])`
/** "Fixes NAV-1", "part of: NAV-1" and lists such as "closes NAV-1, NAV-2 and NAV-3". */
const LINKING = new RegExp(
  String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|refs?)(?::[ \t]*|[ \t]+)` +
    String.raw`(${KEY}(?:(?:,[ \t]*(?:and[ \t]+)?|[ \t]+and[ \t]+)${KEY})*)`,
  "gi",
)

/** Issues that a pull request is about. Bodies also mention unrelated issues, so there a key needs a linking word. */
function namedIssues(ws: Workspace, item: ListedPullRequest): string[] {
  const linked = [...item.body.matchAll(LINKING)].map((match) => match[1]!)
  return mentionedIssues(ws, [item.headRefName, item.title, ...linked].join("\n")).map((issue) => issue.id)
}

function toPullRequest(repo: string, item: ListedPullRequest): PullRequest {
  const reviews: Record<string, LinkReview> = {
    APPROVED: "approved",
    CHANGES_REQUESTED: "changes",
    REVIEW_REQUIRED: "required",
  }
  return {
    url: item.url,
    title: item.title,
    repo,
    number: item.number,
    branch: item.headRefName,
    state: item.state === "MERGED" ? "merged" : item.state === "CLOSED" ? "closed" : item.isDraft ? "draft" : "open",
    checks: summarizeChecks(item.statusCheckRollup ?? []),
    review: reviews[item.reviewDecision] ?? null,
  }
}

const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"]
const FAILED = ["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]

/** One failure decides the result, even while other checks are still running. */
function summarizeChecks(checks: z.infer<typeof checkSchema>[]): LinkChecks | null {
  if (checks.length === 0) return null
  // A check run that has not finished has an empty conclusion, so it counts as neither passed nor failed.
  const results = checks.map((check) => (check.__typename === "CheckRun" ? check.conclusion : check.state))
  if (results.some((result) => FAILED.includes(result))) return "failing"
  return results.every((result) => PASSED.includes(result)) ? "passing" : "pending"
}

function parse<T>(schema: z.ZodType<T>, output: string): T {
  try {
    return schema.parse(JSON.parse(output))
  } catch {
    throw new GitHubError("The answer from gh could not be read. Update gh to its latest version")
  }
}

/** Turns a failed run of gh into a message that says what to do. */
function explain(error: unknown, repo: string): GitHubError {
  const { name, message, code } = error as Error & { code?: string }
  if (code === "ENOENT")
    return new GitHubError(
      'GitHub\'s command line is missing. Install it from https://cli.github.com, then run "gh auth login"',
    )
  if (name === "TimeoutError")
    return new GitHubError(
      `GitHub did not answer within ${TIMEOUT_SECONDS} seconds. Check your connection and try again`,
    )
  if (/gh auth login|HTTP 401/i.test(message))
    return new GitHubError('You are not signed in to GitHub. Run "gh auth login" and try again')
  if (/could not resolve to a repository|HTTP 404/i.test(message))
    return new GitHubError(`${repo} does not exist or you have no access to it. Check the name and your GitHub account`)
  if (
    /error connecting to|dial tcp|no such host|i\/o timeout|handshake timeout|connection re(set|fused)/i.test(message)
  )
    return new GitHubError("GitHub cannot be reached. Check your internet connection and try again")
  return new GitHubError(`GitHub could not be read: ${message.split("\n")[0]}`)
}
