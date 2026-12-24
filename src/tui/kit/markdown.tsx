import {
  SyntaxStyle,
  TextAttributes,
  type CliRenderer,
  type MarkdownInlineSpan,
  type MarkdownRenderable,
  type MouseEvent,
} from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { useCallback, useRef } from "react"
import { findIssue } from "../../core/model.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useServices, useTheme } from "../context.tsx"
import type { Theme } from "../theme/themes.ts"
import { rgba } from "./line.tsx"

const styles = new WeakMap<CliRenderer, Map<string, SyntaxStyle>>()

/** The Markdown and code colors of a theme. They live as long as the renderer that owns them. */
function syntaxStyle(renderer: CliRenderer, theme: Theme): SyntaxStyle {
  let byTheme = styles.get(renderer)
  if (!byTheme) styles.set(renderer, (byTheme = new Map()))
  let style = byTheme.get(theme.id)
  if (!style) {
    const { hues } = theme
    const ink = (fg: string, extra: { bold?: boolean; italic?: boolean; underline?: boolean; bg?: string } = {}) => ({
      ...extra,
      fg: rgba(fg),
      ...(extra.bg ? { bg: rgba(extra.bg) } : {}),
    })
    style = SyntaxStyle.fromStyles(
      {
        default: ink(theme.text),
        "markup.heading": ink(theme.text, { bold: true }),
        "markup.heading.1": ink(theme.accent, { bold: true }),
        "markup.heading.2": ink(theme.accent, { bold: true }),
        ...Object.fromEntries(
          [3, 4, 5, 6].map((level) => [`markup.heading.${level}`, ink(theme.text, { bold: true })]),
        ),
        "markup.strong": ink(theme.text, { bold: true }),
        "markup.italic": ink(theme.text, { italic: true }),
        "markup.strikethrough": ink(theme.faint),
        "markup.list": ink(theme.accent),
        "markup.quote": ink(theme.soft, { italic: true }),
        "markup.raw": ink(hues.amber, { bg: theme.well }),
        "markup.raw.block": ink(theme.soft),
        "markup.link": ink(hues.sky, { underline: true }),
        "markup.link.label": ink(hues.sky, { underline: true }),
        "markup.link.url": ink(theme.faint),
        comment: ink(theme.faint, { italic: true }),
        keyword: ink(hues.plum),
        string: ink(hues.moss),
        number: ink(hues.amber),
        constant: ink(hues.amber),
        function: ink(hues.sky),
        type: ink(hues.teal),
        property: ink(hues.wheat),
        operator: ink(theme.soft),
        punctuation: ink(theme.soft),
      },
      renderer.nativeScene,
    )
    byTheme.set(theme.id, style)
  }
  return style
}

const REFERENCE = /((?<![\w@])@[a-z0-9][a-z0-9._-]*|(?<![\w-])[A-Z][A-Z0-9]{0,6}-\d+(?![\w-]))/

/** Colors @mentions and issue keys that exist, and makes the keys clickable. */
function linkReferences(ws: Workspace, theme: Theme, spans: MarkdownInlineSpan[]): MarkdownInlineSpan[] {
  return spans.flatMap((span) => {
    if (span.code || span.link || !REFERENCE.test(span.text)) return [span]
    return span.text
      .split(REFERENCE)
      .filter(Boolean)
      .map((text) => {
        if (text.startsWith("@")) {
          const user = ws.all("users").find((entry) => entry.handle === text.slice(1).replace(/[._-]+$/, ""))
          return user
            ? { ...span, text, fg: rgba(theme.hues[user.hue]), attributes: TextAttributes.BOLD }
            : { ...span, text }
        }
        const issue = REFERENCE.test(text) ? findIssue(ws, text) : undefined
        return issue
          ? { ...span, text, fg: rgba(theme.accent), attributes: TextAttributes.UNDERLINE, target: issue.id }
          : { ...span, text }
      })
  })
}

/** Rendered Markdown. A click on an issue key opens the issue. */
export function Markdown({ text, width }: { text: string; width: number }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const renderer = useRenderer()
  const ref = useRef<MarkdownRenderable>(null)
  const hook = useCallback((spans: MarkdownInlineSpan[]) => linkReferences(ws, theme, spans), [ws, theme])
  const press = (event: MouseEvent) => {
    const issueId = ref.current?.targetAt(event.x, event.y)
    if (!issueId) return
    event.stopPropagation()
    ui.go({ name: "issue", issueId })
  }
  return (
    <markdown
      ref={ref}
      width={width}
      flexShrink={0}
      content={text}
      syntaxStyle={syntaxStyle(renderer, theme)}
      fg={theme.text}
      inlineHook={hook}
      tableOptions={{ style: "columns" }}
      onMouseDown={press}
    />
  )
}
