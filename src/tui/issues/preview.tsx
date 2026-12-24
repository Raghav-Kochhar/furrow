import { isOpen, issueKey, issueLabels, statusOf } from "../../core/model.ts"
import { formatAge, toDate } from "../../core/util.ts"
import { useNow, useSize, useTheme, useWorkspace } from "../context.tsx"
import { avatarSeg, dueSeg, labelSegs, linkSegs, prioritySegs, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../kit/line.tsx"
import { Markdown } from "../kit/markdown.tsx"

/** The gist of an issue, for the pane next to a list. */
export function IssuePreview({ issueId }: { issueId: string }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const issue = ws.get("issues", issueId)
  if (!issue) return null
  const inner = width - 3
  const status = statusOf(ws, issue)
  const project = ws.get("projects", issue.projectId)
  const assignee = ws.get("users", issue.assigneeId)
  const labels = issueLabels(ws, issue)
  const links = ws.where("links", "issueId", issue.id)
  const comments = ws.where("comments", "subjectId", issue.id)
  const facts: Segs[] = [
    [
      statusSeg(ws, theme, status),
      { text: ` ${status.name}    ` },
      ...prioritySegs(theme, issue.priority),
      { text: "    " },
      issue.dueDate !== null && dueSeg(theme, issue.dueDate, toDate(now), isOpen(ws, issue)),
    ],
    [
      avatarSeg(theme, assignee),
      { text: ` ${assignee?.name ?? "Unassigned"}    `, fg: assignee ? theme.text : theme.faint },
      ...(project ? [projectGlyph(theme, project), { text: ` ${project.name}`, fg: theme.soft }] : []),
    ],
    ...(labels.length > 0 ? [labelSegs(theme, labels, 5)] : []),
    ...links.map((link): Segs => [...linkSegs(theme, link), { text: ` ${link.title}`, fg: theme.soft }]),
  ]
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={2} overflow="hidden">
      <Line
        width={inner}
        segs={[
          { text: issueKey(ws, issue), fg: theme.faint },
          { text: "", grow: true },
          { text: `updated ${formatAge(issue.updatedAt, now)} ago`, fg: theme.faint, drop: 1 },
        ]}
      />
      {wrapText(issue.title, inner, 3).map((line, i) => (
        <Line key={i} width={inner} segs={[{ text: line, bold: true }]} />
      ))}
      <Line width={inner} segs={[]} />
      {facts.map((segs, i) => (
        <Line key={i} width={inner} segs={segs} />
      ))}
      <Line width={inner} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
      {issue.description ? (
        <Markdown text={issue.description} width={inner} />
      ) : (
        <Line width={inner} segs={[{ text: "No description", fg: theme.faint }]} />
      )}
      {comments.length > 0 && <Line width={inner} segs={[]} />}
      {comments.length > 0 && (
        <Line
          width={inner}
          segs={[{ text: `${comments.length} comment${comments.length === 1 ? "" : "s"}`, fg: theme.faint }]}
        />
      )}
    </box>
  )
}
