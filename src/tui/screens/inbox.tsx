import { useRenderer } from "@opentui/react"
import { useEffect, useState } from "react"
import { addComment } from "../../core/actions/comments.ts"
import {
  archiveNotifications,
  inbox,
  markRead,
  snoozeNotifications,
  snoozedNotifications,
} from "../../core/actions/organize.ts"
import type { Notification } from "../../core/schema.ts"
import { daysBetween, formatAge, plural, toDate, weekStart } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useIssueCommands } from "../issues/commands.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import { Line, type Segs } from "../kit/line.tsx"
import { Calm, Screen } from "../kit/screen.tsx"
import { Split } from "../kit/split.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import { NotificationContext } from "./inbox/context.tsx"
import { SnoozeMenu, formatReturn } from "./inbox/snooze.tsx"
import type { Theme } from "../theme/themes.ts"
import { firstWords } from "./inbox/split.tsx"
import { arrivedAt, describe, subjectOf, updateOf } from "./inbox/words.ts"

type InboxTab = "unread" | "all" | "snoozed"

/** Narrower screens only have room for the list. */
const WIDE = 100
/** Looking at a notification for this long counts as reading it. */
const READ_MS = 1000

export function InboxScreen() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const [tab, setTab] = useMemory<InboxTab>("inbox.tab", "unread")
  const visible = inbox(ws, now)
  return (
    <Screen
      title={[
        { text: "▼ ", fg: theme.accent },
        { text: "Inbox", bold: true },
      ]}
      tabs={[
        { id: "unread", name: "Unread", count: visible.filter((item) => item.readAt === null).length },
        { id: "all", name: "All", count: visible.length },
        { id: "snoozed", name: "Snoozed", count: snoozedNotifications(ws, now).length },
      ]}
      tab={tab}
      onTab={(next) => {
        ui.memory.delete("inbox.kept")
        setTab(next as InboxTab)
      }}
    >
      <Notifications key={tab} tab={tab} />
    </Screen>
  )
}

