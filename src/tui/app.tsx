import type { CliRenderer } from "@opentui/core"
import { KeymapProvider, useKeymap } from "@opentui/keymap/react"
import { createRoot, useTerminalDimensions } from "@opentui/react"
import { useEffect, useState } from "react"
import { maintainCycles } from "../core/actions/cycles.ts"
import { currentCycle, findIssue } from "../core/model.ts"
import { toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { Boundary } from "./boundary.tsx"
import {
  CloseProvider,
  ServicesContext,
  SizeProvider,
  type Services,
  useCurrentTeamId,
  useRoute,
  useServices,
  useSize,
  useTheme,
  useToday,
  useUi,
  useWorkspace,
} from "./context.tsx"
import { ScopeContext, createKeys, listCommands, useCommands, type Keys } from "./keys.tsx"
import { keepDrafts } from "./kit/editor.tsx"
import { Line, wrapText } from "./kit/line.tsx"
import { CreateIssue } from "./overlays/create-issue.tsx"
import { EditInitiative } from "./overlays/edit-initiative.tsx"
import { EditProject } from "./overlays/edit-project.tsx"
import { Help } from "./overlays/help.tsx"
import { NewDocument } from "./overlays/new-document.tsx"
import { Palette } from "./overlays/palette.tsx"
import { ThemePicker } from "./overlays/theme-picker.tsx"
import { syncPullRequests } from "./pull-requests.ts"
import { ScreenFor } from "./screens/index.tsx"
import { SIDEBAR_WIDTH, Sidebar } from "./sidebar.tsx"
import { HOME, UiStore, type Route } from "./state.ts"
import { Splash } from "./splash.tsx"
import { StatusBar, Toasts } from "./status-bar.tsx"
import { Welcome } from "./welcome.tsx"

/** Below this width the sidebar only shows while it has the keyboard. */
const SIDEBAR_MIN_WIDTH = 96
/** The smallest window that every screen fits in. */
const MIN_WIDTH = 40
const MIN_HEIGHT = 12
const SYNC_MS = 400
const TICK_MS = 15_000

export interface AppOptions {
  renderer: CliRenderer
  ws: Workspace
  start?: Route
  /** Plays the opening animation. */
  splash?: boolean
  copy: Services["copy"]
  openUrl: Services["openUrl"]
  editText: Services["editText"]
  /** Gets errors that a screen could not handle. */
  onError?: (error: unknown) => void
  quit: () => void
}

/** Mounts the app on a renderer and starts watching for changes from other processes. */
export function mountApp(options: AppOptions): { ui: UiStore; keymap: Keys; unmount: () => void } {
  const { renderer, ws, copy, openUrl, editText, quit, onError = () => {} } = options
  const { clock } = renderer
  maintainCycles(ws, ws.now())
  const ui = new UiStore(ws, clock, options.start ?? HOME)
  keepDrafts(ws, ui)
  const keymap = createKeys(renderer)
  const syncScope = () => keymap.setData("scope", ui.scope)
  const stops = [ui.subscribe(syncScope), ws.subscribe((commit) => ui.observe(commit))]
  const syncTimer = clock.setInterval(() => ws.sync(), SYNC_MS)
  let day = toDate(ws.now())
  const tickTimer = clock.setInterval(() => {
    ui.tick()
    if (toDate(ws.now()) === day) return
    day = toDate(ws.now())
    maintainCycles(ws, ws.now())
  }, TICK_MS)

  const root = createRoot(renderer)
  const services: Services = { ws, ui, copy, openUrl, editText, quit }
  root.render(
    <ServicesContext.Provider value={services}>
      <KeymapProvider keymap={keymap}>
        <Root splash={options.splash ?? false} onError={onError} />
      </KeymapProvider>
    </ServicesContext.Provider>,
  )
  return {
    ui,
    keymap,
    unmount() {
      for (const save of ui.onQuit) save()
      clock.clearInterval(syncTimer)
      clock.clearInterval(tickTimer)
      for (const stop of stops) stop()
      root.unmount()
    },
  }
}

function Root({ splash, onError }: { splash: boolean; onError: (error: unknown) => void }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const terminal = useTerminalDimensions()
  const width = Math.max(terminal.width, MIN_WIDTH)
  const height = Math.max(terminal.height, MIN_HEIGHT)
  const [ready] = useState(() => ws.setting("me", "") !== "")
  return (
    <SizeProvider value={{ width, height }}>
      <box width={width} height={height} backgroundColor={theme.bg}>
        {ws.setting("me", "") ? <Shell onError={onError} /> : <Welcome />}
        <Overlays />
        <Toasts width={width} bottom={1} />
        {splash && ready && <Splash />}
        {(width > terminal.width || height > terminal.height) && <TooSmall {...terminal} />}
      </box>
    </SizeProvider>
  )
}

/** Covers a window that is too small. Everything stays open below, so making it larger brings it back. */
function TooSmall({ width, height }: { width: number; height: number }) {
  const theme = useTheme()
  const text = `Furrow needs ${MIN_WIDTH} columns and ${MIN_HEIGHT} rows. Please make this window larger.`
  return (
    <box position="absolute" left={0} top={0} width={width} height={height} zIndex={1000} backgroundColor={theme.bg}>
      {wrapText(text, width, height).map((line, i) => (
        <Line key={i} width={width} segs={[{ text: line }]} />
      ))}
    </box>
  )
}

function Overlays() {
  const { ui } = useServices()
  const { width, height } = useSize()
  return useUi((state) => state.overlays).map((overlay, i) => (
    <ScopeContext.Provider key={overlay.id} value={overlay.id}>
      <CloseProvider value={() => ui.close(overlay.id)}>
        <box position="absolute" left={0} top={0} width={width} height={height} zIndex={100 + i}>
          {overlay.content}
        </box>
      </CloseProvider>
    </ScopeContext.Provider>
  ))
}

function Shell({ onError }: { onError: (error: unknown) => void }) {
  const { width, height } = useSize()
  const route = useRoute()
  const sidebarOn = useUi((state) => state.sidebar)
  const sidebarFocus = useUi((state) => state.sidebarFocus)
  const showSidebar = sidebarFocus || (sidebarOn && width >= SIDEBAR_MIN_WIDTH)
  const main = { width: showSidebar ? width - SIDEBAR_WIDTH : width, height: height - 1 }
  return (
    <box width={width} height={height} flexDirection="column">
      <AppCommands />
      <box flexDirection="row" width={width} height={height - 1}>
        {showSidebar && <Sidebar height={height - 1} focused={sidebarFocus} />}
        <SizeProvider value={main}>
          <Boundary key={JSON.stringify(route)} onError={onError}>
            <ScreenFor />
          </Boundary>
        </SizeProvider>
      </box>
      <StatusBar width={width} />
    </box>
  )
}

/** Commands that work on every screen. */
function AppCommands() {
  const { ws, ui, quit } = useServices()
  const keymap = useKeymap()
  const teamId = useCurrentTeamId()
  const today = useToday()
  const route = useRoute()
  const team = ws.get("teams", teamId)!
  const scope = useUi(() => ui.scope)
  const go = (route: Route) => () => ui.go(route)
  const openPalette = () => ui.open(<Palette commands={listCommands(keymap)} />)
  useEffect(() => {
    ui.openPalette = openPalette
  })
  useCommands([
    { id: "app.palette", title: "Command palette", keys: ["ctrl+k", ":"], hidden: true, run: openPalette },
    {
      id: "app.help",
      title: "Keyboard help",
      keys: ["?"],
      group: "App",
      run: () => ui.open(<Help commands={listCommands(keymap)} />),
    },
    {
      id: "app.create",
      title: "New issue",
      keys: ["c"],
      hint: "new",
      group: "Create",
      run: () => ui.open(<CreateIssue teamId={teamId} />),
    },
    // These screens have the same command with a key.
    {
      id: "app.new-project",
      title: "New project",
      keys: [],
      group: "Create",
      when: route.name !== "projects" && route.name !== "roadmap",
      run: () =>
        ui.open(
          <EditProject
            defaults={{ teamIds: [teamId] }}
            onCreated={(project) => ui.go({ name: "project", projectId: project.id, tab: "overview" })}
          />,
        ),
    },
    {
      id: "app.new-initiative",
      title: "New initiative",
      keys: [],
      group: "Create",
      when: route.name !== "initiatives",
      run: () => ui.open(<EditInitiative />),
    },
    {
      id: "app.new-document",
      title: "New document",
      keys: [],
      group: "Create",
      when: route.name !== "documents",
      run: () => ui.open(<NewDocument />),
    },
    { id: "app.undo", title: "Undo", keys: ["z"], group: "App", run: () => ui.revert("undo") },
    { id: "app.redo", title: "Redo", keys: ["shift+z"], group: "App", run: () => ui.revert("redo") },
    {
      id: "app.back",
      title: "Go back",
      keys: ["escape", "backspace"],
      group: "Go to",
      hidden: true,
      run: () => ui.back(),
    },
    { id: "app.search", title: "Search everything", keys: ["/"], group: "Go to", run: go({ name: "search" }) },
    { id: "go.inbox", title: "Inbox", keys: ["g i"], group: "Go to", run: go({ name: "inbox" }) },
    { id: "go.mine", title: "My issues", keys: ["g m"], group: "Go to", run: go({ name: "mine", tab: "assigned" }) },
    {
      id: "go.triage",
      title: `Triage of ${team.name}`,
      keys: ["g t"],
      group: "Go to",
      when: team.triage,
      run: go({ name: "triage", teamId }),
    },
    {
      id: "go.issues",
      title: `Active issues of ${team.name}`,
      keys: ["g a"],
      group: "Go to",
      run: go({ name: "issues", teamId, tab: "active" }),
    },
    {
      id: "go.backlog",
      title: `Backlog of ${team.name}`,
      keys: ["g b"],
      group: "Go to",
      run: go({ name: "issues", teamId, tab: "backlog" }),
    },
    {
      id: "go.cycle",
      title: `Current cycle of ${team.name}`,
      keys: ["g c"],
      group: "Go to",
      when: team.cycles,
      run: () => {
        const cycle = currentCycle(ws, teamId, today)
        ui.go(cycle ? { name: "cycle", cycleId: cycle.id } : { name: "cycles", teamId })
      },
    },
    {
      id: "go.projects",
      title: "Projects",
      keys: ["g p"],
      group: "Go to",
      run: go({ name: "projects", teamId: null }),
    },
    { id: "go.roadmap", title: "Roadmap", keys: ["g r"], group: "Go to", run: go({ name: "roadmap" }) },
    { id: "go.initiatives", title: "Initiatives", keys: ["g n"], group: "Go to", run: go({ name: "initiatives" }) },
    { id: "go.views", title: "Views", keys: ["g v"], group: "Go to", run: go({ name: "views" }) },
    { id: "go.documents", title: "Documents", keys: ["g d"], group: "Go to", run: go({ name: "documents" }) },
    { id: "go.insights", title: "Insights", keys: ["g s"], group: "Go to", run: go({ name: "insights" }) },
    { id: "go.archive", title: "Archive and trash", keys: ["g x"], group: "Go to", run: go({ name: "archive" }) },
    {
      id: "go.settings",
      title: "Settings",
      keys: ["g ,"],
      group: "Go to",
      run: go({ name: "settings", section: "appearance" }),
    },
    {
      id: "app.sync",
      title: `Read pull requests of ${team.name}`,
      group: "App",
      when: team.repo !== null,
      run: () => void syncPullRequests(ws, ui, teamId),
    },
    { id: "app.sidebar", title: "Move to the sidebar", keys: ["b"], group: "App", run: () => ui.focusSidebar(true) },
    {
      id: "app.toggle-sidebar",
      title: "Show or hide the sidebar",
      keys: ["ctrl+b"],
      group: "App",
      run: () => ui.toggleSidebar(),
    },
    {
      id: "app.theme",
      title: "Change the theme",
      keys: ["shift+k"],
      group: "App",
      run: () => ui.open(<ThemePicker />),
    },
    { id: "app.quit", title: "Quit", keys: ["q"], group: "App", run: quit },
  ])
  // Ctrl+C always works, in dialogs and text fields too.
  return (
    <ScopeContext.Provider value={scope}>
      <QuitKey quit={quit} />
    </ScopeContext.Provider>
  )
}

function QuitKey({ quit }: { quit: () => void }) {
  useCommands([{ id: "app.interrupt", title: "Quit", keys: ["ctrl+c"], hidden: true, run: quit }], {
    typing: true,
    priority: 10,
  })
  return null
}

/** The screen that an issue key given on the command line opens. */
export function routeForKey(ws: Workspace, key: string): Route | null {
  const issue = findIssue(ws, key)
  return issue ? { name: "issue", issueId: issue.id } : null
}
