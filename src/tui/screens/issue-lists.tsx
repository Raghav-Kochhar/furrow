// Screens that are one list of issues: a team, my issues, a saved view, a label, a person.

import { isFavorite, toggleFavorite, updateView } from "../../core/actions/organize.ts"
import {
  categoryOf,
  currentCycle,
  cycleName,
  cycleIssues,
  firstStatus,
  isLive,
  isOpen,
  progressOf,
} from "../../core/model.ts"
import { matchesFilter } from "../../core/query.ts"
import type { Display, FilterRule, StatusCategory } from "../../core/schema.ts"
import { daysBetween, plural } from "../../core/util.ts"
import { useServices, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { avatarSeg, progressSegs } from "../kit/glyphs.ts"
import type { Segs } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { IssueBrowser } from "../issues/browser.tsx"
import type { Route } from "../state.ts"

type RouteOf<N extends Route["name"]> = Extract<Route, { name: N }>

export function TeamIssues({ route }: { route: RouteOf<"issues"> }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const team = ws.get("teams", route.teamId)!
  const own = ws.where("issues", "teamId", team.id).filter(isLive)
  const types: Record<RouteOf<"issues">["tab"], StatusCategory[]> = {
    active: ["unstarted", "started", "completed", "canceled"],
    backlog: ["backlog"],
    all: ["backlog", "unstarted", "started", "completed", "canceled"],
  }
  const openIn = (tab: RouteOf<"issues">["tab"]) =>
    own.filter((issue) => types[tab].includes(categoryOf(ws, issue)) && isOpen(ws, issue)).length
  const cycle = team.cycles ? currentCycle(ws, team.id, today) : undefined
  const progress = cycle && progressOf(ws, cycleIssues(ws, cycle.id))
  const meta: Segs =
    cycle && progress
      ? [
          { text: `${cycleName(cycle)}  `, fg: theme.soft, onClick: () => ui.go({ name: "cycle", cycleId: cycle.id }) },
          ...progressSegs(theme, progress, 12).map((seg) => ({ ...seg, drop: 1 })),
          { text: `  ${plural(daysBetween(today, cycle.endDate) + 1, "day")} left`, fg: theme.faint, drop: 2 },
        ]
      : []
  return (
    <Screen
      title={[
        { text: "■ ", fg: theme.hues[team.hue] },
        { text: team.name, bold: true },
      ]}
      tabs={(["active", "backlog", "all"] as const).map((id) => ({
        id,
        name: { active: "Active", backlog: "Backlog", all: "All" }[id],
        count: openIn(id),
      }))}
      tab={route.tab}
      onTab={(tab) => ui.replace({ ...route, tab: tab as RouteOf<"issues">["tab"] })}
      meta={meta}
    >
      <IssueBrowser
        key={`${team.id}.${route.tab}`}
        id={`issues.${team.id}.${route.tab}`}
        scope={[
          { field: "team", op: "is", values: [team.id] },
          { field: "category", op: "is", values: types[route.tab] },
        ]}
        teamId={team.id}
        defaults={route.tab === "backlog" ? { statusId: firstStatus(ws, team.id, "backlog")!.id } : undefined}
        empty={{ title: "Nothing here yet", text: `Issues of ${team.name} show up here.` }}
      />
    </Screen>
  )
}

export function MyIssues({ route }: { route: RouteOf<"mine"> }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const me = ws.me
  const scopes: Record<RouteOf<"mine">["tab"], FilterRule[]> = {
    assigned: [{ field: "assignee", op: "is", values: ["me"] }],
    created: [{ field: "creator", op: "is", values: ["me"] }],
    subscribed: [
      { field: "subscriber", op: "is", values: ["me"] },
      { field: "assignee", op: "not", values: ["me"] },
    ],
  }
  const count = (tab: RouteOf<"mine">["tab"]) => {
    const filter = { match: "all", rules: scopes[tab] } as const
    return ws
      .all("issues")
      .filter((issue) => isLive(issue) && isOpen(ws, issue) && matchesFilter(ws, issue, filter, today)).length
  }
  return (
    <Screen
      title={[avatarSeg(theme, me), { text: " My issues", bold: true }]}
      tabs={(["assigned", "created", "subscribed"] as const).map((id) => ({
        id,
        name: { assigned: "Assigned", created: "Created", subscribed: "Watching" }[id],
        count: count(id),
      }))}
      tab={route.tab}
      onTab={(tab) => ui.replace({ ...route, tab: tab as RouteOf<"mine">["tab"] })}
    >
      <IssueBrowser
        key={route.tab}
        id={`mine.${route.tab}`}
        scope={scopes[route.tab]}
        teamId={null}
        defaults={route.tab === "assigned" ? { assigneeId: me.id } : undefined}
        empty={{ title: "Nothing on your plate", text: "Issues assigned to you show up here." }}
      />
    </Screen>
  )
}

export function SavedView({ route }: { route: RouteOf<"view"> }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const view = ws.get("views", route.viewId)
  const starred = isFavorite(ws, route.viewId)
  useCommands([
    {
      id: "view.favorite",
      title: starred ? "Remove this view from favorites" : "Add this view to favorites",
      keys: [],
      group: "View",
      when: view !== undefined,
      run: () => ui.perform(() => toggleFavorite(ws, "view", route.viewId)),
    },
  ])
  if (!view) return <Empty title="This view is gone" text="It was deleted." />
  const team = ws.get("teams", view.teamId)
  return (
    <Screen
      title={[
        { text: "◇ ", fg: theme.hues[view.hue] },
        { text: view.name, bold: true },
        starred && { text: " ★", fg: theme.accent },
        { text: `  ${view.description}`, fg: theme.faint, drop: 1 },
      ]}
      meta={[{ text: team?.name ?? "All teams", fg: theme.soft }]}
    >
      <IssueBrowser
        key={view.id}
        id={`view.${view.id}`}
        scope={view.teamId ? [{ field: "team", op: "is", values: [view.teamId] }] : []}
        teamId={view.teamId}
        filter={view.filter}
        display={view.display}
        onSave={(filter, display) => ui.perform(() => updateView(ws, view.id, { filter, display }))}
        empty={{ title: "Nothing matches this view", text: "Issues appear as soon as they fit its filters." }}
      />
    </Screen>
  )
}

const BY_STATUS: Partial<Display> = { completed: "month" }

export function LabelIssues({ route }: { route: RouteOf<"label"> }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const label = ws.get("labels", route.labelId)
  if (!label) return <Empty title="This label is gone" text="It was deleted." />
  return (
    <Screen
      title={[
        { text: "• ", fg: theme.hues[label.hue] },
        { text: label.name, bold: true },
        { text: "  label", fg: theme.faint },
      ]}
    >
      <IssueBrowser
        key={label.id}
        id={`label.${label.id}`}
        scope={[{ field: "label", op: "is", values: [label.id] }]}
        teamId={label.teamId}
        display={BY_STATUS}
        defaults={{ labelIds: [label.id] }}
        empty={{ title: "Nothing has this label", text: "Press l on an issue to add labels." }}
      />
    </Screen>
  )
}

export function PersonIssues({ route }: { route: RouteOf<"person"> }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const user = ws.get("users", route.userId)
  if (!user) return <Empty title="This person is gone" text="They are no longer in the workspace." />
  return (
    <Screen
      title={[
        avatarSeg(theme, user),
        { text: ` ${user.name}`, bold: true },
        { text: `  ${user.title}`, fg: theme.faint },
      ]}
    >
      <IssueBrowser
        key={user.id}
        id={`person.${user.id}`}
        scope={[{ field: "assignee", op: "is", values: [user.id] }]}
        teamId={null}
        display={BY_STATUS}
        defaults={{ assigneeId: user.id }}
        empty={{ title: "Nothing assigned", text: `${user.name} has no issues right now.` }}
      />
    </Screen>
  )
}