function Notifications({ tab }: { tab: InboxTab }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const wide = useSize().width >= WIDE
  const { clock } = useRenderer()
  const visible = inbox(ws, now)
  // A notification that was just read stays in the unread list until the user leaves it, so rows do not vanish while
  // reading. Opening one and coming back does not count as leaving.
  const [kept, setKept] = useState(() => (ui.memory.get("inbox.kept") as ReadonlySet<string> | undefined) ?? new Set())
  useEffect(() => void ui.memory.delete("inbox.kept"), [ui])
  const items =
    tab === "snoozed"
      ? snoozedNotifications(ws, now)
      : visible.filter((item) => tab === "all" || item.readAt === null || kept.has(item.id))
  const { index, point } = useCursor(
    items.map((item) => item.id),
    useMemory(`inbox.${tab}.cursor`, START),
  )
  const item = items[index]
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const replying = item !== undefined && replyingTo === item.id
  const comment = ws.get("comments", item?.commentId)
  const update = item && updateOf(ws, item)
  const read = visible.filter((entry) => entry.readAt !== null)
  const unread = visible.filter((entry) => entry.readAt === null)
  const issueId = ws.get("issues", item?.issueId)?.id

  const setRead = (ids: string[], value: boolean) => {
    setKept((current) => new Set([...current, ...ids]))
    markRead(ws, ids, value)
  }
  useEffect(() => {
    // A snoozed notification has to come back unread.
    if (!item || !wide || tab === "snoozed") return
    const timer = clock.setTimeout(() => setRead([item.id], true), READ_MS)
    return () => clock.clearTimeout(timer)
  }, [item?.id, wide])

  const open = (target: Notification) => {
    const subject = subjectOf(ws, theme, target)
    if (tab !== "snoozed") setRead([target.id], true)
    if (!subject) return ui.toast("What this was about no longer exists", { tone: "danger" })
    ui.memory.set("inbox.kept", new Set([...kept, target.id]))
    ui.go(subject.route)
  }
  const reply = (text: string): boolean => {
    const saved = ui.perform(() => {
      if (comment)
        addComment(ws, { subject: comment.subject, subjectId: comment.subjectId, body: text, parentId: comment.id })
      else if (update) addComment(ws, { subject: "update", subjectId: update.id, body: text })
      else addComment(ws, { subject: "issue", subjectId: issueId!, body: text })
    })
    if (saved) {
      setReplyingTo(null)
      setRead([item!.id], true)
    }
    return saved
  }

  useIssueCommands(issueId ? [issueId] : [])
  useCommands(
    [
      {
        id: "inbox.open",
        title: "Open and mark as read",
        keys: ["return"],
        hint: "open",
        group: "Inbox",
        when: item !== undefined,
        run: () => open(item!),
      },
      {
        id: "inbox.clear",
        title: "Clear",
        keys: ["e", "delete"],
        hint: "clear",
        group: "Inbox",
        when: item !== undefined,
        run: () => ui.perform(() => archiveNotifications(ws, [item!.id])),
      },
      {
        id: "inbox.snooze",
        title: "Snooze",
        keys: ["h"],
        hint: "snooze",
        group: "Inbox",
        when: item !== undefined,
        run: () =>
          ui.open(
            <SnoozeMenu
              title="Snooze until"
              onPick={(until) => ui.perform(() => snoozeNotifications(ws, [item!.id], until))}
            />,
          ),
      },
      {
        id: "inbox.read",
        title: item?.readAt === null ? "Mark as read" : "Mark as unread",
        keys: ["u"],
        hint: item?.readAt === null ? "read" : "unread",
        group: "Inbox",
        when: item !== undefined && tab !== "snoozed",
        run: () => setRead([item!.id], item!.readAt === null),
      },
      {
        id: "inbox.wake",
        title: "Bring back now",
        keys: ["u"],
        hint: "unsnooze",
        group: "Inbox",
        when: item !== undefined && tab === "snoozed",
        run: () => ui.perform(() => snoozeNotifications(ws, [item!.id], null)),
      },
      {
        id: "inbox.reply",
        title: comment ? "Reply" : "Write a comment",
        keys: ["r"],
        hint: comment ? "reply" : "comment",
        group: "Inbox",
        when: comment !== undefined || update !== undefined || issueId !== undefined,
        run: () => setReplyingTo(item!.id),
      },
      {
        id: "inbox.read-all",
        title: "Mark all as read",
        keys: ["shift+u"],
        group: "Inbox",
        when: unread.length > 0,
        run: () => {
          markRead(
            ws,
            unread.map((entry) => entry.id),
            true,
          )
          setKept(new Set())
          ui.toast(`Marked ${plural(unread.length, "notification")} as read`)
        },
      },
      {
        id: "inbox.clear-read",
        title: "Clear everything that is read",
        keys: ["shift+e"],
        group: "Inbox",
        when: read.length > 0,
        run: () =>
          ui.perform(() =>
            archiveNotifications(
              ws,
              read.map((entry) => entry.id),
            ),
          ),
      },
    ],
    { priority: 2 },
  )

  if (!item) return <Nothing tab={tab} read={read.length} />
  const context = (
    <NotificationContext
      key={item.id}
      item={item}
      replying={replying}
      onReply={reply}
      onCancel={() => setReplyingTo(null)}
    />
  )
  if (!wide && replying) return context
  return (
    <Split pane={wide && context} from={WIDE} share={0.45} min={44}>
      <NotificationList items={items} cursor={index} tab={tab} onPoint={point} onOpen={open} />
    </Split>
  )
}

function Nothing({ tab, read }: { tab: InboxTab; read: number }) {
  if (tab === "snoozed")
    return (
      <Calm
        title="Nothing is snoozed"
        text="Press h on a notification to see it again when you have time for it."
        keys={[["tab", "unread"]]}
      />
    )
  return (
    <Calm
      title="All caught up"
      text="Nobody is waiting for you. Enjoy the quiet."
      keys={[
        ["g m", "my issues"],
        ...(tab === "unread" && read > 0 ? [["tab", `${read} read`] as [string, string]] : []),
      ]}
    />
  )
}

