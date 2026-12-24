import { cycleIssues, cycleName, cyclePhase, isOpen, teamCycles } from "../model.ts"
import type { Cycle, Team } from "../schema.ts"
import { addDays, dateMs, newId, toDate, weekStart } from "../util.ts"
import type { Workspace } from "../workspace.ts"
import { recordActivity } from "./events.ts"

/** How many cycles exist ahead of the current one. */
const UPCOMING = 3

function addCycle(ws: Workspace, team: Team, today: string): Cycle {
  const last = teamCycles(ws, team.id).at(-1)
  // A team without cycles, or one that comes back after a long pause, starts this week.
  const next = last ? addDays(last.endDate, 1) : weekStart(today)
  const startDate = next < weekStart(today) ? weekStart(today) : next
  return ws.insert("cycles", {
    id: newId("cyc"),
    teamId: team.id,
    number: (last?.number ?? 0) + 1,
    name: null,
    startDate,
    endDate: addDays(startDate, team.cycleWeeks * 7 - 1),
    completedAt: null,
  })
}

/**
 * Closes cycles that ended, moves their unfinished issues to the current cycle, and keeps upcoming cycles ready.
 * Runs at startup and at midnight.
 */
export function maintainCycles(ws: Workspace, now: number): void {
  const today = toDate(now)
  const teams = ws.all("teams").filter((team) => team.cycles)
  const stale = teams.some((team) => {
    const cycles = teamCycles(ws, team.id)
    const ended = cycles.some((cycle) => cycle.completedAt === null && cycle.endDate < today)
    const upcoming = cycles.filter((cycle) => cyclePhase(cycle, today) === "upcoming").length
    return ended || upcoming < UPCOMING || !cycles.some((cycle) => cyclePhase(cycle, today) === "current")
  })
  if (!stale) return
  ws.transact(
    "Rolled cycles over",
    () => {
      for (const team of teams) {
        while (teamCycles(ws, team.id).filter((cycle) => cyclePhase(cycle, today) === "upcoming").length < UPCOMING)
          addCycle(ws, team, today)
        const current = teamCycles(ws, team.id).find((cycle) => cyclePhase(cycle, today) === "current")
        // In a pause between two cycles the last one stays open, so that its work moves on when the next one begins.
        if (!current) continue
        for (const cycle of teamCycles(ws, team.id)) {
          if (cycle.completedAt !== null || cycle.endDate >= today) continue
          for (const issue of cycleIssues(ws, cycle.id)) {
            if (!isOpen(ws, issue)) continue
            ws.update("issues", issue.id, { cycleId: current.id })
            // The issue moved when the new cycle began, even if nobody opened the app that day.
            const movedAt = Math.max(issue.createdAt, dateMs(current.startDate))
            recordActivity(ws, "issue", issue.id, "cycleId", cycle.id, current.id, movedAt)
          }
          ws.update("cycles", cycle.id, { completedAt: now })
        }
      }
    },
    { undoable: false },
  )
}

export function updateCycle(
  ws: Workspace,
  id: string,
  patch: Partial<Pick<Cycle, "name" | "startDate" | "endDate">>,
): void {
  const cycle = ws.get("cycles", id)
  if (!cycle) throw new Error(`There is no cycle with id ${id}`)
  if ((patch.startDate ?? cycle.startDate) > (patch.endDate ?? cycle.endDate))
    throw new Error("A cycle cannot end before it starts")
  const { startDate, endDate } = { ...cycle, ...patch }
  const clash = teamCycles(ws, cycle.teamId).find(
    (other) => other.id !== id && other.startDate <= endDate && other.endDate >= startDate,
  )
  if (clash) throw new Error(`These dates overlap ${cycleName(clash)}`)
  ws.transact(`Edited ${cycleName(cycle)}`, () => ws.update("cycles", id, patch))
}
