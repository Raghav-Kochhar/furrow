// What a comment and a status update have in common: an author, an age, reactions, and commands for the author only.

import { REACTIONS, toggleReaction } from "../../core/actions/comments.ts"
import type { Comment, Update, User } from "../../core/schema.ts"
import { formatAge } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useNow, useServices, useTheme } from "../context.tsx"
import type { Command } from "../keys.tsx"
import { avatarSeg } from "../kit/glyphs.ts"
import { Line, type Seg, type Segs } from "../kit/line.tsx"
import { Markdown } from "../kit/markdown.tsx"
import { Picker } from "../kit/picker.tsx"
import type { Theme } from "../theme/themes.ts"

type Entry = Comment | Update

/** Cells for the avatar and the space after it. Texts below a name start here. */
export const INDENT = 3

/** First names are enough between people who work together. Agents keep their whole name. */
export function shortName(user: User | undefined): string {
  if (!user) return "Someone"
  return user.kind === "agent" ? user.name : user.name.split(" ")[0]!
}

/** Who wrote it, and when. */
export function authorSegs(ws: Workspace, theme: Theme, entry: Entry, now: number): Segs {
  const author = ws.get("users", entry.authorId)
  return [
    avatarSeg(theme, author),
    { text: ` ${author?.name ?? "Someone who left"}`, bold: true },
    author?.kind === "agent" && { text: "  agent", fg: theme.faint },
    { text: `  ${formatAge(entry.createdAt, now)}`, fg: theme.faint },
    entry.editedAt !== null && { text: "  edited", fg: theme.faint, drop: 1 },
  ]
}

export function CommentHead({ comment, width }: { comment: Comment; width: number }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  return <Line width={width} segs={authorSegs(ws, theme, comment, now)} />
}

/** The text of a comment and its reactions, lined up with the name above it. */
export function CommentText({ comment, width }: { comment: Comment; width: number }) {
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={INDENT}>
      <Markdown text={comment.body} width={width - INDENT} />
      <Reactions entry={comment} width={width - INDENT} />
    </box>
  )
}

const REACTION_NAMES: Record<(typeof REACTIONS)[number], string> = {
  "👍": "Thumbs up",
  "🎉": "Celebrate",
  "❤️": "Heart",
  "👀": "Looking into it",
  "🚀": "Ship it",
  "😄": "Laugh",
  "🤔": "Not sure",
  "👎": "Thumbs down",
}

const tableOf = (entry: Entry) => ("health" in entry ? "updates" : "comments")

/** The reactions with their counts. A click adds or removes the user's own. */
export function Reactions({ entry, width }: { entry: Entry; width: number }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const reactions = Object.entries(entry.reactions)
  if (reactions.length === 0) return null
  return (
    <Line
      width={width}
      segs={reactions.flatMap(([emoji, users]): Seg[] => {
        const mine = users.includes(ws.me.id)
        return [
          {
            text: ` ${emoji} ${users.length} `,
            fg: mine ? theme.accent : theme.soft,
            bg: mine ? theme.marked : theme.raised,
            bold: mine,
            onClick: () => ui.perform(() => toggleReaction(ws, tableOf(entry), entry.id, emoji)),
          },
          { text: " " },
        ]
      })}
    />
  )
}

function ReactionPicker({ entry }: { entry: Entry }) {
  const { ws, ui } = useServices()
  return (
    <Picker
      title="React"
      width={36}
      items={REACTIONS.map((emoji) => ({ id: emoji, name: REACTION_NAMES[emoji], icon: [{ text: emoji, width: 2 }] }))}
      checked={REACTIONS.filter((emoji) => entry.reactions[emoji]?.includes(ws.me.id))}
      onPick={(emoji) => ui.perform(() => toggleReaction(ws, tableOf(entry), entry.id, emoji))}
    />
  )
}

/** Reacting, editing and deleting. Everyone can react, and only the author can do the rest. */
export function useEntryCommands(entry: Entry, onEdit: () => void, onDelete: () => void): Command[] {
  const { ws, ui } = useServices()
  const noun = "health" in entry ? "update" : "comment"
  const group = "health" in entry ? "Update" : "Comment"
  const mine = entry.authorId === ws.me.id
  // Without this answer, the keys would edit or delete the issue or document that the entry belongs to.
  const refuse = () => {
    const author = ws.get("users", entry.authorId)?.name ?? "its author"
    ui.toast(`Only ${author} can change this ${noun}`)
  }
  return [
    {
      id: "entry.react",
      title: "React",
      keys: ["+"],
      hint: "react",
      group,
      run: () => ui.open(<ReactionPicker entry={entry} />),
    },
    {
      id: "entry.edit",
      title: `Edit the ${noun}`,
      keys: ["e"],
      hint: mine ? "edit" : undefined,
      group,
      hidden: !mine,
      run: mine ? onEdit : refuse,
    },
    {
      id: "entry.delete",
      title: `Delete the ${noun}`,
      keys: ["delete"],
      group,
      hidden: !mine,
      run: mine ? onDelete : refuse,
    },
  ]
}
