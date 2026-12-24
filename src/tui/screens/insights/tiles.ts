import { cycleTimes, percentiles } from "../../../core/insights.ts"
import type { FilterRule, Issue } from "../../../core/schema.ts"
import { DAY, addDays, dateMs, toDate } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import type { TileData } from "../../charts/tile.tsx"

const WEEKS = 8

export interface InsightTile extends TileData {
  /** Finds the same issues in a team's list. */
  rules: FilterRule[]
}

/** The headline numbers of a set of issues, each as it was at the same hour of the last weeks. */
export function insightTiles(ws: Workspace, issues: readonly Issue[], now: number): InsightTile[] {
  const bugs = ws.all("labels").filter((label) => label.name.toLowerCase() === "bug")
  const isBug = (issue: Issue) => bugs.some((label) => issue.labelIds.includes(label.id))
  const openAt = (time: number) =>
    issues.filter((issue) => issue.createdAt <= time && !((issue.completedAt ?? issue.canceledAt ?? Infinity) <= time))
  const open: FilterRule = { field: "category", op: "is", values: ["backlog", "unstarted", "started"] }

  const tile = (
    label: string,
    moreIsBetter: boolean,
    rules: FilterRule[],
    valueAt: (time: number) => number,
  ): InsightTile => {
    const trend = Array.from({ length: WEEKS }, (_, i) => valueAt(now - (WEEKS - 1 - i) * 7 * DAY))
    const value = trend.at(-1)!
    return { label, value, change: value - trend.at(-2)!, moreIsBetter, trend, rules }
  }
  return [
    tile("Done in 7 days", true, [{ field: "completed", op: "after", values: ["7d"] }], (time) => {
      const since = dateMs(addDays(toDate(time), -6))
      return issues.filter(({ completedAt }) => completedAt !== null && completedAt >= since && completedAt <= time)
        .length
    }),
    tile(
      "Days to finish",
      false,
      [{ field: "completed", op: "after", values: ["30d"] }],
      (time) => percentiles(cycleTimes(ws, issues, time, 30).map((entry) => entry.days))?.p50 ?? 0,
    ),
    // Without such a label there is nothing to count.
    ...(bugs.length > 0
      ? [
          tile(
            "Open bugs",
            false,
            [open, { field: "label", op: "is", values: bugs.map((label) => label.id) }],
            (time) => openAt(time).filter(isBug).length,
          ),
        ]
      : []),
    tile(
      "Overdue",
      false,
      [open, { field: "due", op: "before", values: ["today"] }],
      (time) => openAt(time).filter(({ dueDate }) => dueDate !== null && dueDate < toDate(time)).length,
    ),
  ]
}
