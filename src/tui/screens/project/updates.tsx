import { useState } from "react"
import { REACTIONS, addComment, deleteComment, editComment, toggleReaction } from "../../../core/actions/comments.ts"
import { deleteUpdate, editUpdate, postUpdate } from "../../../core/actions/projects.ts"
import { HEALTH, updatesOf } from "../../../core/model.ts"
import type { Comment, Health, Project, Update } from "../../../core/schema.ts"
import { clamp, formatAge } from "../../../core/util.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands, type Command } from "../../keys.tsx"
import { MarkdownEditor } from "../../kit/editor.tsx"
import { avatarSeg, healthSegs } from "../../kit/glyphs.ts"
import { Line, type Seg } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { Aside, Page, Stop } from "../../kit/page.tsx"
import { Picker } from "../../kit/picker.tsx"
import { Empty } from "../../kit/screen.tsx"
import { COMMENT_STOP, EDITOR_STOP, draftKey, updateOutline, updatesPage, type UpdateDraft } from "./draft.tsx"
import { PROSE_WIDTH, Reactions, UpdateView } from "./update-view.tsx"

const REACTION_NAMES: Record<(typeof REACTIONS)[number], string> = {
  "👍": "Thumbs up",
  "🎉": "Celebrate",
  "❤️": "Heart",
  "👀": "Looking",
  "🚀": "Rocket",
  "😄": "Laugh",
  "🤔": "Thinking",
  "👎": "Thumbs down",
}

function ReactionPicker({ table, row }: { table: "updates" | "comments"; row: Update | Comment }) {
  const { ws, ui } = useServices()
  return (
    <Picker
      title="React"
      width={40}
      items={REACTIONS.map((emoji) => ({ id: emoji, name: REACTION_NAMES[emoji], icon: [{ text: emoji }] }))}
      checked={REACTIONS.filter((emoji) => row.reactions[emoji]?.includes(ws.me.id))}
      onPick={(emoji) => ui.perform(() => toggleReaction(ws, table, row.id, emoji))}
    />
  )
}

/** The status updates of a project, newest first, with their comments. */
export function ProjectUpdates({ project }: { project: Project }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const now = useNow()
  const { width, height } = useSize()
  const pageId = updatesPage(project.id)
  const [draft, setDraft] = useMemory<UpdateDraft | null>(draftKey(project.id), null)
  /** The update or comment being edited, or the update that gets a comment. */
  const [editing, setEditing] = useState<{ kind: "edit" | "comment"; id: string } | null>(null)
  const done = () => setEditing(null)
  const moveCursor = (stop: string) => ui.memory.set(`${pageId}.stop`, stop)
  const isEditing = (kind: "edit" | "comment", id: string) => editing?.kind === kind && editing.id === id
  const updates = updatesOf(ws, project.id)
  const inner = width - 3
  const prose = Math.min(inner, PROSE_WIDTH)
  const rows = clamp(height - 6, 4, 18)

  if (updates.length === 0 && !draft?.open) {
    return (
      <Empty
        title="No updates yet"
        text="An update says how the project is going, in a few words."
        keys={[["u", "write the first one"]]}
      />
    )
  }

  /** What works the same on an update and on a comment. */
  const ownCommands = (table: "updates" | "comments", row: Update | Comment): Command[] => {
    const noun = table === "updates" ? "update" : "comment"
    const group = noun === "update" ? "Update" : "Comment"
    const mine = row.authorId === ws.me.id
    const onlyAuthor = () => ui.toast(`Only ${ws.get("users", row.authorId)?.name} can change this ${noun}`)
    const remove = table === "updates" ? deleteUpdate : deleteComment
    return [
      {
        id: "entry.react",
        title: "React",
        keys: ["+"],
        hint: "react",
        group,
        run: () => ui.open(<ReactionPicker table={table} row={row} />),
      },
      {
        id: "entry.edit",
        title: `Edit the ${noun}`,
        keys: ["e"],
        ...(mine ? { hint: "edit" } : {}),
        group,
        hidden: !mine,
        run: mine ? () => setEditing({ kind: "edit", id: row.id }) : onlyAuthor,
      },
      {
        id: "entry.delete",
        title: `Delete the ${noun}`,
        keys: ["delete"],
        group,
        hidden: !mine,
        run: mine ? () => ui.perform(() => remove(ws, row.id)) : onlyAuthor,
      },
    ]
  }
  const commentOn = (update: Update): Command => ({
    id: "entry.comment",
    title: "Comment on the update",
    keys: ["return"],
    hint: "comment",
    group: "Update",
    run: () => {
      moveCursor(COMMENT_STOP)
      setEditing({ kind: "comment", id: update.id })
    },
  })

  const closeDraft = (health: Health, body: string) => {
    if (body.trim() === "" || body === updateOutline(ws, project.id, now)) return setDraft(null)
    setDraft({ health, body, open: false })
    ui.toast("Kept the text. Press u to continue")
  }

  return (
    <Page id={pageId}>
      {draft?.open && (
        <Stop id={EDITOR_STOP}>
          <UpdateEditor
            title="New update"
            start={draft}
            width={prose}
            height={rows}
            onSave={(health, body) => {
              const post = () => moveCursor(postUpdate(ws, "project", project.id, health, body).id)
              if (ui.perform(post)) setDraft(null)
            }}
            onCancel={closeDraft}
          />
          <Line width={inner} segs={[]} />
        </Stop>
      )}
      {updates.map((update) => {
        const comments = ws.where("comments", "subjectId", update.id).toSorted((a, b) => a.createdAt - b.createdAt)
        return (
          <box key={update.id} flexDirection="column" flexShrink={0}>
            <Stop id={update.id} commands={editing ? [] : [commentOn(update), ...ownCommands("updates", update)]}>
              {isEditing("edit", update.id) ? (
                <UpdateEditor
                  title="Edit the update"
                  start={update}
                  width={prose}
                  height={rows}
                  onSave={(health, body) => ui.perform(() => editUpdate(ws, update.id, health, body)) && done()}
                  onCancel={done}
                />
              ) : (
                <UpdateView update={update} width={inner} />
              )}
            </Stop>
            {comments.map((comment) => (
              <box key={comment.id} flexDirection="column" flexShrink={0}>
                <Line width={inner} segs={[]} />
                <Stop
                  id={comment.id}
                  commands={editing ? [] : [commentOn(update), ...ownCommands("comments", comment)]}
                >
                  <box flexDirection="column" paddingLeft={4} flexShrink={0}>
                    <CommentHead comment={comment} width={inner - 4} />
                    {isEditing("edit", comment.id) ? (
                      <MarkdownEditor
                        initial={comment.body}
                        width={prose - 4}
                        height={Math.min(rows, 6)}
                        fileName="comment.md"
                        onSave={(body) => ui.perform(() => editComment(ws, comment.id, body)) && done()}
                        onCancel={done}
                      />
                    ) : (
                      <>
                        <Markdown text={comment.body} width={prose - 4} />
                        <Reactions table="comments" row={comment} width={inner - 4} />
                      </>
                    )}
                  </box>
                </Stop>
              </box>
            ))}
            {isEditing("comment", update.id) && (
              <Stop id={COMMENT_STOP}>
                <Line width={inner} segs={[]} />
                <box flexDirection="column" paddingLeft={4} flexShrink={0}>
                  <MarkdownEditor
                    initial=""
                    placeholder="Write a comment"
                    width={prose - 4}
                    height={Math.min(rows, 4)}
                    fileName="comment.md"
                    onSave={(body) => {
                      const add = () => moveCursor(addComment(ws, { subject: "update", subjectId: update.id, body }).id)
                      if (ui.perform(add)) done()
                    }}
                    onCancel={() => {
                      moveCursor(update.id)
                      done()
                    }}
                  />
                </box>
              </Stop>
            )}
            <Aside>
              <Line width={inner} segs={[]} />
            </Aside>
          </box>
        )
      })}
    </Page>
  )
}

