import type { Clock } from "@opentui/core"
import { plural } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { syncTeam, type RunGh } from "../github/sync.ts"
import type { UiStore } from "./state.ts"

const EVERY_MS = 5 * 60_000

/** Refreshes the linked pull requests of one team and says what changed. An error becomes a message. */
export async function syncPullRequests(ws: Workspace, ui: UiStore, teamId: string): Promise<void> {
  ui.toast("Reading pull requests…")
  try {
    const { checked, linked, changed } = await syncTeam(ws, teamId)
    const news = linked + changed === 0 ? "nothing new" : `${linked} linked, ${changed} updated`
    ui.toast(`Read ${plural(checked, "pull request")}: ${news}`)
  } catch (error) {
    ui.toast(error instanceof Error ? error.message : String(error), { tone: "danger" })
  }
}

/**
 * Keeps pull requests up to date in the background, for teams that have a repository. The sample workspace names
 * repositories that do not exist, so it stays offline.
 */
export function startPullRequestSync(ws: Workspace, ui: UiStore, clock: Clock, gh?: RunGh): () => void {
  let running = false
  let warned = false
  const run = async () => {
    if (running || ws.setting("sample", false)) return
    running = true
    let problem: string | null = null
    for (const team of ws.all("teams")) {
      if (!team.repo) continue
      try {
        await syncTeam(ws, team.id, gh)
      } catch (error) {
        problem ??= error instanceof Error ? error.message : String(error)
      }
    }
    // One message is enough while the network or the sign-in is missing.
    if (problem && !warned) ui.toast(problem, { tone: "danger" })
    warned = problem !== null
    running = false
  }
  void run()
  const timer = clock.setInterval(() => void run(), EVERY_MS)
  return () => clock.clearInterval(timer)
}
