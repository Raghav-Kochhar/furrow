// The activity of an issue: history, comment threads and the field for a new comment.

import type { ReactNode } from "react"
import {
  REACTIONS,
  addComment,
  deleteComment,
  editComment,
  resolveComment,
  toggleReaction,
} from "../../../core/actions/comments.ts"
import { issueKey } from "../../../core/model.ts"
import type { Comment, Issue } from "../../../core/schema.ts"
import { clamp, plural } from "../../../core/util.ts"
import { SizeProvider, useMemory, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import {
  CommentHead,
  CommentText,
  HistoryLine,
  INDENT,
  activityStream,
  shortName,
  type HistoryEntry,
} from "../../issues/activity.tsx"
import type { Command } from "../../keys.tsx"
import { avatarSeg } from "../../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../../kit/line.tsx"
import { Aside, Stop } from "../../kit/page.tsx"
import { Picker } from "../../kit/picker.tsx"
import { DraftEditor, draftKey } from "./draft.tsx"
import { Heading, UnsavedLine, discardCommand, neighbor, type IssuePage } from "./parts.tsx"

/** The stop with the field for a new comment, always the last one on the page. */
export const COMPOSER = "composer"
export const commentEditor = (issueId: string) => `comment.${issueId}`

/** Longer runs of history are folded into one line. */
const FOLD_AFTER = 4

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

interface PartProps {
  issue: Issue
  page: IssuePage
}

export function Stream({ issue, page }: PartProps) {
  const ws = useWorkspace()
  const { width } = useSize()
  const items = activityStream(ws, issue)
  const [unfolded, setUnfolded] = useMemory<ReadonlySet<string>>(`issue.${issue.id}.unfolded`, new Set())
  /** Moves the cursor along, so that what opened scrolls into view. */
  const toggle = (id: string, stop: string) => {
    setUnfolded((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
    page.goTo(stop)
  }
  const comments = items.flatMap((item) =>
    item.kind === "thread" ? [item.comment.id, ...item.replies.map(({ id }) => id)] : [],
  )
  return (
    <>
      <Heading title="Activity" />
      {items.map((item, i) => {
        const gap = i > 0 && <Line width={width} segs={[]} />
        if (item.kind === "history") {
          return (
            <box key={item.id} flexDirection="column" flexShrink={0}>
              {gap}
              <History
                id={item.id}
                entries={item.entries}
                first={i === 0}
                last={i === items.length - 1}
                open={unfolded.has(item.id)}
                onToggle={() => toggle(item.id, item.id)}
              />
            </box>
          )
        }
        return (
          <box key={item.id} flexDirection="column" flexShrink={0}>
            {gap}
            <Thread
              issue={issue}
              page={page}
              root={item.comment}
              replies={item.replies}
              open={unfolded.has(item.id)}
              onToggle={() => toggle(item.id, unfolded.has(item.id) ? foldStop(item.id) : item.id)}
              comments={comments}
            />
          </box>
        )
      })}
      <Line width={width} segs={[]} />
      <Composer issue={issue} page={page} />
    </>
  )
}

interface FoldProps {
  id: string
  open: boolean
  onToggle: () => void
  segs: Segs
  commands?: Command[]
  /** What it stands for, shown below it while it is open. */
  children?: ReactNode
}

/** One line that stands for more. */
function FoldLine({ id, open, onToggle, segs, commands = [], children }: FoldProps) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Stop
      id={id}
      commands={[
        {
          id: "issue.fold",
          title: open ? "Fold" : "Show all",
          keys: ["return"],
          hint: open ? "fold" : "show",
          group: "Issue page",
          run: onToggle,
        },
        ...commands,
      ]}
    >
      {(current) => (
        <>
          <Line
            width={width}
            bg={current ? theme.cursor : undefined}
            onClick={onToggle}
            segs={[{ text: open ? "▾" : "▸", width: INDENT, fg: current ? theme.accent : theme.faint }, ...segs]}
          />
          {open && children}
        </>
      )}
    </Stop>
  )
}

interface HistoryProps {
  id: string
  entries: HistoryEntry[]
  first: boolean
  last: boolean
  open: boolean
  onToggle: () => void
}

/** Changes without a comment in between. When there are many, only the creation and the latest news stay in sight. */
function History({ id, entries, first, last, open, onToggle }: HistoryProps) {
  const theme = useTheme()
  const { width } = useSize()
  const long = entries.length > FOLD_AFTER
  const from = long && first ? 1 : 0
  const to = long && last ? entries.length - 1 : entries.length
  const lines = (part: HistoryEntry[]) =>
    part.map((entry) => <HistoryLine key={entry.id} entry={entry} width={width} />)
  if (!long) return <Aside>{lines(entries)}</Aside>
  const folded = entries.slice(from, to)
  const names = [...new Set(folded.map((entry) => shortName(entry.actor)))]
  return (
    <>
      <Aside>{lines(entries.slice(0, from))}</Aside>
      <FoldLine
        id={id}
        open={open}
        onToggle={onToggle}
        segs={[
          { text: plural(folded.length, "change"), fg: theme.soft },
          { text: ` by ${names.join(", ")}`, grow: true, fg: theme.faint },
        ]}
      >
        {lines(folded)}
      </FoldLine>
      <Aside>{lines(entries.slice(to))}</Aside>
    </>
  )
}

interface ThreadProps extends PartProps {
  root: Comment
  replies: Comment[]
  /** A resolved thread is one line until it is opened. */
  open: boolean
  onToggle: () => void
  /** Every comment on the page, to find a place for the cursor after one is deleted. */
  comments: string[]
}

/** The line of a resolved thread. */
const foldStop = (rootId: string) => `resolved.${rootId}`

function Thread({ issue, page, root, replies, open, onToggle, comments }: ThreadProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const resolved = root.resolvedAt !== null
  const fold = foldStop(root.id)
  const author = ws.get("users", root.authorId)
  const resolveCommand: Command = {
    id: "comment.resolve",
    title: resolved ? "Reopen the thread" : "Resolve the thread",
    keys: ["shift+r"],
    hint: resolved ? "reopen" : "resolve",
    group: "Comment",
    run: () => {
      ui.perform(() => resolveComment(ws, root.id, !resolved))
      page.goTo(resolved ? root.id : fold)
    },
  }
  const shared = { page, root, comments, resolveCommand }
  const inner = { width: width - INDENT, height }
  return (
    <>
      {resolved && (
        <FoldLine
          id={fold}
          open={open}
          onToggle={onToggle}
          commands={[resolveCommand]}
          segs={[
            { text: "Resolved  ", fg: theme.ok },
            { text: `${author ? shortName(author) : "Someone"}: `, fg: theme.soft },
            { text: root.body.replace(/\s+/g, " "), grow: true, fg: theme.faint },
            replies.length > 0 && { text: `  ${plural(replies.length, "reply", "replies")} `, fg: theme.faint },
          ]}
        />
      )}
      {(!resolved || open) && (
        <>
          <CommentStop {...shared} comment={root} />
          <box flexDirection="column" flexShrink={0} paddingLeft={INDENT}>
            <SizeProvider value={inner}>
              {replies.map((reply) => (
                <box key={reply.id} flexDirection="column" flexShrink={0}>
                  <Line width={inner.width} segs={[]} />
                  <CommentStop {...shared} comment={reply} />
                </box>
              ))}
              <Reply issue={issue} page={page} root={root} />
            </SizeProvider>
          </box>
        </>
      )}
    </>
  )
}

const replyEditor = (rootId: string) => `reply.${rootId}`

interface CommentStopProps {
  comment: Comment
  root: Comment
  page: IssuePage
  comments: string[]
  resolveCommand: Command
}

function CommentStop({ comment, root, page, comments, resolveCommand }: CommentStopProps) {
  const { ws, ui } = useServices()
  const { width, height } = useSize()
  const editor = `edit.${comment.id}`
  const [draft, setDraft] = useMemory<string | undefined>(draftKey(editor), undefined)
  const author = ws.get("users", comment.authorId)
  const own = author?.id === ws.me.id
  const react = (emoji: string) => ui.perform(() => toggleReaction(ws, "comments", comment.id, emoji))
  const remove = () => {
    // The replies go away together with the first comment of a thread.
    const gone = new Set(
      ws
        .where("comments", "parentId", comment.id)
        .map(({ id }) => id)
        .concat(comment.id),
    )
    const next = neighbor(
      comments.filter((id) => id === comment.id || !gone.has(id)),
      comment.id,
      COMPOSER,
    )
    if (ui.perform(() => deleteComment(ws, comment.id))) page.goTo(next)
  }
  return (
    <Stop
      id={comment.id}
      commands={[
        {
          id: "comment.reply",
          title: "Reply",
          keys: ["return"],
          hint: "reply",
          group: "Comment",
          run: () => page.edit(replyEditor(root.id), replyEditor(root.id)),
        },
        {
          id: "comment.react",
          title: "React",
          keys: ["+"],
          hint: "react",
          group: "Comment",
          run: () => ui.open(<ReactionPicker comment={comment} onPick={react} />),
        },
        {
          id: "comment.edit",
          title: "Edit your comment",
          keys: ["e"],
          hint: "edit",
          group: "Comment",
          when: own,
          run: () => page.edit(editor, comment.id),
        },
        resolveCommand,
        {
          id: "comment.delete",
          title: "Delete your comment",
          keys: ["delete"],
          group: "Comment",
          when: own,
          run: remove,
        },
        {
          // Without this, the key would delete the whole issue.
          id: "comment.keep",
          title: "Delete the comment",
          keys: ["delete"],
          hidden: true,
          when: !own,
          run: () => ui.toast(`Only ${author ? shortName(author) : "its author"} can delete this comment`),
        },
        { ...discardCommand(() => setDraft(undefined)), when: draft !== undefined },
      ]}
    >
      <CommentHead comment={comment} width={width} />
      {page.editing === editor ? (
        <box paddingLeft={INDENT} flexShrink={0}>
          <DraftEditor
            id={editor}
            saved={comment.body}
            placeholder="Your comment"
            width={width - INDENT}
            height={editorHeight(height)}
            fileName="comment.md"
            onSave={(text) => ui.perform(() => editComment(ws, comment.id, text))}
            onClose={page.closeEditor}
          />
        </box>
      ) : (
        <CommentText comment={comment} width={width} onReact={react} />
      )}
      {draft !== undefined && page.editing !== editor && (
        <box paddingLeft={INDENT} flexShrink={0}>
          <UnsavedLine width={width - INDENT} keys="e" />
        </box>
      )}
    </Stop>
  )
}

const editorHeight = (pageHeight: number) => clamp(Math.floor(pageHeight / 4), 4, 8)

function ReactionPicker({ comment, onPick }: { comment: Comment; onPick: (emoji: string) => void }) {
  const { ws } = useServices()
  return (
    <Picker
      title="React"
      width={36}
      items={REACTIONS.map((emoji) => ({ id: emoji, name: REACTION_NAMES[emoji], icon: [{ text: emoji, width: 2 }] }))}
      checked={REACTIONS.filter((emoji) => comment.reactions[emoji]?.includes(ws.me.id))}
      onPick={onPick}
    />
  )
}

/** The field for a reply. It shows while the user writes and while there is unsent text. */
function Reply({ issue, page, root }: PartProps & { root: Comment }) {
  const { ws } = useServices()
  const { width } = useSize()
  const editor = replyEditor(root.id)
  const [draft] = useMemory<string | undefined>(draftKey(editor), undefined)
  if (page.editing !== editor && draft === undefined) return null
  const author = ws.get("users", root.authorId)
  return (
    <>
      <Line width={width} segs={[]} />
      <Writer
        issue={issue}
        page={page}
        editor={editor}
        stop={editor}
        parentId={root.id}
        title="Continue your reply"
        placeholder={`Reply to ${author ? shortName(author) : "the thread"}`}
      />
    </>
  )
}

function Composer({ issue, page }: PartProps) {
  return (
    <Writer
      issue={issue}
      page={page}
      editor={commentEditor(issue.id)}
      stop={COMPOSER}
      parentId={null}
      title="Write a comment"
      placeholder="Write a comment…"
    />
  )
}

interface WriterProps extends PartProps {
  editor: string
  stop: string
  parentId: string | null
  title: string
  placeholder: string
}

/** A field that sends a comment. While it is closed it shows the unsent text, if there is any. */
function Writer({ issue, page, editor, stop, parentId, title, placeholder }: WriterProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const [draft, setDraft] = useMemory<string | undefined>(draftKey(editor), undefined)
  const write = () => page.edit(editor, stop)
  const inner = width - INDENT
  const send = (body: string) => {
    let sent = ""
    const done = ui.perform(() => {
      sent = addComment(ws, { subject: "issue", subjectId: issue.id, body, parentId }).id
    })
    if (done) page.goTo(sent)
    return done
  }
  return (
    <Stop
      id={stop}
      commands={[
        { id: "comment.write", title, keys: ["return"], hint: "write", group: "Comment", run: write },
        { ...discardCommand(() => setDraft(undefined)), when: draft !== undefined },
      ]}
    >
      <box flexDirection="row" flexShrink={0}>
        <Line width={INDENT} segs={[avatarSeg(theme, ws.me)]} />
        <box flexDirection="column" flexShrink={0} width={inner}>
          {page.editing === editor ? (
            <DraftEditor
              id={editor}
              placeholder={placeholder}
              width={inner}
              height={editorHeight(height)}
              fileName={`${issueKey(ws, issue)}-comment.md`}
              onSave={send}
              onClose={page.closeEditor}
            />
          ) : draft === undefined ? (
            <Line
              width={inner}
              bg={theme.well}
              onClick={write}
              segs={[
                { text: ` ${placeholder}`, grow: true, fg: theme.faint },
                { text: "n ", fg: theme.faint },
              ]}
            />
          ) : (
            <>
              {wrapText(draft, inner - 2, 3).map((line, i) => (
                <Line
                  key={i}
                  width={inner}
                  bg={theme.well}
                  onClick={write}
                  segs={[{ text: ` ${line}`, fg: theme.soft }]}
                />
              ))}
              <UnsavedLine width={inner} />
            </>
          )}
        </box>
      </box>
    </Stop>
  )
}
