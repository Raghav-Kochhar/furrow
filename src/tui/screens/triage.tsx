import { useMemo, type ReactNode } from "react"
import { acceptIssues, snoozeIssues, triageIssues } from "../../core/actions/issues.ts"
import { categoryOf, defaultStatus, isLive, issueKey, issueLabels, statusOf } from "../../core/model.ts"
import type { Issue } from "../../core/schema.ts"
import { formatAge, plural, toDate } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { SizeProvider, useMemory, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useIssueCommands } from "../issues/commands.tsx"
import { IssuePreview } from "../issues/preview.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import { avatarSeg, priorityBar, statusSeg } from "../kit/glyphs.ts"
import { Line, type Seg, type Segs } from "../kit/line.tsx"
import { Calm, Screen, headingSegs } from "../kit/screen.tsx"
import { Split } from "../kit/split.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import type { Theme } from "../theme/themes.ts"
import { SnoozeMenu } from "./inbox/snooze.tsx"
import { firstWords } from "./inbox/split.tsx"
import { AcceptSteps, DeclineDialog, DuplicateSearch, nameOf } from "./triage/dialogs.tsx"
import { similarIssues } from "./triage/similar.ts"

export function TriageScreen({ teamId }: { teamId: string }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const team = ws.get("teams", teamId)!
  const waiting = triageIssues(ws, teamId, now)
  const snoozed = ws
    .where("issues", "teamId", teamId)
    .filter((issue) => isLive(issue) && categoryOf(ws, issue) === "triage" && (issue.snoozedUntil ?? 0) > now).length
  return (
    <Screen
      title={[
        { text: "◈ ", fg: theme.hues[team.hue] },
        { text: team.name, bold: true },
        { text: " Triage", fg: theme.soft },
        { text: `  ${waiting.length} waiting`, fg: waiting.length > 0 ? theme.accent : theme.faint },
      ]}
      meta={snoozed > 0 ? [{ text: `${snoozed} snoozed`, fg: theme.faint }] : []}
    >
      <Waiting teamId={teamId} issues={waiting} />
    </Screen>
  )
}

interface Decision {
  key: string
  name: string
  run: () => void
}

