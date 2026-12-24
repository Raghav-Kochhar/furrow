import { updateIssues } from "../../../core/actions/issues.ts"
import { issueKey } from "../../../core/model.ts"
import type { Issue } from "../../../core/schema.ts"
import { useServices, useSize, useTheme } from "../../context.tsx"
import { useGlow } from "../../issues/list.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { Line, wrapText } from "../../kit/line.tsx"
import { Stop } from "../../kit/page.tsx"
import { mix } from "../../theme/color.ts"
import { PropertyRows } from "./properties.tsx"

/** The title, and the properties when there is no panel for them. */
export function Title({ issue, properties }: { issue: Issue; properties: boolean }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width } = useSize()
  const light = useGlow()(issue.id)
  const rename = () =>
    ui.open(
      <Prompt
        title={`Rename ${issueKey(ws, issue)}`}
        initial={issue.title}
        onSubmit={(title) => ui.perform(() => updateIssues(ws, [issue.id], { title }))}
      />,
    )
  return (
    <Stop
      id="title"
      commands={[
        { id: "issue.title", title: "Rename", keys: ["return"], hint: "rename", group: "Issue page", run: rename },
      ]}
    >
      {wrapText(issue.title, width, 3).map((line, i) => (
        <Line
          key={i}
          width={width}
          bg={light > 0 ? mix(theme.bg, theme.accent, light * 0.45) : undefined}
          onDoubleClick={rename}
          segs={[{ text: line, bold: true }]}
        />
      ))}
      {properties && <PropertyRows issue={issue} width={width} />}
    </Stop>
  )
}
