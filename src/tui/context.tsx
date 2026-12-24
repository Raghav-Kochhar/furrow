import { createContext, useCallback, useContext, useState, useSyncExternalStore, type SetStateAction } from "react"
import { toDate } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import type { Route, UiState, UiStore } from "./state.ts"
import { themeById, type Theme } from "./theme/themes.ts"

export interface Services {
  ws: Workspace
  ui: UiStore
  /** Puts text on the system clipboard. */
  copy: (text: string) => Promise<void>
  /** Opens a web address in the default browser. */
  openUrl: (url: string) => Promise<void>
  /** Hands the terminal to the user's editor and returns the edited text, or null when nothing was saved. */
  editText: (text: string, fileName: string) => Promise<string | null>
  quit: () => void
}

export const ServicesContext = createContext<Services | null>(null)

export function useServices(): Services {
  const services = useContext(ServicesContext)
  if (!services) throw new Error("useServices needs a ServicesContext")
  return services
}

/** The workspace. The component draws again after every change of data. */
export function useWorkspace(): Workspace {
  const { ws } = useServices()
  useSyncExternalStore(
    useCallback((listener) => ws.subscribe(listener), [ws]),
    () => ws.version,
  )
  return ws
}

/** One value of the interface state. The component draws again when that value changes. */
export function useUi<T>(select: (state: UiState) => T): T {
  const { ui } = useServices()
  return useSyncExternalStore(ui.subscribe, () => select(ui.get()))
}

export function useTheme(): Theme {
  return themeById(useUi((state) => state.themeId))
}

export function useNow(): number {
  return useUi((state) => state.now)
}

export function useToday(): string {
  return toDate(useNow())
}

export function useRoute(): Route {
  return useUi((state) => state.stack.at(-1)!)
}

/** The team of the current screen, or the last one that had a team. Shortcuts such as g then t use it. */
export function useCurrentTeamId(): string {
  const { ws, ui } = useServices()
  const route = useRoute()
  const own =
    "teamId" in route
      ? route.teamId
      : route.name === "cycle"
        ? ws.get("cycles", route.cycleId)?.teamId
        : route.name === "issue"
          ? ws.get("issues", route.issueId)?.teamId
          : undefined
  if (own) ui.memory.set("team", own)
  const remembered = ws.get("teams", ui.memory.get("team") as string | undefined)
  return (remembered ?? ws.all("teams").toSorted((a, b) => a.position - b.position)[0]!).id
}

/** State that survives leaving the screen and coming back. `key` names it across the whole app. */
export function useMemory<T>(key: string, initial: T): [T, (value: SetStateAction<T>) => void] {
  const { ui } = useServices()
  const [, redraw] = useState(0)
  const value = ui.memory.has(key) ? (ui.memory.get(key) as T) : initial
  const set = useCallback(
    (next: SetStateAction<T>) => {
      const current = ui.memory.has(key) ? (ui.memory.get(key) as T) : initial
      ui.memory.set(key, typeof next === "function" ? (next as (value: T) => T)(current) : next)
      redraw((n) => n + 1)
    },
    // `initial` only matters until the first change, so a new object each render must not rebuild the setter.
    [ui, key],
  )
  return [value, set]
}

/** The size in cells of the area a component may fill. */
export interface Size {
  width: number
  height: number
}

const SizeContext = createContext<Size>({ width: 80, height: 24 })
export const SizeProvider = SizeContext.Provider
export const useSize = () => useContext(SizeContext)

const CloseContext = createContext<() => void>(() => {})
export const CloseProvider = CloseContext.Provider
/** Closes the dialog that the component is in. */
export const useClose = () => useContext(CloseContext)
