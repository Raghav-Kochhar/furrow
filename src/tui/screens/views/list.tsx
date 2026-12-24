import { useRef, type ReactNode } from "react"
import { clamp } from "../../../core/util.ts"
import { SizeProvider, useMemory, useSize, useTheme } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"

/** A cursor over rows with ids, with the usual movement keys. When its row disappears, it stays at the same place. */
export function useCursor(name: string, ids: readonly string[]) {
  const { height } = useSize()
  const [key, point] = useMemory(`${name}.cursor`, "")
  const place = useRef(0)
  const found = ids.indexOf(key)
  const index = found >= 0 ? found : clamp(place.current, 0, Math.max(0, ids.length - 1))
  place.current = index
  const move = (to: number) => {
    const next = ids[clamp(to, 0, ids.length - 1)]
    if (next !== undefined) point(next)
  }
  const page = Math.max(1, Math.floor(height / 3))
  useCommands(
    [
      { id: "list.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => move(index + 1) },
      { id: "list.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => move(index - 1) },
      {
        id: "list.page-down",
        title: "Half a page down",
        keys: ["ctrl+d", "pagedown"],
        hidden: true,
        run: () => move(index + page),
      },
      {
        id: "list.page-up",
        title: "Half a page up",
        keys: ["ctrl+u", "pageup"],
        hidden: true,
        run: () => move(index - page),
      },
      { id: "list.top", title: "First", keys: ["home", "g g"], hidden: true, run: () => move(0) },
      { id: "list.bottom", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => move(ids.length - 1) },
    ],
    { priority: 1 },
  )
  return { id: ids[index], point, move: (by: number) => move(index + by) }
}

/** From this width on, the preview goes next to the list. On narrower screens it goes below. */
const SIDE_BY_SIDE = 88

/** A list with an optional preview pane. Both read their room from useSize. */
export function WithPreview({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  const theme = useTheme()
  const { width, height } = useSize()
  if (!preview) return children
  const beside = width >= SIDE_BY_SIDE
  const list = beside ? { width: Math.floor(width * 0.54), height } : { width, height: Math.floor(height * 0.45) }
  const pane = beside ? { width: width - list.width, height } : { width, height: height - list.height }
  return (
    <box flexDirection={beside ? "row" : "column"} width={width} height={height}>
      <box {...list}>
        <SizeProvider value={list}>{children}</SizeProvider>
      </box>
      <box {...pane} border={[beside ? "left" : "top"]} borderColor={theme.line} overflow="hidden">
        <SizeProvider
          value={
            beside ? { width: pane.width - 1, height: pane.height } : { width: pane.width, height: pane.height - 1 }
          }
        >
          {preview}
        </SizeProvider>
      </box>
    </box>
  )
}
