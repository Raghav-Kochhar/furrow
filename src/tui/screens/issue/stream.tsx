// The activity of an issue: history, comment threads and the field for a new comment.

import type { Issue } from "../../../core/schema.ts"
import { plural } from "../../../core/util.ts"
import { shortName } from "../../comments/entry.tsx"
import { CommentField, FoldLine, Thread } from "../../comments/thread.tsx"
import { useMemory, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { HistoryLine, activityStream, type HistoryEntry } from "../../issues/activity.tsx"
import type { PageEditor } from "../../kit/editor.tsx"
import { Line } from "../../kit/line.tsx"
import { Aside, Heading } from "../../kit/page.tsx"

/** Longer runs of history are folded into one line. */
const FOLD_AFTER = 4

export function Stream({ issue, page }: { issue: Issue; page: PageEditor }) {
  const ws = useWorkspace()
  const { width } = useSize()
  const items = activityStream(ws, issue)
  return (
    <>
      <Heading name="Activity" />
      {items.map((item, i) => (
        <box key={item.id} flexDirection="column" flexShrink={0}>
          {i > 0 && <Line width={width} segs={[]} />}
          {item.kind === "history" ? (
            <History id={item.id} entries={item.entries} first={i === 0} last={i === items.length - 1} />
          ) : (
            <Thread page={page} {...item.thread} />
          )}
        </box>
      ))}
      <CommentField page={page} subject="issue" subjectId={issue.id} />
    </>
  )
}

interface HistoryProps {
  id: string
  entries: HistoryEntry[]
  first: boolean
  last: boolean
}

/** Changes without a comment in between. When there are many, only the creation and the latest news stay in sight. */
function History({ id, entries, first, last }: HistoryProps) {
  const theme = useTheme()
  const { width } = useSize()
  const [open, setOpen] = useMemory(`${id}.open`, false)
  const long = entries.length > FOLD_AFTER
  const from = long && first ? 1 : 0
  const to = long && last ? entries.length - 1 : entries.length
  const lines = (part: HistoryEntry[]) =>
    part.map((entry) => <HistoryLine key={entry.id} entry={entry} width={width} />)
  if (!long) return <Aside>{lines(entries)}</Aside>
  const folded = entries.slice(from, to)
  const names = [...new Set(folded.map((entry) => shortName(entry.actor)))]
  return (
    <>
      <Aside>{lines(entries.slice(0, from))}</Aside>
      <FoldLine
        id={id}
        open={open}
        onToggle={() => setOpen(!open)}
        segs={[
          { text: plural(folded.length, "change"), fg: theme.soft },
          { text: ` by ${names.join(", ")}`, grow: true, fg: theme.faint },
        ]}
      >
        {lines(folded)}
      </FoldLine>
      <Aside>{lines(entries.slice(to))}</Aside>
    </>
  )
}
