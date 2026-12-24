import { useState } from "react"
import { triageIssues } from "../core/actions/issues.ts"
import { favorites, unreadCount } from "../core/actions/organize.ts"
import { currentCycle, cycleName, isLive, isOpen, issueKey } from "../core/model.ts"
import type { Favorite } from "../core/schema.ts"
import { clamp, toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { useMemory, useNow, useRoute, useServices, useTheme, useWorkspace } from "./context.tsx"
import { ScopeContext, useCommands } from "./keys.tsx"
import { initiativeGlyph, projectGlyph, statusSeg } from "./kit/glyphs.ts"
import { Line, type Seg } from "./kit/line.tsx"
import { VirtualList } from "./kit/virtual-list.tsx"
import type { Route } from "./state.ts"
import type { Theme } from "./theme/themes.ts"

export const SIDEBAR_WIDTH = 27

type Item =
  | { kind: "space" }
  | { kind: "heading"; name: string }
  | {
      kind: "link"
      name: string
      route: Route
      icon: Seg
      count?: number
      strong?: boolean
      depth: number
      teamId?: string
      open?: boolean
    }

export function favoriteItem(
  ws: Workspace,
  theme: Theme,
  favorite: Favorite,
): { name: string; route: Route; icon: Seg } | null {
  const id = favorite.targetId
  switch (favorite.kind) {
    case "view": {
      const view = ws.get("views", id)
      return view
        ? { name: view.name, route: { name: "view", viewId: id }, icon: { text: "◇", fg: theme.hues[view.hue] } }
        : null
    }
    case "project": {
      const project = ws.get("projects", id)
      return project
        ? {
            name: project.name,
            route: { name: "project", projectId: id, tab: "overview" },
            icon: projectGlyph(theme, project),
          }
        : null
    }
    case "cycle": {
      const cycle = ws.get("cycles", id)
      const team = ws.get("teams", cycle?.teamId)
      return cycle && team
        ? {
            name: `${team.key} ${cycleName(cycle)}`,
            route: { name: "cycle", cycleId: id },
            icon: { text: "◔", fg: theme.hues[team.hue] },
          }
        : null
    }
    case "issue": {
      const issue = ws.get("issues", id)
      const status = ws.get("statuses", issue?.statusId)
      return issue && status
        ? {
            name: `${issueKey(ws, issue)} ${issue.title}`,
            route: { name: "issue", issueId: id },
            icon: statusSeg(ws, theme, status),
          }
        : null
    }
    case "document": {
      const document = ws.get("documents", id)
      return document
        ? {
            name: document.title,
            route: { name: "document", documentId: id },
            icon: { text: "≡", fg: theme.hues[document.hue] },
          }
        : null
    }
    case "initiative": {
      const initiative = ws.get("initiatives", id)
      return initiative
        ? {
            name: initiative.name,
            route: { name: "initiative", initiativeId: id },
            icon: initiativeGlyph(theme, initiative),
          }
        : null
    }
    case "label": {
      const label = ws.get("labels", id)
      return label
        ? { name: label.name, route: { name: "label", labelId: id }, icon: { text: "•", fg: theme.hues[label.hue] } }
        : null
    }
  }
}

function buildItems(ws: Workspace, theme: Theme, now: number, closedTeams: ReadonlySet<string>): Item[] {
  const quiet = (text: string): Seg => ({ text, fg: theme.faint })
  const link = (
    name: string,
    route: Route,
    icon: Seg,
    extra: { count?: number; strong?: boolean; depth?: number } = {},
  ): Item => ({ kind: "link", name, route, icon, depth: 0, ...extra })
  const unread = unreadCount(ws, now)
  const mine = ws.where("issues", "assigneeId", ws.me.id).filter((issue) => isLive(issue) && isOpen(ws, issue)).length
  const saved = favorites(ws).flatMap((favorite): Item[] => {
    const item = favoriteItem(ws, theme, favorite)
    return item ? [link(item.name, item.route, item.icon)] : []
  })
  const teams = ws
    .all("teams")
    .toSorted((a, b) => a.position - b.position)
    .flatMap((team): Item[] => {
      const open = !closedTeams.has(team.id)
      const waiting = team.triage ? triageIssues(ws, team.id, now).length : 0
      const cycle = team.cycles ? currentCycle(ws, team.id, toDate(now)) : undefined
      return [
        {
          kind: "link",
          name: team.name,
          route: { name: "issues", teamId: team.id, tab: "active" },
          icon: { text: open ? "▾" : "▸", fg: theme.hues[team.hue] },
          depth: 0,
          teamId: team.id,
          open,
        },
        ...(open
          ? [
              ...(team.triage
                ? [
                    link("Triage", { name: "triage", teamId: team.id }, quiet("◈"), {
                      depth: 1,
                      count: waiting,
                      strong: waiting > 0,
                    }),
                  ]
                : []),
              link("Issues", { name: "issues", teamId: team.id, tab: "active" }, quiet("◧"), { depth: 1 }),
              ...(cycle
                ? [link(cycleName(cycle), { name: "cycle", cycleId: cycle.id }, quiet("◔"), { depth: 1 })]
                : []),
              link("Projects", { name: "projects", teamId: team.id }, quiet("▤"), { depth: 1 }),
            ]
          : []),
      ]
    })
  return [
    link(
      "Inbox",
      { name: "inbox" },
      { text: "▼", fg: unread ? theme.accent : theme.faint },
      { count: unread, strong: unread > 0 },
    ),
    link("My issues", { name: "mine", tab: "assigned" }, quiet("●"), { count: mine }),
    link("Search", { name: "search" }, quiet("⌕")),
    { kind: "space" },
    link("Initiatives", { name: "initiatives" }, quiet("◈")),
    link("Projects", { name: "projects", teamId: null }, quiet("▤")),
    link("Roadmap", { name: "roadmap" }, quiet("▭")),
    link("Views", { name: "views" }, quiet("◇")),
    link("Documents", { name: "documents" }, quiet("≡")),
    link("Insights", { name: "insights" }, quiet("▥")),
    ...(saved.length ? [{ kind: "space" } as const, { kind: "heading", name: "Favorites" } as const, ...saved] : []),
    { kind: "space" },
    { kind: "heading", name: "Teams" },
    ...teams,
  ]
}

const sameRoute = (a: Route, b: Route): boolean => {
  const strip = ({ ...route }: Route & { tab?: string; section?: string }) => {
    delete route.tab
    delete route.section
    return JSON.stringify(route)
  }
  return strip(a) === strip(b)
}

/** The list of places on the left. `b` moves the keyboard into it. */
export function Sidebar({ height, focused }: { height: number; focused: boolean }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const route = useRoute()
  // A long list of open teams pushes the rest out of view, so only the first two start open.
  const [closedTeams, setClosedTeams] = useMemory<ReadonlySet<string>>(
    "sidebar.closed",
    new Set(
      ws
        .all("teams")
        .toSorted((a, b) => a.position - b.position)
        .slice(2)
        .map((team) => team.id),
    ),
  )
  // Null until the user moves: the keyboard enters the sidebar at the current screen.
  const [cursor, setCursor] = useState<number | null>(null)
  const items = buildItems(ws, theme, now, closedTeams)
  const links = items.flatMap((item, i) => (item.kind === "link" ? [i] : []))
  const activeIndex = items.findIndex((item) => item.kind === "link" && !item.teamId && sameRoute(item.route, route))
  const position = clamp(cursor ?? links.indexOf(activeIndex), 0, links.length - 1)
  const current = items[links[position]!]

  const toggle = (teamId: string) =>
    setClosedTeams((closed) => {
      const next = new Set(closed)
      if (!next.delete(teamId)) next.add(teamId)
      return next
    })
  const leave = () => {
    setCursor(null)
    ui.focusSidebar(false)
  }
  const activate = (item: Item | undefined) => {
    if (item?.kind !== "link") return
    if (item.teamId) return toggle(item.teamId)
    leave()
    ui.go(item.route)
  }
  return (
    <ScopeContext.Provider value="sidebar">
      <SidebarKeys
        onMove={(by) => setCursor(clamp(position + by, 0, links.length - 1))}
        onOpen={() => activate(current)}
        onLeave={leave}
      />
      <box flexDirection="column" width={SIDEBAR_WIDTH} height={height} backgroundColor={theme.side}>
        <Line
          width={SIDEBAR_WIDTH}
          segs={[
            { text: " ≋ ", fg: theme.accent, bold: true },
            { text: ws.setting("workspaceName", "Furrow"), bold: true, grow: true },
          ]}
        />
        <Line width={SIDEBAR_WIDTH} segs={[]} />
        <VirtualList
          count={items.length}
          cursor={focused ? links[position]! : activeIndex}
          width={SIDEBAR_WIDTH}
          height={height - 2}
          render={(index, width) => {
            const item = items[index]!
            if (item.kind === "space") return <Line width={width} segs={[]} />
            if (item.kind === "heading")
              return <Line width={width} segs={[{ text: ` ${item.name}`, fg: theme.faint }]} />
            const here = focused && index === links[position]
            const active = index === activeIndex
            return (
              <Line
                width={width}
                bg={here ? theme.cursor : active ? theme.bg : undefined}
                onClick={() => activate(item)}
                segs={[
                  { text: active ? "▌" : " ", fg: theme.accent },
                  { text: "  ".repeat(item.depth) },
                  item.icon,
                  { text: " " },
                  {
                    text: item.name,
                    grow: true,
                    bold: item.strong ?? false,
                    fg: active || here || item.strong || item.teamId ? theme.text : theme.soft,
                  },
                  item.count
                    ? { text: ` ${item.count} `, fg: item.strong ? theme.accent : theme.faint }
                    : { text: " " },
                ]}
              />
            )
          }}
        />
      </box>
    </ScopeContext.Provider>
  )
}

function SidebarKeys({
  onMove,
  onOpen,
  onLeave,
}: {
  onMove: (by: number) => void
  onOpen: () => void
  onLeave: () => void
}) {
  useCommands([
    { id: "sidebar.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => onMove(1) },
    { id: "sidebar.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => onMove(-1) },
    { id: "sidebar.open", title: "Open", keys: ["return", "right", "space"], hint: "open", hidden: true, run: onOpen },
    {
      id: "sidebar.leave",
      title: "Back to the screen",
      keys: ["escape", "b", "left"],
      hint: "back",
      hidden: true,
      run: onLeave,
    },
  ])
  return null
}
