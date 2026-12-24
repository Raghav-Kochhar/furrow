import type { Clock } from "@opentui/core"
import type { ReactNode } from "react"
import type { Commit, Workspace } from "../core/workspace.ts"

export type Route =
  | { name: "inbox" }
  | { name: "mine"; tab: "assigned" | "created" | "subscribed" }
  | { name: "search" }
  | { name: "issues"; teamId: string; tab: "active" | "backlog" | "all" }
  | { name: "triage"; teamId: string }
  | { name: "cycles"; teamId: string }
  | { name: "cycle"; cycleId: string }
  | { name: "projects"; teamId: string | null }
  | { name: "project"; projectId: string; tab: "overview" | "issues" | "updates" }
  | { name: "roadmap" }
  | { name: "initiatives" }
  | { name: "initiative"; initiativeId: string }
  | { name: "views" }
  | { name: "view"; viewId: string }
  | { name: "documents" }
  | { name: "document"; documentId: string }
  | { name: "insights" }
  | { name: "issue"; issueId: string }
  | { name: "label"; labelId: string }
  | { name: "person"; userId: string }
  | { name: "archive" }
  | { name: "settings"; section: SettingsSection }

export type SettingsSection = "appearance" | "teams" | "labels" | "people" | "templates" | "github" | "data"

export interface Toast {
  id: number
  text: string
  tone: "plain" | "danger"
  /** Offers "z undo" next to the text. */
  undo: boolean
}

export interface Overlay {
  id: string
  content: ReactNode
}

export interface UiState {
  /** Visited screens. The visible one is last. */
  stack: Route[]
  overlays: Overlay[]
  toasts: Toast[]
  sidebar: boolean
  /** The arrow keys move in the sidebar instead of the screen. */
  sidebarFocus: boolean
  themeId: string
  motion: boolean
  /** The current time, refreshed every few seconds and with every change of data. */
  now: number
  /** Issues that another process just changed, with the time of the change. Rows light up briefly. */
  touched: ReadonlyMap<string, number>
}

/** Where the app starts. */
export const HOME: Route = { name: "mine", tab: "assigned" }

const TOAST_MS = 4200
export const TOUCH_MS = 1600

/** Everything the terminal app remembers that is not workspace data. */
export class UiStore {
  private state: UiState
  private readonly listeners = new Set<() => void>()
  private nextId = 1
  /** What screens keep while the user is elsewhere: cursor positions, filters, collapsed groups. */
  readonly memory = new Map<string, unknown>()
  /** Runs when the app closes, for text that nobody saved yet. */
  readonly onQuit = new Set<() => void>()

  constructor(
    private readonly ws: Workspace,
    private readonly clock: Clock,
    start: Route,
    /** Opens the command palette. Set by the app, which knows the current commands. */
    public openPalette: () => void = () => {},
  ) {
    this.state = {
      stack: [start],
      overlays: [],
      toasts: [],
      sidebar: ws.setting("sidebar", true),
      sidebarFocus: false,
      themeId: ws.setting("theme", "loam"),
      motion: ws.setting("motion", true),
      now: ws.now(),
      touched: new Map(),
    }
  }