type Row = { kind: "gap" } | { kind: "day"; name: string } | { kind: "item"; item: Notification; second: boolean }

function dayName(at: number, today: string): string {
  const date = toDate(at)
  const days = daysBetween(today, date)
  if (days === 0) return "Today"
  if (days === 1) return "Tomorrow"
  if (days === -1) return "Yesterday"
  if (weekStart(date) === weekStart(today)) return "This week"
  return days < 0 ? "Earlier" : "Later"
}

interface NotificationListProps {
  items: Notification[]
  cursor: number
  tab: InboxTab
  onPoint: (id: string) => void
  onOpen: (item: Notification) => void
}

function NotificationList({ items, cursor, tab, onPoint, onOpen }: NotificationListProps) {
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const today = useToday()
  const { width, height } = useSize()
  const rows: Row[] = []
  let day = ""
  for (const item of items) {
    const name = dayName(arrivedAt(item), today)
    if (name !== day) rows.push(...(day ? [{ kind: "gap" } as const] : []), { kind: "day", name })
    day = name
    rows.push({ kind: "item", item, second: false }, { kind: "item", item, second: true })
  }
  const current = items[cursor]
  return (
    <VirtualList
      count={rows.length}
      cursor={rows.findIndex((row) => row.kind === "item" && row.item === current)}
      width={width}
      height={height}
      render={(index, inner) => {
        const row = rows[index]!
        if (row.kind === "gap") return <Line width={inner} segs={[]} />
        if (row.kind === "day")
          return (
            <Line
              width={inner}
              segs={[
                { text: `  ${row.name} `, fg: theme.faint },
                { text: "─", grow: true, fill: true, fg: theme.line },
                { text: " " },
              ]}
            />
          )
        const { item, second } = row
        const on = item === current
        const time = tab === "snoozed" ? formatReturn(item.snoozedUntil!, now) : formatAge(arrivedAt(item), now)
        return (
          <Line
            width={inner}
            bg={on ? theme.cursor : undefined}
            onClick={() => onPoint(item.id)}
            onDoubleClick={() => onOpen(item)}
            segs={second ? subjectLine(ws, theme, item) : eventLine(ws, theme, item, { on, today, time })}
          />
        )
      }}
    />
  )
}

/** The first row: who did what, the first words of a comment, and when. */
function eventLine(
  ws: Workspace,
  theme: Theme,
  item: Notification,
  { on, today, time }: { on: boolean; today: string; time: string },
): Segs {
  const unread = item.readAt === null
  const { icon, text } = describe(ws, theme, item, today)
  const comment = item.kind === "reaction" ? undefined : ws.get("comments", item.commentId)
  const words = comment ? firstWords(comment.body) : ""
  return [
    { text: unread ? "▌" : " ", fg: theme.accent },
    { text: on ? "▸" : " ", fg: theme.accent, bold: true },
    { ...icon, width: 2 },
    { text, fg: unread ? theme.text : theme.soft, bold: unread },
    { text: words ? "  " : "" },
    { text: words, fg: theme.faint, grow: true },
    { text: ` ${time} `, fg: unread ? theme.soft : theme.faint },
  ]
}

/** The second row: what it is about. */
function subjectLine(ws: Workspace, theme: Theme, item: Notification): Segs {
  const unread = item.readAt === null
  const subject = subjectOf(ws, theme, item)
  return [
    { text: unread ? "▌" : " ", fg: theme.accent },
    { text: "   " },
    ...(subject
      ? [subject.mark, { text: " " }, { text: subject.title, fg: unread ? theme.text : theme.soft, grow: true }]
      : [{ text: "No longer exists", fg: theme.faint, grow: true }]),
    { text: " " },
  ]
}
