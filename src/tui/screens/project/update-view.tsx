import { toggleReaction } from "../../../core/actions/comments.ts"
import type { Comment, Update } from "../../../core/schema.ts"
import { formatAge } from "../../../core/util.ts"
import { useNow, useServices, useTheme } from "../../context.tsx"
import { avatarSeg, healthSegs } from "../../kit/glyphs.ts"
import { Line } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"

/** The width at which prose is still easy to read. */
export const PROSE_WIDTH = 100

/** A status update: health, author and age in one row, then the text and the reactions. */
export function UpdateView({ update, width }: { update: Update; width: number }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const author = ws.get("users", update.authorId)
  return (
    <>
      <Line
        width={width}
        segs={[
          ...healthSegs(theme, update.health).map((seg) => ({ ...seg, bold: true })),
          { text: "   " },
          avatarSeg(theme, author),
          { text: ` ${author?.name ?? "Someone"}`, fg: theme.soft },
          { text: `  ${formatAge(update.createdAt, now)}${update.editedAt ? ", edited" : ""}`, fg: theme.faint },
        ]}
      />
      <Markdown text={update.body} width={Math.min(width, PROSE_WIDTH)} />
      <Reactions table="updates" row={update} width={width} />
    </>
  )
}

/** The reactions on an update or a comment. A click adds or removes the user's own. */
export function Reactions({
  table,
  row,
  width,
}: {
  table: "updates" | "comments"
  row: Update | Comment
  width: number
}) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const entries = Object.entries(row.reactions)
  if (entries.length === 0) return null
  return (
    <Line
      width={width}
      segs={entries.flatMap(([emoji, users]) => {
        const mine = users.includes(ws.me.id)
        const onClick = () => ui.perform(() => toggleReaction(ws, table, row.id, emoji))
        return [
          { text: ` ${emoji} ${users.length} `, bg: theme.raised, fg: mine ? theme.accent : theme.soft, onClick },
          { text: " " },
        ]
      })}
    />
  )
}
