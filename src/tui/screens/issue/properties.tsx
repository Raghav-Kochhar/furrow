// The properties of an issue with their values, for the panel next to the page and the rows under a title.

import { useRef, useState, type ReactNode } from "react"
import { setSubscribed } from "../../../core/actions/issues.ts"
import { cycleName, estimateName, isOpen, issueLabels, statusOf } from "../../../core/model.ts"
import { repeatName } from "../../../core/repeat.ts"
import type { Issue } from "../../../core/schema.ts"
import { DAY, HOUR, formatDate, formatDue, plural, toDate } from "../../../core/util.ts"
import { useNow, useServices, useSize, useTheme, useToday } from "../../context.tsx"
import { ago } from "../../issues/activity.tsx"
import { useGlow } from "../../issues/list.tsx"
import {
  AssigneePicker,
  CyclePicker,
  DuePicker,
  EstimatePicker,
  LabelPicker,
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  RepeatPicker,
  StatusPicker,
} from "../../issues/pickers.tsx"
import { avatarSeg, dueSeg, prioritySegs, projectGlyph, statusSeg } from "../../kit/glyphs.ts"
import { Line, textWidth, type Seg } from "../../kit/line.tsx"
import { mix } from "../../theme/color.ts"

/** The cells of the panel, with its border. */
export const PANEL_WIDTH = 35

interface Property {
  name: string
  /** The key that changes it. A capital letter means shift, because the panel has no room for the word. */
  keys: string
  /** Pieces that stay together when the value needs more than one line. Empty when there is no value. */
  parts: Seg[][]
  /** Shown in place of a value. */
  none: string
  /** Opens the menu that changes it. */
  change: () => void
}

function useProperties(issue: Issue): Property[] {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const ids = [issue.id]
  const team = ws.get("teams", issue.teamId)!
  const status = statusOf(ws, issue)
  const assignee = ws.get("users", issue.assigneeId)
  const cycle = ws.get("cycles", issue.cycleId)
  const project = ws.get("projects", issue.projectId)
  const milestone = ws.get("milestones", issue.milestoneId)
  const open = (menu: ReactNode) => () => ui.open(menu)
  const due = issue.dueDate
  const date = due && formatDate(due, today)
  return [
    {
      name: "Status",
      keys: "s",
      parts: [[statusSeg(ws, theme, status), { text: ` ${status.name}` }]],
      none: "",
      change: open(<StatusPicker ids={ids} />),
    },
    {
      name: "Priority",
      keys: "p",
      parts: issue.priority === 0 ? [] : [prioritySegs(theme, issue.priority)],
      none: "None",
      change: open(<PriorityPicker ids={ids} />),
    },
    {
      name: "Assignee",
      keys: "a",
      parts: assignee ? [[avatarSeg(theme, assignee), { text: ` ${assignee.name}` }]] : [],
      none: "Nobody",
      change: open(<AssigneePicker ids={ids} />),
    },
    {
      name: "Labels",
      keys: "l",
      parts: issueLabels(ws, issue).map((label) => [{ text: "•", fg: theme.hues[label.hue] }, { text: label.name }]),
      none: "None",
      change: open(<LabelPicker ids={ids} />),
    },
    ...(team.estimates === "none"
      ? []
      : [
          {
            name: "Estimate",
            keys: "e",
            parts: issue.estimate === null ? [] : [[{ text: estimateText(team.estimates, issue.estimate) }]],
            none: "None",
            change: open(<EstimatePicker ids={ids} />),
          },
        ]),
    {
      name: "Due",
      keys: "d",
      parts: due
        ? [
            [
              dueSeg(theme, due, today, isOpen(ws, issue)),
              ...(formatDue(due, today) === date ? [] : [{ text: `  ${date}`, fg: theme.faint }]),
            ],
          ]
        : [],
      none: "No date",
      change: open(<DuePicker ids={ids} />),
    },
    {
      name: "Repeats",
      keys: "D",
      parts: issue.repeat ? [[{ text: repeatName(issue.repeat) }]] : [],
      none: "Never",
      change: open(<RepeatPicker ids={ids} />),
    },
    ...(team.cycles
      ? [
          {
            name: "Cycle",
            keys: "C",
            parts: cycle ? [[{ text: cycleName(cycle) }]] : [],
            none: "None",
            change: open(<CyclePicker ids={ids} />),
          },
        ]
      : []),
    {
      name: "Project",
      keys: "P",
      parts: project ? [[projectGlyph(theme, project), { text: ` ${project.name}` }]] : [],
      none: "None",
      change: open(<ProjectPicker ids={ids} />),
    },
    {
      name: "Milestone",
      keys: "M",
      parts: milestone ? [[{ text: milestone.name }]] : [],
      none: "None",
      change: open(<MilestonePicker ids={ids} />),
    },
  ]
}

function estimateText(scale: Parameters<typeof estimateName>[0], value: number): string {
  return scale === "shirt" ? `Size ${estimateName(scale, value)}` : plural(value, "point")
}

