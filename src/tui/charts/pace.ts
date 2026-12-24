import type { CycleBurnup } from "../../core/insights.ts"
import { cyclePhase } from "../../core/model.ts"
import type { Cycle } from "../../core/schema.ts"
import { daysBetween, formatDate } from "../../core/util.ts"
import type { Theme } from "../theme/themes.ts"
import { formatValue } from "./plot.ts"
import { weekday } from "./parts.tsx"

export interface Pace {
  tone: "ok" | "warn" | "danger" | "plain"
  text: string
}

/** How far behind the projection may be before a cycle counts as badly off course. */
const CLOSE = 0.8

/** Says in one sentence whether a cycle will finish what it holds: "At this pace 38 of 44 points by Sunday". */
export function cyclePace(cycle: Cycle, data: CycleBurnup, today: string): Pace {
  const last = data.scope.findLastIndex((value) => value !== null)
  const scope = data.scope[last] ?? 0
  const done = data.done[last] ?? 0
  const phase = cyclePhase(cycle, today)
  if (phase === "upcoming") {
    const days = daysBetween(today, cycle.startDate)
    return { tone: "plain", text: days === 1 ? "Starts tomorrow" : `Starts in ${days} days` }
  }
  if (scope === 0) return { tone: "plain", text: phase === "past" ? "Nothing was planned" : "Nothing planned yet" }
  const all = `${formatValue(scope)} ${scope === 1 ? "point" : "points"}`
  if (done >= scope) return { tone: "ok", text: `All ${all} are done` }
  const share = `${formatValue(done)} of ${all}`
  if (phase === "past") return { tone: "plain", text: `Finished with ${share} done` }
  if (data.projected === null) return { tone: "plain", text: `Too early to tell, ${share} done` }

  const left = daysBetween(today, cycle.endDate)
  const by =
    left === 0
      ? "by tonight"
      : left === 1
        ? "by tomorrow"
        : `by ${left < 7 ? weekday(cycle.endDate, "long") : formatDate(cycle.endDate, today)}`
  const projected = Math.round(data.projected)
  if (projected >= scope) return { tone: "ok", text: `On course for all ${all} ${by}` }
  return {
    tone: projected >= scope * CLOSE ? "warn" : "danger",
    text: `At this pace ${formatValue(projected)} of ${all} ${by}`,
  }
}

/** The mark and color of a pace. The shape says the same as the color. */
export function paceMark(theme: Theme, tone: Pace["tone"]): { text: string; fg: string } {
  return {
    ok: { text: "▲", fg: theme.ok },
    warn: { text: "◆", fg: theme.warn },
    danger: { text: "▼", fg: theme.danger },
    plain: { text: "·", fg: theme.faint },
  }[tone]
}
