import { updateIssues } from "../../../core/actions/issues.ts"
import { issueKey } from "../../../core/model.ts"
import type { Issue } from "../../../core/schema.ts"
import { clamp } from "../../../core/util.ts"
import { useMemory, useServices, useSize, useTheme } from "../../context.tsx"
import { useGlow } from "../../issues/list.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { Line, textWidth, wrapText } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { Stop } from "../../kit/page.tsx"
import { mix } from "../../theme/color.ts"
import { DraftEditor, draftKey } from "./draft.tsx"
import { UnsavedLine, discardCommand, type IssuePage } from "./parts.tsx"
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

export function Description({ issue, page }: { issue: Issue; page: IssuePage }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const editor = `description.${issue.id}`
  const [draft, setDraft] = useMemory<string | undefined>(draftKey(editor), undefined)
  const text = draft ?? issue.description
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidth(line) / width)), 0)
  const edit = () => page.edit(editor, "description")
  return (
    <Stop
      id="description"
      commands={[
        {
          id: "issue.description",
          title: "Edit the description",
          keys: ["return"],
          hint: issue.description ? "edit" : "write",
          group: "Issue page",
          run: edit,
        },
        { ...discardCommand(() => setDraft(undefined)), when: draft !== undefined },
      ]}
    >
      {page.editing === editor ? (
        <DraftEditor
          id={editor}
          saved={issue.description}
          placeholder="What is this about?"
          width={width}
          height={clamp(lines + 1, Math.min(8, height - 4), height - 4)}
          fileName={`${issueKey(ws, issue)}.md`}
          onSave={(description) => ui.perform(() => updateIssues(ws, [issue.id], { description }))}
          onClose={page.closeEditor}
        />
      ) : (
        <>
          {draft !== undefined && <UnsavedLine width={width} />}
          {text ? (
            <Markdown text={text} width={width} />
          ) : (
            <Line width={width} onDoubleClick={edit} segs={[{ text: "Write a description…", fg: theme.faint }]} />
          )}
        </>
      )}
    </Stop>
  )
}
