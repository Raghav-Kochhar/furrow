import { issueKey, statusOf } from "../../../core/model.ts"
import { useTheme, useWorkspace } from "../../context.tsx"
import { useIssueCommands } from "../../issues/commands.tsx"
import { statusSeg } from "../../kit/glyphs.ts"
import { Line } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { Page, Stop } from "../../kit/page.tsx"
import { Empty, Screen } from "../../kit/screen.tsx"
import { useSize } from "../../context.tsx"

/** One issue with everything about it. */
export function IssueScreen({ issueId }: { issueId: string }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const issue = ws.get("issues", issueId)
  useIssueCommands(issue ? [issue.id] : [])
  if (!issue) return <Empty title="This issue is gone" text="It was deleted." />
  return (
    <Screen
      title={[
        { text: issueKey(ws, issue), fg: theme.faint },
        { text: " " },
        statusSeg(ws, theme, statusOf(ws, issue)),
        { text: ` ${issue.title}`, bold: true },
      ]}
    >
      <Page id={`issue.${issue.id}`}>
        <Stop id="title">
          <Title text={issue.title} />
        </Stop>
        <Stop id="description">
          <Description text={issue.description || "No description"} />
        </Stop>
        {ws.where("comments", "subjectId", issue.id).map((comment) => (
          <Stop key={comment.id} id={comment.id}>
            <Description text={comment.body} />
          </Stop>
        ))}
      </Page>
    </Screen>
  )
}

function Title({ text }: { text: string }) {
  const { width } = useSize()
  return <Line width={width} segs={[{ text, bold: true, grow: true }]} />
}

function Description({ text }: { text: string }) {
  const { width } = useSize()
  return <Markdown width={width} text={text} />
}