  readonly get = (): UiState => this.state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private set(patch: Partial<UiState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  // Navigation

  get route(): Route {
    return this.state.stack.at(-1)!
  }

  /** Opens a screen. `back` returns to the current one. */
  go(route: Route): void {
    if (JSON.stringify(route) === JSON.stringify(this.route)) return
    this.set({ stack: [...this.state.stack.slice(-49), route], overlays: [] })
  }

  /** Changes the current screen in place, for example to another tab. */
  replace(route: Route): void {
    this.set({ stack: [...this.state.stack.slice(0, -1), route] })
  }

  back(): boolean {
    if (this.state.stack.length < 2) return false
    this.set({ stack: this.state.stack.slice(0, -1) })
    return true
  }

  // Overlays

  /** Shows a dialog on top of everything. It closes itself with `useClose`. */
  open(content: ReactNode): void {
    this.set({ overlays: [...this.state.overlays, { id: `overlay-${this.nextId++}`, content }] })
  }

  close(id: string): void {
    this.set({ overlays: this.state.overlays.filter((overlay) => overlay.id !== id) })
  }

  /** The part of the app that receives keys: the top dialog, the sidebar, or the screen. */
  get scope(): string {
    return this.state.overlays.at(-1)?.id ?? (this.state.sidebarFocus ? "sidebar" : "screen")
  }

  // Messages

  toast(text: string, options: { tone?: Toast["tone"]; undo?: boolean } = {}): void {
    const toast: Toast = { id: this.nextId++, text, tone: options.tone ?? "plain", undo: options.undo ?? false }
    // A new "undo" replaces the old one, because undo always reverts the latest change. A message that comes again
    // shows once.
    const others = this.state.toasts.filter((other) => !(toast.undo && other.undo) && other.text !== text).slice(-2)
    this.set({ toasts: [...others, toast] })
    this.clock.setTimeout(() => this.dismiss(toast.id), TOAST_MS)
  }

  dismiss(toastId: number): void {
    this.set({ toasts: this.state.toasts.filter((toast) => toast.id !== toastId) })
  }

  /** Runs a change, says what happened and offers to undo it. An error becomes a message, and the result is false. */
  perform(change: () => void): boolean {
    let last: Commit | undefined
    const stop = this.ws.subscribe((commit) => {
      if (commit.origin === "local") last = commit
    })
    try {
      change()
    } catch (error) {
      this.toast(error instanceof Error ? error.message : String(error), { tone: "danger" })
      return false
    } finally {
      stop()
    }
    if (last) this.toast(last.label, { undo: last.undoable })
    return true
  }

  /** Reverts or repeats the latest change and says which one it was. */
  revert(direction: "undo" | "redo"): void {
    try {
      const commit = direction === "undo" ? this.ws.undo() : this.ws.redo()
      // The change that an older message offers to undo is no longer the latest one.
      this.set({ toasts: this.state.toasts.filter((toast) => !toast.undo) })
      this.toast(commit ? `${direction === "undo" ? "Undid" : "Redid"}: ${commit.label}` : `Nothing to ${direction}`)
    } catch (error) {
      this.toast((error as Error).message, { tone: "danger" })
    }
  }

  // Preferences

  setTheme(themeId: string): void {
    this.set({ themeId })
    this.ws.setSetting("theme", themeId)
  }

  /** Shows a theme without saving it, while the user moves through the theme list. */
  previewTheme(themeId: string): void {
    this.set({ themeId })
  }

  setMotion(motion: boolean): void {
    this.set({ motion })
    this.ws.setSetting("motion", motion)
  }

  toggleSidebar(): void {
    this.set({ sidebar: !this.state.sidebar, sidebarFocus: false })
    this.ws.setSetting("sidebar", this.state.sidebar)
  }

  /** Moves the keyboard into the sidebar or back to the screen. */
  focusSidebar(focus: boolean): void {
    this.set({ sidebarFocus: focus, sidebar: focus || this.state.sidebar })
  }

  // Time and changes from outside

  tick(): void {
    this.set({ now: this.ws.now() })
  }

  /** Reacts to a commit: refreshes the clock, and highlights and reports what others changed. */
  observe(commit: Commit): void {
    if (commit.origin !== "external") return this.tick()
    const now = this.ws.now()
    if (commit.replaced) {
      // Nothing that was open or remembered is sure to exist any more.
      this.memory.clear()
      this.set({ now, stack: [HOME], overlays: [], touched: new Map(), sidebarFocus: false })
      return this.toast(commit.label)
    }
    const ids = commit.changes.flatMap((change) => (change.table === "issues" && change.after ? [change.id] : []))
    const touched = new Map([...this.state.touched].filter(([, at]) => now - at < TOUCH_MS))
    for (const id of ids) touched.set(id, now)
    this.set({ now, touched })
    const actor = this.ws.get("users", commit.actorId)
    if (actor && actor.id !== this.ws.me.id) this.toast(`${actor.name}: ${commit.label}`)
  }
}
