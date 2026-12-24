import { updateTeam } from "../../../core/actions/organize.ts"
import type { Team } from "../../../core/schema.ts"
import { formatAge, plural } from "../../../core/util.ts"
import type { SyncResult, syncTeam } from "../../../github/sync.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { Line, wrapText, type Segs } from "../../kit/line.tsx"
import { useFrames } from "../../kit/motion.ts"
import { headingSegs } from "../../kit/screen.tsx"
import { RowList, START, switchSegs, useRows, type Hints, type Row } from "./rows.tsx"
import { sortedTeams, teamIcon } from "./teams.tsx"

/** How the latest sync of a team went. Kept in the workspace, so it is still there after a restart. */
interface Outcome {
  repo: string
  at: number
  ok: boolean
  text: string
}

const outcomeId = (team: Team) => `githubSync.${team.id}`

function describe({ checked, linked, changed }: SyncResult): string {
  if (checked === 0) return "The repository has no pull requests yet."
  const read = `Read ${plural(checked, "pull request")}`
  if (linked + changed === 0) return `${read}. Everything was up to date.`
  return `${read}, added ${plural(linked, "new link")} and refreshed ${plural(changed, "link")}.`
}

const NOTHING: ReadonlySet<string> = new Set()
const SPINNER = ["▰▱▱▱▱", "▱▰▱▱▱", "▱▱▰▱▱", "▱▱▱▰▱", "▱▱▱▱▰", "▱▱▱▰▱", "▱▱▰▱▱", "▱▰▱▱▱"]

export function GitHubSettings({ sync }: { sync: typeof syncTeam }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const [syncing, setSyncing] = useMemory("settings.github.syncing", NOTHING)
  const spinner = SPINNER[useFrames(8, syncing.size > 0) % SPINNER.length]!

  const outcomeOf = (team: Team) => {
    const outcome = ws.setting<Outcome | null>(outcomeId(team), null)
    return outcome?.repo === team.repo ? outcome : null
  }
  const age = (at: number) => {
    const text = formatAge(at, now)
    return text === "now" ? "just now" : `${text} ago`
  }
  const status = (team: Team): Segs => {
    if (syncing.has(team.id)) return [{ text: `${spinner} reading`, fg: theme.accent }]
    const outcome = outcomeOf(team)
    if (!outcome) return [{ text: team.repo ? "never synced" : "", fg: theme.faint }]
    return outcome.ok
      ? [
          { text: "✓", fg: theme.ok },
          { text: ` ${age(outcome.at)}`, fg: theme.soft },
        ]
      : [
          { text: "✗", fg: theme.danger },
          { text: ` failed ${age(outcome.at)}`, fg: theme.soft },
        ]
  }
  const linked = (team: Team) =>
    ws.all("links").filter((link) => link.kind === "pr" && ws.get("issues", link.issueId)?.teamId === team.id).length

  const repoWidth = Math.min(30, Math.max(13, ...ws.all("teams").map((team) => team.repo?.length ?? 0)) + 1)

  const rows: Row<Team>[] = [
    { kind: "heading", name: "Repositories", note: "Pull requests link to the issues they name" },
    ...sortedTeams(ws).map((team): Row<Team> => ({
      kind: "item",
      id: team.id,
      data: team,
      icon: [teamIcon(theme, team)],
      name: team.name,
      value: [
        team.repo
          ? { text: team.repo, width: repoWidth }
          : { text: "No repository", width: repoWidth, fg: theme.faint },
        { text: String(linked(team)), width: 3, align: "right" },
        { text: " linked  ", fg: theme.faint },
        ...status(team),
      ],
      hints: [["enter", "repository"], ...(team.repo ? ([["y", "sync"]] as Hints) : [])],
    })),
  ]
  const state = useRows(rows, useMemory("settings.github", START))
  const team = state.data!

  const edit = () =>
    ui.open(
      <Prompt
        title={`GitHub repository of ${team.name}`}
        initial={team.repo ?? ""}
        placeholder="owner/name"
        onSubmit={(repo) => ui.perform(() => updateTeam(ws, team.id, { repo: repo || null }))}
      />,
    )
  const start = async () => {
    if (syncing.has(team.id)) return
    setSyncing((ids) => new Set([...ids, team.id]))
    const finish = (ok: boolean, text: string) => {
      setSyncing((ids) => new Set([...ids].filter((id) => id !== team.id)))
      if (team.repo) ws.setSetting(outcomeId(team), { repo: team.repo, at: ws.now(), ok, text } satisfies Outcome)
      ui.toast(ok ? `${team.name} is in sync with GitHub` : `${team.name} could not be synced`, {
        tone: ok ? "plain" : "danger",
      })
    }
    try {
      finish(true, describe(await sync(ws, team.id)))
    } catch (error) {
      finish(false, (error as Error).message)
    }
  }
  useCommands(
    [
      {
        id: "github.repo",
        title: "Change the repository of the team",
        keys: ["return"],
        group: "GitHub",
        hint: "repository",
        run: edit,
      },
      {
        id: "github.sync",
        title: "Sync pull requests now",
        keys: ["y"],
        group: "GitHub",
        hint: "sync",
        when: team.repo !== null,
        run: () => void start(),
      },
      {
        id: "github.automation",
        title: team.repoAutomation ? "Stop moving issues with pull requests" : "Move issues with pull requests",
        keys: ["m"],
        group: "GitHub",
        hint: "automation",
        run: () => ui.perform(() => updateTeam(ws, team.id, { repoAutomation: !team.repoAutomation })),
      },
    ],
    { priority: 1 },
  )

  const outcome = outcomeOf(team)
  const text =
    outcome?.text ??
    (team.repo ? "Press y to read its pull requests." : "Without a repository there is nothing to sync.")
  const row = (name: string, segs: Segs): Segs => [
    { text: "   " },
    { text: name, width: LABEL_WIDTH, fg: theme.faint },
    ...segs,
  ]
  const words = wrapText(text, width - LABEL_WIDTH - 5, 4)
  const color = outcome && !outcome.ok ? theme.danger : theme.text
  const detail: Segs[] = [
    [],
    [{ text: " " }, ...headingSegs(theme, team.name)],
    row("Repository", [
      team.repo
        ? { text: `github.com/${team.repo}`, href: `https://github.com/${team.repo}` }
        : { text: "None", fg: theme.faint },
    ]),
    row("Linked", [{ text: plural(linked(team), "pull request") }]),
    row("Moves issues", [
      ...switchSegs(theme, team.repoAutomation),
      { text: "Opening starts an issue, merging completes it", fg: theme.faint, grow: true },
    ]),
    row("Last sync", status(team)),
    ...words.map((line) => row("", [{ text: line, fg: outcome ? color : theme.faint }])),
  ]
  const listHeight = Math.max(3, Math.min(rows.length, height - detail.length))
  return (
    <>
      <RowList rows={rows} state={state} height={listHeight} onOpen={edit} />
      {detail.map((segs, i) => (
        <Line key={i} width={width} segs={segs} />
      ))}
    </>
  )
}

const LABEL_WIDTH = 16
