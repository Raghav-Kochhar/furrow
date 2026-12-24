import { issueKey, progressOf, relationsOf, isOpen, subIssues } from "../../core/model.ts"
import { plural } from "../../core/util.ts"
import { CommentHead, CommentText } from "../comments/entry.tsx"
import { useNow, useSize, useTheme, useWorkspace } from "../context.tsx"
import { linkSegs } from "../kit/glyphs.ts"
import { Line, wrapText, type Seg } from "../kit/line.tsx"
import { Markdown } from "../kit/markdown.tsx"
import { PropertyRows } from "../screens/issue/properties.tsx"
import { linkWords } from "../screens/issue/related.tsx"
import { ago } from "./activity.tsx"

/** Panes with fewer rows have no room for a comment under the description. */
const COMMENT_MIN_HEIGHT = 14

interface IssuePreviewProps {
  issueId: string
  /** A comment that is already on screen, so that the preview shows another one. */
  shownId?: string
}

/** The gist of an issue, for the pane next to a list. */
export function IssuePreview({ issueId, shownId }: IssuePreviewProps) {
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const issue = ws.get("issues", issueId)
  if (!issue) return null
  const inner = width - 4
  const comments = ws
    .where("comments", "subjectId", issue.id)
    .filter((comment) => comment.id !== shownId)
    .toSorted((a, b) => a.createdAt - b.createdAt)
  const other = shownId ? "other " : ""
  const latest = height >= COMMENT_MIN_HEIGHT ? comments.at(-1) : undefined
  const request = ws.where("links", "issueId", issue.id).findLast((link) => link.kind === "pr")
  const blockers = relationsOf(ws, issue.id).filter(({ side, other }) => side === "blocked_by" && isOpen(ws, other))
  const progress = progressOf(
    ws,
    subIssues(ws, issue.id).map((child) => ({ ...child, estimate: 1 })),
  )
  const facts: Seg[][] = [
    ...(blockers.length > 0
      ? [
          [
            { text: "Blocked by ", fg: theme.danger },
            { text: blockers.map(({ other }) => issueKey(ws, other)).join(", "), fg: theme.soft },
          ],
        ]
      : []),
    ...(progress.total > 0
      ? [[{ text: `${progress.done} of ${plural(progress.total, "sub-issue")} done`, fg: theme.soft }]]
      : []),
    ...(request ? [[...linkSegs(theme, request), { text: " " }, ...linkWords(theme, request)]] : []),
  ]
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={2} overflow="hidden">
      <Line
        width={inner}
        segs={[
          { text: issueKey(ws, issue), fg: theme.faint },
          { text: "", grow: true },
          { text: `updated ${ago(issue.updatedAt, now)}`, fg: theme.faint, drop: 1 },
        ]}
      />
      {wrapText(issue.title, inner, 3).map((line, i) => (
        <Line key={i} width={inner} segs={[{ text: line, bold: true }]} />
      ))}
      <Line width={inner} segs={[]} />
      <PropertyRows issue={issue} width={inner} />
      {facts.map((segs, i) => (
        <Line key={i} width={inner} segs={segs} />
      ))}
      <Line width={inner} segs={[]} />
      <box flexDirection="column" flexShrink={1} minHeight={0} overflow="hidden">
        {issue.description ? (
          <Markdown text={issue.description} width={inner} />
        ) : (
          <Line width={inner} segs={[{ text: "No description", fg: theme.faint }]} />
        )}
      </box>
      {latest && (
        <box flexDirection="column" flexShrink={0} maxHeight={Math.floor(height * 0.4)} overflow="hidden">
          <Line width={inner} segs={[]} />
          <Line
            width={inner}
            segs={[
              {
                text: comments.length === 1 ? `1 ${other}comment ` : `Latest of ${comments.length} ${other}comments `,
                fg: theme.faint,
              },
              { text: "─", grow: true, fill: true, fg: theme.line },
            ]}
          />
          <CommentHead comment={latest} width={inner} />
          <CommentText comment={latest} width={inner} />
        </box>
      )}
    </box>
  )
}
