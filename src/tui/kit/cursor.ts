import { useEffect } from "react"
import { clamp } from "../../core/util.ts"
import { useSize } from "../context.tsx"
import { useCommands } from "../keys.tsx"

/** The id of the row with the cursor, and the rows it stood among, for when its own row is gone. */
export interface Cursor {
  id: string
  order: readonly string[]
}
export const START: Cursor = { id: "", order: [] }
export type CursorState = readonly [Cursor, (cursor: Cursor) => void]

interface CursorOptions {
  /** A text field keeps the keyboard, so only keys that neither type nor edit text move the cursor. */
  typing?: boolean
  /** The rows that the keys move between, for a board with columns. */
  lane?: (id: string) => readonly string[]
}

/**
 * The cursor of a list of rows with ids, and the keys that move it. `state` is `useMemory("views.cursor", START)`.
 * When the row with the cursor disappears, the cursor goes to the nearest one that is left, also when that happened
 * while the user was on another screen.
 */
export function useCursor(
  ids: readonly string[],
  [{ id: kept, order }, setCursor]: CursorState,
  { typing = false, lane = () => ids }: CursorOptions = {},
) {
  const { height } = useSize()
  const index = ids.includes(kept) ? ids.indexOf(kept) : nearest(ids, kept, order)
  const id = ids[index]
  const point = (next: string) => setCursor({ id: next, order: ids })
  useEffect(() => {
    const same = id === kept && ids.length === order.length && ids.every((entry, i) => entry === order[i])
    if (id !== undefined && !same) point(id)
  })

  const rows = id === undefined ? [] : lane(id)
  const at = rows.indexOf(id!)
  const go = (to: number) => {
    const next = rows[clamp(to, 0, rows.length - 1)]
    if (next !== undefined) point(next)
  }
  const page = Math.max(1, Math.floor(height / 3))
  const command = (name: string, title: string, keys: string[], to: number) => ({
    id: `cursor.${name}`,
    title,
    keys,
    hidden: true,
    when: ids.length > 1,
    run: () => go(to),
  })
  useCommands(
    [
      { ...command("down", "Down", typing ? ["down", "ctrl+n"] : ["j", "down"], at + 1), hint: "move" },
      command("up", "Up", typing ? ["up", "ctrl+p"] : ["k", "up"], at - 1),
      command("page-down", "Half a page down", typing ? ["pagedown"] : ["ctrl+d", "pagedown"], at + page),
      command("page-up", "Half a page up", typing ? ["pageup"] : ["ctrl+u", "pageup"], at - page),
      command("top", "First", typing ? [] : ["home", "g g"], 0),
      command("bottom", "Last", typing ? [] : ["end", "shift+g"], Infinity),
    ],
    { typing, priority: 1 },
  )
  return { index, id, point, move: (by: number) => go(at + by) }
}

/** The row after the lost one that is still there, or else the one before it. */
function nearest(ids: readonly string[], lost: string, order: readonly string[]): number {
  if (ids.length === 0) return -1
  const at = order.indexOf(lost)
  const left = new Set(ids)
  const near = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at)).toReversed()].find((id) => left.has(id))
  return near === undefined ? 0 : ids.indexOf(near)
}
