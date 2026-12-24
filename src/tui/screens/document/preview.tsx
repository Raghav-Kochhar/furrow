import type { Document } from "../../../core/schema.ts"
import { formatAge } from "../../../core/util.ts"
import { useNow, useServices, useSize, useTheme } from "../../context.tsx"
import { avatarSeg } from "../../kit/glyphs.ts"
import { Line, wrapText } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { readingMinutes } from "./text.ts"

/** The beginning of a document, for the pane next to a list. */
export function DocumentPreview({ document }: { document: Document }) {
  const { ws } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const inner = width - 3
  const author = ws.get("users", document.creatorId)
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={2} overflow="hidden">
      {wrapText(document.title, inner, 2).map((text, i) => (
        <Line key={i} width={inner} segs={[{ text, bold: true }]} />
      ))}
      <Line
        width={inner}
        segs={[
          avatarSeg(theme, author),
          { text: ` ${author?.name ?? "Someone"}`, fg: theme.soft },
          { text: "", grow: true },
          { text: `edited ${formatAge(document.updatedAt, now)} ago`, fg: theme.faint, drop: 1 },
          { text: ` · ${readingMinutes(document.body)} min read`, fg: theme.faint, drop: 2 },
        ]}
      />
      <Line width={inner} segs={[{ text: "─", grow: true, fill: true, fg: theme.line }]} />
      {document.body ? (
        <Markdown text={document.body} width={inner} />
      ) : (
        <Line width={inner} segs={[{ text: "Nothing written yet", fg: theme.faint }]} />
      )}
    </box>
  )
}
