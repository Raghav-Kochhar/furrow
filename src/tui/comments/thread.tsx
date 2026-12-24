// Comments as parts of a Page, the same under an issue, a document and a status update.

import type { ReactNode } from "react"
import { addComment, deleteComment, editComment, resolveComment } from "../../core/actions/comments.ts"
import type { Comment, SubjectType } from "../../core/schema.ts"
import { clamp, plural } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { SizeProvider, useMemory, useServices, useSize, useTheme } from "../context.tsx"
import type { Command } from "../keys.tsx"
import { MarkdownEditor, UnsavedLine, UnsavedText, draftOf, useDraft, type PageEditor } from "../kit/editor.tsx"
import { avatarSeg } from "../kit/glyphs.ts"
import { Line, type Segs } from "../kit/line.tsx"
import { Stop } from "../kit/page.tsx"
import { CommentHead, CommentText, INDENT, shortName, useEntryCommands } from "./entry.tsx"

export interface CommentThread {
  root: Comment
  replies: Comment[]
}

/** The threads under an issue, a document or an update. Both threads and replies start with the oldest. */
export function threadsOf(ws: Workspace, subjectId: string): CommentThread[] {
  const comments = ws.where("comments", "subjectId", subjectId).toSorted((a, b) => a.createdAt - b.createdAt)
  return comments
    .filter((comment) => comment.parentId === null)
    .map((root) => ({ root, replies: comments.filter((comment) => comment.parentId === root.id) }))
}

interface FoldLineProps {
  id: string
  open: boolean
  onToggle: () => void
  segs: Segs
  commands?: Command[]
  /** What it stands for, shown below it while it is open. */
  children?: ReactNode
}

/** One line that stands for more. */
export function FoldLine({ id, open, onToggle, segs, commands = [], children }: FoldLineProps) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Stop
      id={id}
      commands={[
        {
          id: "fold.toggle",
          title: open ? "Fold" : "Show all",
          keys: ["return"],
          hint: open ? "fold" : "show",
          group: "Page",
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

interface ThreadProps extends CommentThread {
  page: PageEditor
}

/** A comment with its replies. A resolved thread is one line until it is opened. */
export function Thread({ page, root, replies }: ThreadProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const [open, setOpen] = useMemory(`thread.${root.id}.open`, false)
  const resolved = root.resolvedAt !== null
  const fold = `resolved.${root.id}`
  const resolve: Command = {
    id: "comment.resolve",
    title: resolved ? "Reopen the thread" : "Resolve the thread",
    keys: ["shift+r"],
    hint: resolved ? "reopen" : "resolve",
    group: "Comment",
    run: () => {
      ui.perform(() => resolveComment(ws, root.id, !resolved))
      setOpen(false)
      page.goTo(resolved ? root.id : fold)
    },
  }
  const toggle = () => {
    setOpen(!open)
    page.goTo(open ? fold : root.id)
  }
  const inner = { width: width - INDENT, height }
  return (
    <>
      {resolved && (
        <FoldLine
          id={fold}
          open={open}
          onToggle={toggle}
          commands={[resolve]}
          segs={[
            { text: "Resolved  ", fg: theme.ok },
            { text: `${shortName(ws.get("users", root.authorId))}: `, fg: theme.soft },
            { text: root.body.replace(/\s+/g, " "), grow: true, fg: theme.faint },
            replies.length > 0 && { text: `  ${plural(replies.length, "reply", "replies")} `, fg: theme.faint },
          ]}
        />
      )}
      {(!resolved || open) && (
        <>
          <CommentStop page={page} comment={root} resolve={resolve} />
          <box flexDirection="column" flexShrink={0} paddingLeft={INDENT}>
            <SizeProvider value={inner}>
              {replies.map((reply) => (
                <box key={reply.id} flexDirection="column" flexShrink={0}>
                  <Line width={inner.width} segs={[]} />
                  <CommentStop page={page} comment={reply} resolve={resolve} />
                </box>
              ))}
              <CommentField page={page} subject={root.subject} subjectId={root.subjectId} parent={root} quiet />
            </SizeProvider>
          </box>
        </>
      )}
    </>
  )
}

function CommentStop({ page, comment, resolve }: { page: PageEditor; comment: Comment; resolve: Command }) {
  const { ws, ui } = useServices()
  const { width, height } = useSize()
  const name = `comment.${comment.id}.edit`
  const draft = useDraft(name)
  const rootId = comment.parentId ?? comment.id
  const remove = () => {
    // Replies go away together with the first comment, and those of a resolved thread are not on the page.
    const stops = threadsOf(ws, comment.subjectId)
      .filter(({ root }) => root.id === rootId || root.resolvedAt === null)
      .flatMap(({ root, replies }) => (root === comment ? [root] : [root, ...replies]))
      .map(({ id }) => id)
    if (ui.perform(() => deleteComment(ws, comment.id))) page.leave(comment.id, stops)
  }
  const commands = useEntryCommands(comment, () => page.edit(name, comment.id), remove)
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
          run: () => page.edit(commentName(rootId), commentName(rootId)),
        },
        ...commands,
        resolve,
        draft.discard,
      ]}
    >
      <CommentHead comment={comment} width={width} />
      {page.editing !== name && <CommentText comment={comment} width={width} />}
      <box flexDirection="column" flexShrink={0} paddingLeft={INDENT}>
        {page.editing === name ? (
          <MarkdownEditor
            name={name}
            saved={comment.body}
            placeholder="Your comment"
            width={width - INDENT}
            height={editorHeight(height)}
            fileName="comment.md"
            onSave={(text) => ui.perform(() => editComment(ws, comment.id, text))}
            onClose={page.close}
          />
        ) : (
          draft.text !== null && <UnsavedLine draft={draft} width={width - INDENT} keys="e" />
        )}
      </box>
    </Stop>
  )
}