function CommentHead({ comment, width }: { comment: Comment; width: number }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const author = ws.get("users", comment.authorId)
  return (
    <Line
      width={width}
      segs={[
        avatarSeg(theme, author),
        { text: ` ${author?.name ?? "Someone"}`, fg: theme.soft },
        { text: `  ${formatAge(comment.createdAt, now)}${comment.editedAt ? ", edited" : ""}`, fg: theme.faint },
      ]}
    />
  )
}

interface UpdateEditorProps {
  title: string
  start: { health: Health; body: string }
  width: number
  height: number
  onSave: (health: Health, body: string) => void
  onCancel: (health: Health, body: string) => void
}

/** The health as a row of choices, and the text below it. */
function UpdateEditor({ title, start, width, height, onSave, onCancel }: UpdateEditorProps) {
  const theme = useTheme()
  const [health, setHealth] = useState(start.health)
  const next = () => {
    const at = HEALTH.findIndex((entry) => entry.value === health)
    setHealth(HEALTH[(at + 1) % HEALTH.length]!.value)
  }
  useCommands(
    [{ id: "update.health", title: "Change the health", keys: ["ctrl+g"], hint: "health", hidden: true, run: next }],
    { typing: true, priority: 3 },
  )
  const choices = HEALTH.flatMap(({ value }): Seg[] => {
    const on = value === health
    const [glyph, name] = healthSegs(theme, value)
    const surface = { ...(on ? { bg: theme.cursor } : {}), onClick: () => setHealth(value) }
    return [
      { ...glyph!, ...(on ? {} : { fg: theme.faint }), text: ` ${glyph!.text}`, ...surface },
      { ...name!, fg: on ? theme.text : theme.faint, bold: on, text: `${name!.text} `, ...surface },
    ]
  })
  return (
    <>
      <Line
        width={width}
        segs={[
          { text: `${title}   `, bold: true },
          ...choices,
          { text: "", grow: true },
          { text: "ctrl+g", fg: theme.accent, bold: true, drop: 1 },
          { text: " health ", fg: theme.faint, drop: 1 },
        ]}
      />
      <MarkdownEditor
        initial={start.body}
        placeholder="How is it going, in a few words?"
        width={width}
        height={height}
        fileName="update.md"
        onSave={(body) => onSave(health, body)}
        onCancel={(body) => onCancel(health, body)}
      />
    </>
  )
}
