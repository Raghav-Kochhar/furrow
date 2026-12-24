import {
  REACTIONS,
  addComment,
  deleteComment,
  editComment,
  resolveComment,
  toggleReaction,
} from "../../../core/actions/comments.ts"
import type { Comment } from "../../../core/schema.ts"
import { formatAge, plural } from "../../../core/util.ts"
import { useNow, useServices, useSize, useTheme } from "../../context.tsx"
import type { Command } from "../../keys.tsx"
import { MarkdownEditor } from "../../kit/editor.tsx"
import { avatarSeg } from "../../kit/glyphs.ts"
import { Line, type Segs } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { Aside, Stop } from "../../kit/page.tsx"
import { Picker } from "../../kit/picker.tsx"
import { plainText } from "./text.ts"

/** The comment that is being written: a new one, a reply to a thread, or new text for an existing one. */
export type Writing = { kind: "new" } | { kind: "reply" | "edit"; commentId: string } | null

/** The part of the page that holds the comment editor. */
export const WRITING_STOP = "writing"

interface CommentsProps {
  documentId: string
  writing: Writing
  onWrite: (writing: Writing) => void
  /** Closes the editor. `addedId` is the comment that was just added, or "". */
  onDone: (addedId: string) => void
  /** Moves the cursor to a comment, or to the end of the text without one. */
  onPoint: (commentId: string | undefined) => void
}

/** The threads under a document, oldest first. */
export function DocumentComments({ documentId, writing, onWrite, onDone, onPoint }: CommentsProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width } = useSize()
  const all = ws.where("comments", "subjectId", documentId).toSorted((a, b) => a.createdAt - b.createdAt)
  const threads = all.filter((comment) => comment.parentId === null)
  const repliesTo = (thread: Comment) => all.filter((comment) => comment.parentId === thread.id)
  /** Keeps the cursor among the comments when the one under it goes away. */
  const leave = (gone: Comment) => {
    const order = threads.flatMap((thread) => [thread, ...repliesTo(thread)])
    const stays = (comment: Comment) => comment.id !== gone.id && comment.parentId !== gone.id
    onPoint((order.slice(0, order.indexOf(gone)).findLast(stays) ?? order.find(stays))?.id)
  }
  const editor = (save: (text: string) => Comment | void, initial = "", placeholder = "Write a comment") => (
    <Stop key={WRITING_STOP} id={WRITING_STOP}>
      <Editor
        initial={initial}
        placeholder={placeholder}
        onCancel={() => onDone("")}
        onSave={(text) => {
          let addedId = ""
          const saved = ui.perform(() => {
            addedId = save(text)?.id ?? ""
          })
          if (saved) onDone(addedId)
          return saved
        }}
      />
    </Stop>
  )
  const show = (comment: Comment, thread: Comment) =>
    writing?.kind === "edit" && writing.commentId === comment.id ? (
      editor((text) => editComment(ws, comment.id, text), comment.body)
    ) : (
      <CommentStop
        key={comment.id}
        comment={comment}
        thread={thread}
        onWrite={onWrite}
        onPoint={onPoint}
        onLeave={leave}
      />
    )
  return (
    <>
      <Aside>
        <Line width={width} segs={[]} />
        <Line
          width={width}
          segs={[
            { text: all.length > 0 ? `${plural(all.length, "comment")} ` : "Comments ", bold: true },
            { text: "─", grow: true, fill: true, fg: theme.line },
            { text: " n", fg: theme.accent, bold: true, onClick: () => onWrite({ kind: "new" }) },
            { text: " write one", fg: theme.faint, onClick: () => onWrite({ kind: "new" }) },
          ]}
        />
      </Aside>
      {threads.map((thread) => (
        <box key={thread.id} flexDirection="column" flexShrink={0}>
          <Line width={width} segs={[]} />
          {show(thread, thread)}
          {thread.resolvedAt === null && repliesTo(thread).map((reply) => show(reply, thread))}
          {writing?.kind === "reply" &&
            writing.commentId === thread.id &&
            editor(
              (body) => addComment(ws, { subject: "document", subjectId: documentId, parentId: thread.id, body }),
              "",
              "Write a reply",
            )}
        </box>
      ))}
      <Line width={width} segs={[]} />
      {writing?.kind === "new" &&
        editor((body) => addComment(ws, { subject: "document", subjectId: documentId, body }))}
    </>
  )
}

function Editor(props: {
  initial: string
  placeholder: string
  onSave: (text: string) => boolean
  onCancel: () => void
}) {
  const { width } = useSize()
  return <MarkdownEditor {...props} width={width} height={5} fileName="comment.md" />
}

