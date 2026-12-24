// The right side of the inbox: what happened, a place to answer, and the issue or project it is about.

import type { BoxRenderable } from "@opentui/core"
import { useRef, useState } from "react"
import { healthOf, issueKey, progressOf, projectIssues, projectStatusName } from "../../../core/model.ts"
import type { Comment, Notification, Project, Update } from "../../../core/schema.ts"
import { formatDate, plural } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { shortName } from "../../comments/entry.tsx"
import { commentName } from "../../comments/thread.tsx"
import { SizeProvider, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../../context.tsx"
import { ago } from "../../issues/activity.tsx"
import { IssuePreview } from "../../issues/preview.tsx"
import { MarkdownEditor, UnsavedLine, useDraft } from "../../kit/editor.tsx"
import { useCommands } from "../../keys.tsx"
import { avatarSeg, healthSegs, percent, progressSegs, projectGlyph } from "../../kit/glyphs.ts"
import { Line, Rule, wrapText, type Segs } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { firstWords, updateOf } from "./words.ts"

const EDITOR_ROWS = 5

interface ContextProps {
  item: Notification
  replying: boolean
  /** Returns false when the reply could not be saved. */
  onReply: (text: string) => boolean
  /** Runs after replying and on escape. */
  onCancel: () => void
}

export function NotificationContext({ item, replying, onReply, onCancel }: ContextProps) {
  const ws = useWorkspace()
  const theme = useTheme()
  const { width, height } = useSize()
  const [measured, setMeasured] = useState<number | null>(null)
  const body = useRef<BoxRenderable>(null)
  const inner = width - 3
  const comment = ws.get("comments", item.commentId)
  const cause = comment ?? updateOf(ws, item)
  const issue = ws.get("issues", item.issueId)
  // The page of the issue has the same name for it, so an answer can be continued there.
  const name = commentName(comment?.parentId ?? cause?.id ?? item.issueId ?? item.id)
  const draft = useDraft(name)
  useCommands([draft.discard], { priority: 2 })
  const unsent = !replying && draft.text !== null
  const project = ws.get("projects", item.projectId)
  const answers = comment ? ownAnswers(ws, comment) : []

  const editorRows = replying ? EDITOR_ROWS + 3 : unsent ? 2 : 0
  const room = height - editorRows - (cause ? 3 + answers.length : 0)
  // The height of rendered Markdown is only known after it was drawn. The guess keeps the first frame steady.
  const wanted = cause ? (measured ?? guessRows(cause.body, inner)) : 0
  const bodyRows = Math.max(1, Math.min(wanted, issue || project ? Math.floor(room * 0.45) : room))
  const rest = room - (cause ? bodyRows : 0)
  const target = comment ? shortName(ws.get("users", comment.authorId)) : null

  return (
    <box flexDirection="column" width={width} height={height}>
      {cause && (
        <box flexDirection="column" paddingLeft={2} flexShrink={0}>
          <CauseHeading cause={cause} width={inner} />
          <box width={inner} height={bodyRows} overflow="hidden" flexShrink={0}>
            <box ref={body} width={inner} flexShrink={0} onSizeChange={() => setMeasured(body.current?.height ?? null)}>
              <Markdown text={cause.body} width={inner} />
            </box>
          </box>
          {wanted > bodyRows ? (
            <Line width={inner} segs={[{ text: "… enter shows the rest", fg: theme.faint }]} />
          ) : (
            <Line width={inner} segs={[]} />
          )}
          {answers.map((answer) => (
            <Line
              key={answer.id}
              width={inner}
              segs={[
                { text: "↳ ", fg: theme.faint },
                { text: "You answered: ", fg: theme.soft },
                { text: firstWords(answer.body), fg: theme.soft, grow: true },
              ]}
            />
          ))}
        </box>
      )}
      {replying && (
        <box flexDirection="column" paddingLeft={2} flexShrink={0}>
          <Line
            width={inner}
            segs={[
              { text: target ? `Reply to ${target}` : "Comment", fg: theme.accent, bold: true },
              { text: issue ? ` on ${issueKey(ws, issue)}` : "", fg: theme.faint },
            ]}
          />
          <MarkdownEditor
            name={name}
            placeholder="Write in Markdown. @name mentions someone."
            width={inner}
            height={EDITOR_ROWS}
            fileName="reply.md"
            onSave={onReply}
            onClose={onCancel}
          />
          <Line width={inner} segs={[]} />
        </box>
      )}
      {unsent && (
        <box flexDirection="column" paddingLeft={2} flexShrink={0}>
          <UnsavedLine draft={draft} width={inner} keys="r" />
          <Line width={inner} segs={[]} />
        </box>
      )}
      {(cause || replying || unsent) && rest > 0 && (issue || project) && <Rule width={width} />}
      <SizeProvider value={{ width, height: Math.max(0, rest) }}>
        {rest > 3 &&
          (issue ? (
            <IssuePreview issueId={issue.id} shownId={comment?.id} />
          ) : (
            project && <ProjectSummary project={project} />
          ))}
      </SizeProvider>
    </box>
  )
}

/** What the user wrote in the thread after this comment. */
function ownAnswers(ws: Workspace, comment: Comment): Comment[] {
  return ws
    .where("comments", "parentId", comment.parentId ?? comment.id)
    .filter((other) => other.authorId === ws.me.id && other.createdAt > comment.createdAt)
    .slice(-2)
}

function guessRows(markdown: string, width: number): number {
  return markdown
    .trim()
    .split("\n")
    .reduce((rows, line) => rows + wrapText(line, width, 99).length, 0)
}

function CauseHeading({ cause, width }: { cause: Comment | Update; width: number }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const author = ws.get("users", cause.authorId)
  const update = "health" in cause
  return (
    <Line
      width={width}
      segs={[
        avatarSeg(theme, author),
        { text: ` ${author?.name ?? "Someone"}`, bold: true },
        { text: update ? " posted an update   " : cause.parentId ? " replied" : " commented", fg: theme.soft, drop: 1 },
        ...(update ? healthSegs(theme, cause.health) : []),
        { text: "", grow: true },
        { text: ago(cause.createdAt, now), fg: theme.faint },
      ]}
    />
  )
}

/** The gist of a project, in the style of the issue preview. */
function ProjectSummary({ project }: { project: Project }) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width, height } = useSize()
  const inner = width - 3
  const lead = ws.get("users", project.leadId)
  const issues = projectIssues(ws, project.id)
  const progress = progressOf(ws, issues)
  const facts: Segs[] = [
    [projectGlyph(theme, project), { text: ` ${project.name}`, bold: true }],
    ...wrapText(project.summary, inner, 2).map((line): Segs => [{ text: line, fg: theme.soft }]),
    [],
    [
      { text: `${projectStatusName(project.status)}    ` },
      ...healthSegs(theme, healthOf(ws, project.id)),
      project.targetDate !== null && { text: `    due ${formatDate(project.targetDate, today)}`, fg: theme.soft },
    ],
    [avatarSeg(theme, lead), { text: ` ${lead?.name ?? "No lead"}`, fg: lead ? theme.text : theme.faint }],
    [
      ...progressSegs(theme, progress, 20),
      { text: `  ${percent(progress)}  ` },
      { text: plural(issues.length, "issue"), fg: theme.faint },
    ],
    [],
  ]
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={2} overflow="hidden">
      {facts.map((segs, i) => (
        <Line key={i} width={inner} segs={segs} />
      ))}
      <Markdown text={project.description} width={inner} />
    </box>
  )
}
