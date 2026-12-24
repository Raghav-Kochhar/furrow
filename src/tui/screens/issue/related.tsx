// Other issues and links that belong to an issue.

import { removeRelation } from "../../../core/actions/issues.ts"
import { removeLink } from "../../../core/actions/organize.ts"
import { RELATION_NAMES, isOpen, issueKey, progressOf, relationsOf, statusOf, subIssues } from "../../../core/model.ts"
import type { Issue, IssueProp, Link } from "../../../core/schema.ts"
import { useNow, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useIssueCommands } from "../../issues/commands.tsx"
import { useGlow } from "../../issues/list.tsx"
import { issueRow, rowLayout } from "../../issues/row.tsx"
import { avatarSeg, linkSegs, progressSegs, statusSeg } from "../../kit/glyphs.ts"
import { Line, textWidth, type Seg } from "../../kit/line.tsx"
import { Stop } from "../../kit/page.tsx"
import { mix } from "../../theme/color.ts"
import type { Theme } from "../../theme/themes.ts"
import { Heading, neighbor, type IssuePage } from "./parts.tsx"

const SUB_ISSUE_PROPS: IssueProp[] = ["id", "status", "priority", "labels", "links", "estimate", "due", "assignee"]

export function SubIssues({ issue }: { issue: Issue }) {
  const { ui } = useServices()
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const glow = useGlow()
  const { width } = useSize()
  const children = subIssues(ws, issue.id)
  if (children.length === 0) return null
  const progress = progressOf(
    ws,
    children.map((child) => ({ ...child, estimate: 1 })),
  )
  const layout = rowLayout(ws, children, SUB_ISSUE_PROPS, width)
  return (
    <>
      <Heading
        title="Sub-issues"
        segs={[
          ...progressSegs(theme, progress, Math.min(10, Math.max(4, progress.total))),
          { text: `  ${progress.done} of ${progress.total} done `, fg: theme.faint },
        ]}
      />
      {children.map((child) => {
        const open = () => ui.go({ name: "issue", issueId: child.id })
        const light = glow(child.id)
        return (
          <Stop
            key={child.id}
            id={`sub.${child.id}`}
            commands={[
              {
                id: "issue.open-sub",
                title: `Open ${issueKey(ws, child)}`,
                keys: ["return"],
                hint: "open",
                group: "Issue page",
                run: open,
              },
            ]}
          >
            {(current) => {
              const base = current ? theme.cursor : theme.bg
              return (
                <>
                  {current && <SubIssueKeys issueId={child.id} />}
                  <Line
                    width={width}
                    bg={light > 0 ? mix(base, theme.accent, light * 0.45) : base}
                    onDoubleClick={open}
                    segs={issueRow(ws, theme, child, { layout, now, selected: false, cursor: current, onSelect: open })}
                  />
                </>
              )
            }}
          </Stop>
        )
      })}
    </>
  )
}

/** While a sub-issue has the cursor, the keys for properties change it instead of the issue of the page. */
function SubIssueKeys({ issueId }: { issueId: string }) {
  useIssueCommands([issueId], { priority: 2 })
  return null
}