const editorHeight = (pageHeight: number) => clamp(Math.floor(pageHeight / 4), 4, 8)

/** The name of a new comment while it is written, by what it is about: an issue, a document, an update or a comment. */
export const commentName = (aboutId: string) => `comment.${aboutId}`

/** The part of a page with the field that is always there. */
const COMPOSER = "composer"

/** Goes to the field for a new comment, from anywhere on the page of an issue or a document. */
export function newComment(page: PageEditor, subjectId: string): Command {
  return {
    id: "comment.new",
    title: "Write a comment",
    keys: ["n"],
    hint: "comment",
    group: "Comment",
    run: () => page.edit(commentName(subjectId), COMPOSER),
  }
}

interface CommentFieldProps {
  page: PageEditor
  subject: SubjectType
  subjectId: string
  /** The comment that is answered. */
  parent?: Comment
  /** Only there while the user writes and while there is unsent text. */
  quiet?: boolean
}

/** The field for a new comment. While it is closed it shows the unsent text, if there is any. */
export function CommentField({ page, subject, subjectId, parent, quiet = false }: CommentFieldProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const aboutId = parent?.id ?? subjectId
  const name = commentName(aboutId)
  const stop = quiet ? name : COMPOSER
  const draft = useDraft(name)
  const editing = page.editing === name
  if (quiet && !editing && draft.text === null) return null
  const inner = width - INDENT
  const title = parent ? `Reply to ${shortName(ws.get("users", parent.authorId))}` : "Write a comment"
  const write = () => page.edit(name, stop)
  const send = (body: string) =>
    ui.perform(() => page.goTo(addComment(ws, { subject, subjectId, body, parentId: parent?.id }).id))
  const close = (saved: boolean) => {
    page.close()
    // The field goes away with its text, so the cursor returns to what the comment was about.
    if (quiet && !saved && draftOf(ui, name) === null) page.goTo(aboutId)
  }
  return (
    <>
      <Line width={width} segs={[]} />
      <Stop
        id={stop}
        commands={[
          { id: "comment.write", title, keys: ["return"], hint: "write", group: "Comment", run: write },
          draft.discard,
        ]}
      >
        <box flexDirection="row" flexShrink={0}>
          <Line width={INDENT} segs={[avatarSeg(theme, ws.me)]} />
          <box flexDirection="column" flexShrink={0} width={inner}>
            {editing ? (
              <MarkdownEditor
                name={name}
                placeholder={title}
                width={inner}
                height={editorHeight(height)}
                fileName="comment.md"
                onSave={send}
                onClose={close}
              />
            ) : draft.text === null ? (
              <Line
                width={inner}
                bg={theme.well}
                onClick={write}
                segs={[
                  { text: ` ${title}…`, grow: true, fg: theme.faint },
                  { text: "n ", fg: theme.faint },
                ]}
              />
            ) : (
              <UnsavedText draft={draft} width={inner} onContinue={write} />
            )}
          </box>
        </box>
      </Stop>
    </>
  )
}