function Waiting({ teamId, issues }: { teamId: string; issues: Issue[] }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const { width, height } = useSize()
  const wide = width >= WIDE
  const { index, point } = useCursor(
    issues.map((issue) => issue.id),
    useMemory(`triage.${teamId}.cursor`, START),
  )
  const [marked, setMarked] = useMemory<ReadonlySet<string>>(`triage.${teamId}.selected`, new Set())
  const issue = issues[index]
  const selected = issues.filter((entry) => marked.has(entry.id)).map((entry) => entry.id)
  const targets = selected.length > 0 ? selected : issue ? [issue.id] : []

  const toggle = (id: string) =>
    setMarked((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const accept = () => ui.perform(() => acceptIssues(ws, targets))
  const acceptWith = () => ui.open(<AcceptSteps teamId={teamId} ids={targets} />)
  const duplicate = () => ui.open(<DuplicateSearch ids={targets} />)
  const decline = () => ui.open(<DeclineDialog ids={targets} />)
  const snooze = () =>
    ui.open(
      <SnoozeMenu
        title={`Snooze ${nameOf(ws, targets)} until`}
        onPick={(until) => ui.perform(() => snoozeIssues(ws, targets, until))}
      />,
    )
  const decisions: Decision[] = [
    { key: "1", name: "Accept", run: accept },
    { key: "2", name: "Accept…", run: acceptWith },
    { key: "3", name: "Duplicate", run: duplicate },
    { key: "4", name: "Decline", run: decline },
    { key: "5", name: "Snooze", run: snooze },
  ]

  useIssueCommands(targets)
  useCommands(
    [
      { id: "triage.accept", title: "Accept", keys: ["1"], run: accept },
      {
        id: "triage.accept-with",
        title: "Accept with details",
        keys: ["2"],
        run: acceptWith,
      },
      { id: "triage.duplicate", title: "Mark as a duplicate", keys: ["3"], run: duplicate },
      { id: "triage.decline", title: "Decline", keys: ["4"], run: decline },
      { id: "triage.snooze", title: "Snooze", keys: ["5"], run: snooze },
      { id: "triage.select", title: "Select", keys: ["x"], hint: "select", run: () => toggle(issue!.id) },
      {
        id: "triage.select-all",
        title: "Select all",
        keys: ["ctrl+a"],
        run: () => setMarked(new Set(issues.map((entry) => entry.id))),
      },
      {
        id: "triage.unselect",
        title: "Clear the selection",
        keys: ["escape"],
        hidden: true,
        when: selected.length > 0,
        run: () => setMarked(new Set()),
      },
      {
        id: "triage.open",
        title: "Open",
        keys: ["return"],
        hint: "open",
        run: () => ui.go({ name: "issue", issueId: issue!.id }),
      },
    ].map((command) => ({ ...command, group: "Triage", when: issue !== undefined && command.when !== false })),
    { priority: 2 },
  )

  if (!issue) return <Finished teamId={teamId} />
  const list = (
    <WaitingList
      issues={issues}
      cursor={index}
      marked={marked}
      onPoint={point}
      onOpen={(id) => ui.go({ name: "issue", issueId: id })}
      onMark={toggle}
    />
  )
  const bar = <DecisionBar teamId={teamId} decisions={decisions} selected={selected.length} />
  if (wide)
    return (
      <Split pane={<Judge key={issue.id} issue={issue} bar={bar} />} from={WIDE} share={0.45} min={44}>
        {list}
      </Split>
    )
  return (
    <>
      <SizeProvider value={{ width, height: height - BAR_ROWS }}>{list}</SizeProvider>
      {bar}
    </>
  )
}

const BAR_ROWS = 2
/** Narrower screens only have room for the list and the choices. */
const WIDE = 100

/** Everything needed for a decision: the issue, what it may be a duplicate of, and the choices. */
function Judge({ issue, bar }: { issue: Issue; bar: ReactNode }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const similar = useMemo(() => similarIssues(ws, issue), [ws, ws.version, issue])
  const similarRows = similar.length > 0 ? similar.length + 2 : 0
  return (
    <box flexDirection="column" width={width} height={height}>
      <SizeProvider value={{ width, height: height - BAR_ROWS - similarRows }}>
        <box width={width} height={height - BAR_ROWS - similarRows} overflow="hidden">
          <IssuePreview issueId={issue.id} />
        </box>
      </SizeProvider>
      {similar.length > 0 && (
        <Line width={width} segs={[{ text: "  " }, ...headingSegs(theme, "Similar open issues")]} />
      )}
      {similar.map((other) => (
        <Line
          key={other.id}
          width={width}
          onClick={() => ui.go({ name: "issue", issueId: other.id })}
          segs={[
            { text: "  " },
            statusSeg(ws, theme, statusOf(ws, other)),
            { text: ` ${issueKey(ws, other)} `, fg: theme.faint },
            { text: other.title, grow: true },
            { text: ` ${formatAge(other.createdAt, now)} `, fg: theme.faint },
          ]}
        />
      ))}
      {similar.length > 0 && <Line width={width} segs={[]} />}
      {bar}
    </box>
  )
}

function DecisionBar({ teamId, decisions, selected }: { teamId: string; decisions: Decision[]; selected: number }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const { width } = useSize()
  const roomy = width >= 72
  // The narrowest split has just enough room for the five names with one cell in front.
  const indent: Seg = { text: width >= 56 ? "  " : " " }
  const buttons = decisions.flatMap(({ key, name, run }, i): Seg[] => [
    { text: i === 0 ? "" : roomy ? "   " : "  " },
    { text: roomy ? ` ${key} ` : key, fg: theme.accent, bold: true, bg: roomy ? theme.line : undefined, onClick: run },
    { text: ` ${name}`, onClick: run },
  ])
  return (
    <>
      <Line width={width} bg={theme.side} segs={[indent, ...buttons]} />
      <Line
        width={width}
        bg={theme.side}
        segs={[
          indent,
          selected > 0
            ? { text: `Applies to ${plural(selected, "selected issue")}`, fg: theme.accent }
            : { text: `Accepted issues go to ${defaultStatus(ws, teamId).name}`, fg: theme.faint },
        ]}
      />
    </>
  )
}

interface WaitingListProps {
  issues: Issue[]
  cursor: number
  marked: ReadonlySet<string>
  onPoint: (id: string) => void
  onOpen: (id: string) => void
  onMark: (id: string) => void
}

function WaitingList({ issues, cursor, marked, onPoint, onOpen, onMark }: WaitingListProps) {
  const ws = useWorkspace()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const keyWidth = Math.max(...issues.map((issue) => issueKey(ws, issue).length))
  return (
    <VirtualList
      count={issues.length}
      cursor={cursor}
      width={width}
      height={height}
      rowHeight={2}
      render={(index, inner) => {
        const issue = issues[index]!
        const on = index === cursor
        const picked = marked.has(issue.id)
        const bg = on ? theme.cursor : picked ? theme.marked : undefined
        const press = { onClick: () => onPoint(issue.id), onDoubleClick: () => onOpen(issue.id) }
        const mark = { onClick: () => onMark(issue.id) }
        return (
          <>
            <Line
              width={inner}
              bg={bg}
              {...press}
              segs={[
                { ...priorityBar(theme, issue.priority), ...mark },
                { text: picked ? "✓" : on ? "▸" : " ", fg: theme.accent, bold: true, ...mark },
                { text: issueKey(ws, issue), width: keyWidth + 1, fg: theme.faint },
                { text: issue.title, bold: on, grow: true },
                { text: formatAge(issue.createdAt, now), width: 5, align: "right", fg: theme.faint },
                { text: " " },
              ]}
            />
            <Line width={inner} bg={bg} {...press} segs={reportLine(ws, theme, issue, keyWidth, inner)} />
          </>
        )
      }}
    />
  )
}

/** Who reported an issue, how it starts, and its labels. */
function reportLine(ws: Workspace, theme: Theme, issue: Issue, keyWidth: number, width: number): Segs {
  const reporter = ws.get("users", issue.creatorId)
  const labels = issueLabels(ws, issue)
  return [
    priorityBar(theme, issue.priority),
    { text: " " },
    { text: "", width: keyWidth + 1 },
    avatarSeg(theme, reporter),
    { text: ` ${reporter?.name.split(" ")[0] ?? "Someone"}`, fg: theme.soft },
    { text: "  " },
    { text: firstWords(issue.description), fg: theme.faint, grow: true },
    ...labels.flatMap((label): Segs => [
      { text: " •", fg: theme.hues[label.hue] },
      width >= 60 && { text: label.name, fg: theme.soft, drop: 1 },
    ]),
    { text: " " },
  ]
}

function Finished({ teamId }: { teamId: string }) {
  const ws = useWorkspace()
  const today = useToday()
  const handled = useMemo(() => handledOn(ws, teamId, today), [ws, ws.version, teamId, today])
  return (
    <Calm
      title="Triage is clear"
      text={
        handled > 0
          ? `You handled ${plural(handled, "issue")} today.`
          : "Every report has an answer. New ones show up here."
      }
      keys={[
        ["g a", "active issues"],
        ["g i", "inbox"],
      ]}
    />
  )
}

/** How many issues the user took out of a team's triage on a day. */
function handledOn(ws: Workspace, teamId: string, date: string): number {
  const decided = ws.all("activities").filter((activity) => {
    if (activity.field !== "statusId" || activity.actorId !== ws.me.id || toDate(activity.createdAt) !== date)
      return false
    const from = ws.get("statuses", activity.from)
    return from?.teamId === teamId && from.category === "triage"
  })
  return new Set(decided.map((activity) => activity.subjectId)).size
}