export function Relations({ issue, page }: { issue: Issue; page: IssuePage }) {
  const { ui } = useServices()
  const ws = useWorkspace()
  const theme = useTheme()
  const { width } = useSize()
  const relations = relationsOf(ws, issue.id)
  if (relations.length === 0) return null
  const sideWidth = Math.max(...relations.map(({ side }) => RELATION_NAMES[side].length)) + 2
  const keyWidth = Math.max(...relations.map(({ other }) => issueKey(ws, other).length)) + 1
  return (
    <>
      <Heading title="Relations" />
      {relations.map(({ relation, side, other }, i) => {
        const open = () => ui.go({ name: "issue", issueId: other.id })
        const pending = isOpen(ws, other)
        const remove = () => {
          const stops = relations.map((entry) => entry.relation.id)
          if (ui.perform(() => removeRelation(ws, relation.id))) page.goTo(neighbor(stops, relation.id, "description"))
        }
        return (
          <Stop
            key={relation.id}
            id={relation.id}
            commands={[
              {
                id: "issue.open-relation",
                title: `Open ${issueKey(ws, other)}`,
                keys: ["return"],
                hint: "open",
                group: "Issue page",
                run: open,
              },
              {
                id: "issue.unrelate",
                title: "Remove the relation",
                keys: ["delete"],
                hint: "remove",
                group: "Issue page",
                run: remove,
              },
            ]}
          >
            {(current) => (
              <Line
                width={width}
                bg={current ? theme.cursor : undefined}
                onDoubleClick={open}
                segs={[
                  {
                    text: relations[i - 1]?.side === side ? "" : RELATION_NAMES[side],
                    width: sideWidth,
                    fg: side === "blocked_by" && pending ? theme.danger : theme.soft,
                  },
                  { text: issueKey(ws, other), width: keyWidth, fg: theme.faint },
                  statusSeg(ws, theme, statusOf(ws, other)),
                  { text: " " },
                  { text: other.title, grow: true, bold: current, fg: pending ? theme.text : theme.soft },
                  { text: `  ${statusOf(ws, other).name}  `, fg: theme.faint, drop: 1 },
                  avatarSeg(theme, ws.get("users", other.assigneeId)),
                  { text: " " },
                ]}
              />
            )}
          </Stop>
        )
      })}
    </>
  )
}

const CHECK_WORDS = { passing: "checks pass", failing: "checks fail", pending: "checks running" }
const REVIEW_WORDS = { approved: "approved", changes: "changes requested", required: "needs review" }

/** The state of a pull request in words. Once it is merged or closed, checks and review no longer matter. */
export function linkWords(theme: Theme, link: Link): Seg[] {
  if (link.kind === "url") return [{ text: link.url.split("/")[2]!, fg: theme.faint }]
  const words: Seg[] = [{ text: link.state!, fg: theme.soft }]
  if (link.state === "merged" || link.state === "closed") return words
  if (link.checks)
    words.push({ text: CHECK_WORDS[link.checks], fg: link.checks === "failing" ? theme.danger : theme.faint })
  if (link.review)
    words.push({ text: REVIEW_WORDS[link.review], fg: link.review === "changes" ? theme.warn : theme.faint })
  return words.flatMap((word, i) => (i === 0 ? [word] : [{ text: ", ", fg: theme.faint }, word]))
}

export function Links({ issue, page }: { issue: Issue; page: IssuePage }) {
  const { ui, openUrl } = useServices()
  const ws = useWorkspace()
  const theme = useTheme()
  const { width } = useSize()
  const links = ws.where("links", "issueId", issue.id)
  if (links.length === 0) return null
  const markWidth = (link: Link) => linkSegs(theme, link).reduce((sum, seg) => sum + textWidth(seg.text), 0)
  const column = Math.max(...links.map(markWidth)) + 1
  return (
    <>
      <Heading title="Links" />
      {links.map((link) => {
        const open = () => void openUrl(link.url)
        const remove = () => {
          const stops = links.map((entry) => entry.id)
          if (ui.perform(() => removeLink(ws, link.id))) page.goTo(neighbor(stops, link.id, "description"))
        }
        return (
          <Stop
            key={link.id}
            id={link.id}
            commands={[
              {
                id: "issue.open-address",
                title: link.kind === "pr" ? `Open pull request #${link.number}` : "Open the link",
                keys: ["return"],
                hint: "open",
                group: "Issue page",
                run: open,
              },
              {
                id: "issue.unlink",
                title: "Remove the link",
                keys: ["delete"],
                hint: "remove",
                group: "Issue page",
                run: remove,
              },
            ]}
          >
            {(current) => (
              <Line
                width={width}
                bg={current ? theme.cursor : undefined}
                onDoubleClick={open}
                segs={[
                  ...linkSegs(theme, link),
                  { text: "", width: column - markWidth(link) },
                  { text: link.title, grow: true, bold: current },
                  { text: "  " },
                  ...linkWords(theme, link),
                  { text: " " },
                ]}
              />
            )}
          </Stop>
        )
      })}
    </>
  )
}