interface CommentStopProps {
  comment: Comment
  /** The comment that starts the thread. The same as `comment` unless it is a reply. */
  thread: Comment
  onWrite: (writing: Writing) => void
  onPoint: (commentId: string) => void
  /** Runs before the comment is deleted. */
  onLeave: (comment: Comment) => void
}

const REPLY_INDENT = 3

function CommentStop({ comment, thread, onWrite, onPoint, onLeave }: CommentStopProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const size = useSize()
  const mine = comment.authorId === ws.me.id
  const resolved = thread.resolvedAt !== null
  const indent = comment === thread ? 0 : REPLY_INDENT
  const width = size.width - indent
  const author = ws.get("users", comment.authorId)
  const replies = ws.where("comments", "parentId", thread.id).length
  const react = (emoji: string) => ui.perform(() => toggleReaction(ws, "comments", comment.id, emoji))
  const resolve = () => {
    // Replies of a resolved thread are hidden.
    onPoint(thread.id)
    ui.perform(() => resolveComment(ws, thread.id, !resolved))
  }
  const group = "Comment"
  const commands: Command[] = [
    {
      id: "comment.reply",
      title: "Reply",
      keys: ["return", "r"],
      hint: "reply",
      group,
      when: !resolved,
      run: () => onWrite({ kind: "reply", commentId: thread.id }),
    },
    {
      id: "comment.reopen",
      title: "Reopen the thread",
      keys: ["return"],
      hint: "reopen",
      group,
      when: resolved,
      run: resolve,
    },
    {
      id: "comment.edit",
      title: "Edit the comment",
      keys: ["e"],
      hint: "edit",
      group,
      when: mine,
      run: () => onWrite({ kind: "edit", commentId: comment.id }),
    },
    {
      id: "comment.resolve",
      title: resolved ? "Reopen the thread" : "Resolve the thread",
      keys: ["shift+r"],
      hint: resolved ? undefined : "resolve",
      group,
      run: resolve,
    },
    {
      id: "comment.react",
      title: "React",
      keys: ["+"],
      hint: "react",
      group,
      run: () => ui.open(<ReactionPicker current={comment} onPick={react} />),
    },
    {
      id: "comment.delete",
      title: "Delete the comment",
      keys: ["delete"],
      group,
      when: mine,
      run: () => {
        onLeave(comment)
        ui.perform(() => deleteComment(ws, comment.id))
      },
    },
  ]
  const heading: Segs = [
    avatarSeg(theme, author),
    { text: ` ${author?.name ?? "Someone"}`, bold: true },
    { text: `  ${formatAge(comment.createdAt, now)}`, fg: theme.faint },
    comment.editedAt !== null && { text: " · edited", fg: theme.faint },
  ]
  const reactions = Object.entries(comment.reactions)
  return (
    <Stop id={comment.id} commands={commands}>
      <box flexDirection="column" flexShrink={0} paddingLeft={indent}>
        {resolved ? (
          <Line
            width={width}
            segs={[
              ...heading,
              { text: `  ${plainText(comment.body)}`, grow: true, fg: theme.faint },
              replies > 0 && { text: `  ${plural(replies, "reply", "replies")}`, fg: theme.faint },
              { text: "  ✓ resolved", fg: theme.ok },
            ]}
          />
        ) : (
          <>
            <Line width={width} segs={heading} />
            <Markdown text={comment.body} width={width} />
            {reactions.length > 0 && (
              <Line
                width={width}
                segs={reactions.flatMap(([emoji, users]): Segs => [
                  {
                    text: ` ${emoji} ${users.length} `,
                    bg: users.includes(ws.me.id) ? theme.marked : theme.line,
                    fg: theme.soft,
                    onClick: () => react(emoji),
                  },
                  { text: " " },
                ])}
              />
            )}
          </>
        )}
      </box>
    </Stop>
  )
}

const REACTION_NAMES: Record<(typeof REACTIONS)[number], string> = {
  "👍": "Agree",
  "🎉": "Celebrate",
  "❤️": "Love it",
  "👀": "Looking at it",
  "🚀": "Ship it",
  "😄": "Funny",
  "🤔": "Not sure",
  "👎": "Disagree",
}

function ReactionPicker({ current, onPick }: { current: Comment; onPick: (emoji: string) => void }) {
  const { ws } = useServices()
  return (
    <Picker
      title="React"
      width={36}
      items={REACTIONS.map((emoji) => ({ id: emoji, name: REACTION_NAMES[emoji], icon: [{ text: emoji, width: 2 }] }))}
      checked={REACTIONS.filter((emoji) => current.reactions[emoji]?.includes(ws.me.id))}
      onPick={onPick}
    />
  )
}