/** Lays pieces out one after another, on as many lines as they need. */
function flow(parts: Seg[][], width: number, gap: number): Seg[][] {
  const lines: Seg[][] = []
  let used = Infinity
  for (const part of parts) {
    const cells = part.reduce((sum, seg) => sum + textWidth(seg.text), 0)
    if (used + gap + cells > width) {
      lines.push(part)
      used = cells
    } else {
      lines.at(-1)!.push({ text: " ".repeat(gap) }, ...part)
      used += gap + cells
    }
  }
  return lines
}

/** The properties that have a value, in at most two rows. */
export function PropertyRows({ issue, width }: { issue: Issue; width: number }) {
  const theme = useTheme()
  const parts = useProperties(issue).flatMap(({ name, parts: own, change }) =>
    own.map((part): Seg[] => [
      ...(name === "Due" ? [{ text: "Due ", fg: theme.faint, onClick: change }] : []),
      ...part.map((seg) => ({ ...seg, onClick: change })),
    ]),
  )
  return flow(parts, width, 3)
    .slice(0, 2)
    .map((segs, i) => <Line key={i} width={width} segs={segs} />)
}

const NAME_WIDTH = 10
/** Blank cells between the border and the text. */
const PADDING = 2
/** A space, the key and a space. */
const KEY_WIDTH = 3

/** All properties with the keys that change them. A click on a row opens its menu. */
export function PropertyPanel({ issue }: { issue: Issue }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const today = useToday()
  const { height } = useSize()
  const light = useGlow()(issue.id)
  const properties = useProperties(issue)
  const inner = PANEL_WIDTH - 1
  const watchers = issue.subscriberIds.flatMap((id) => ws.get("users", id) ?? [])
  const watching = issue.subscriberIds.includes(ws.me.id)
  const avatars = watchers.slice(0, 5).map((user) => [avatarSeg(theme, user), { text: "" }])
  const rest = watchers.length - avatars.length

  const day = (at: number) => formatDate(toDate(at), today)
  const finishedAt = issue.completedAt ?? issue.canceledAt
  const facts: [name: string, value: string][] = [
    ["Author", ws.get("users", issue.creatorId)!.name],
    ["Created", day(issue.createdAt)],
    ["Updated", ago(issue.updatedAt, now)],
    ...(issue.startedAt ? [["Started", day(issue.startedAt)] as [string, string]] : []),
    ...(finishedAt ? [[issue.completedAt ? "Finished" : "Canceled", day(finishedAt)] as [string, string]] : []),
    ...(issue.startedAt && finishedAt ? [["Took", duration(finishedAt - issue.startedAt)] as [string, string]] : []),
  ]
  return (
    <box
      width={PANEL_WIDTH}
      height={height}
      flexDirection="column"
      flexShrink={0}
      border={["left"]}
      borderColor={theme.line}
      overflow="hidden"
    >
      <Line width={inner} segs={[]} />
      {properties.map((property) => (
        <PropertyLines key={property.name} property={property} light={light} width={inner} />
      ))}
      <Line width={inner} segs={[]} />
      <PropertyLines
        width={inner}
        light={light}
        property={{
          name: "Watchers",
          keys: "w",
          parts: rest > 0 ? [...avatars, [{ text: `+${rest}`, fg: theme.faint }]] : avatars,
          none: "Nobody",
          change: () => ui.perform(() => setSubscribed(ws, [issue.id], !watching)),
        }}
      />
      <Line width={inner} segs={[]} />
      {facts.map(([name, value]) => (
        <Line
          key={name}
          width={inner}
          segs={[
            { text: "", width: PADDING },
            { text: name, width: NAME_WIDTH, fg: theme.faint },
            { text: value, grow: true, fg: theme.faint },
          ]}
        />
      ))}
    </box>
  )
}

function duration(ms: number): string {
  return ms < DAY ? plural(Math.max(1, Math.round(ms / HOUR)), "hour") : plural(Math.round(ms / DAY), "day")
}

/** One property. It lights up when another process just changed its value. */
function PropertyLines({ property, light, width }: { property: Property; light: number; width: number }) {
  const theme = useTheme()
  const [hover, setHover] = useState(false)
  const { name, keys, parts, none, change } = property
  const value = JSON.stringify(parts)
  const seen = useRef({ value, changed: false })
  if (seen.current.value !== value) seen.current = { value, changed: light > 0 }
  const base = hover ? theme.hover : theme.bg
  const bg = seen.current.changed ? mix(base, theme.accent, light * 0.45) : base
  const room = width - PADDING - NAME_WIDTH - KEY_WIDTH
  const lines = parts.length > 0 ? flow(parts, room, 1) : [[{ text: none, fg: theme.faint }]]
  return lines.map((segs, i) => (
    <Line
      key={i}
      width={width}
      bg={bg}
      onClick={change}
      onHover={setHover}
      segs={[
        { text: "", width: PADDING },
        { text: i === 0 ? name : "", width: NAME_WIDTH, fg: theme.soft },
        ...segs.slice(0, -1),
        { ...segs.at(-1)!, grow: true },
        { text: i === 0 ? ` ${keys}` : "", width: KEY_WIDTH, fg: theme.faint },
      ]}
    />
  ))
}
