// A long page made of parts, such as an issue with its description, sub-issues and comments. The cursor moves from
// part to part, and the page scrolls along.

import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core"
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react"
import { SizeProvider, useMemory, useSize, useTheme } from "../context.tsx"
import { useCommands, type Command } from "../keys.tsx"
import { Line, type Segs } from "./line.tsx"
import { headingSegs } from "./screen.tsx"

interface PageState {
  current: string
  register: (id: string, box: BoxRenderable) => () => void
  focus: (id: string) => void
  /** Keeps the part with the cursor in view when it grows, for example when an editor opens in it. */
  resized: (id: string) => void
}

const PageContext = createContext<PageState | null>(null)

/** The cells left of the text: the mark of the part with the cursor and a space. */
export const PAGE_INDENT = 2
/** The cells that a page takes from its width: the indent, and a space and the scrollbar on the right. */
export const PAGE_EDGES = PAGE_INDENT + 2

interface PageProps {
  /** Names the page in memory, so that the cursor is where it was when the user comes back. */
  id: string
  /** Where the cursor starts. Defaults to the first part. */
  start?: string
  children: ReactNode
}

/** Its children are `Stop`s, with anything else in between. They get their width from useSize. */
export function Page({ id, start, children }: PageProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  const [current, setCurrent] = useMemory(`${id}.stop`, start ?? "")
  const stops = useRef(new Map<string, BoxRenderable>())
  const scroller = useRef<ScrollBoxRenderable>(null)
  /** The parts from top to bottom, as they were when the page last drew. */
  const order = useRef<string[]>([])

  const ordered = () => [...stops.current].toSorted(([, a], [, b]) => a.y - b.y)
  const reveal = (stop: string) => {
    const box = stops.current.get(stop)
    if (box) scroller.current?.scrollChildIntoView(box, { inset: 1 })
  }
  useEffect(() => reveal(current), [current])
  useEffect(() => {
    if (stops.current.has(current)) {
      order.current = ordered().map(([stop]) => stop)
      return
    }
    // The part with the cursor is gone, for example a deleted comment. The nearest one that is left takes over.
    const at = order.current.indexOf(current)
    const left = (stop: string) => stops.current.has(stop)
    const next =
      order.current.slice(at + 1).find(left) ??
      order.current.slice(0, Math.max(0, at)).findLast(left) ??
      ordered()[0]?.[0]
    if (next) setCurrent(next)
  })

  /** Goes to the next part, or scrolls first while the current part continues beyond the edge of the screen. */
  const move = (by: 1 | -1) => {
    const list = ordered()
    const index = list.findIndex(([stop]) => stop === current)
    const box = list[index]?.[1]
    const view = scroller.current!.viewport
    if (box) {
      const hidden = by > 0 ? box.y + box.height - (view.y + view.height) : view.y - box.y
      if (hidden > 0) return scroller.current!.scrollBy(by * Math.min(hidden, Math.max(1, height - 3)))
    }
    const next = list[Math.max(0, index + by)]
    if (next) setCurrent(next[0])
  }
  const page = Math.max(1, Math.floor(height / 2))
  const edge = (index: 0 | -1) => {
    const stop = ordered().at(index)
    if (stop) setCurrent(stop[0])
  }
  useCommands([
    { id: "page.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => move(1) },
    { id: "page.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => move(-1) },
    {
      id: "page.scroll-down",
      title: "Scroll down",
      keys: ["ctrl+d", "pagedown"],
      hidden: true,
      run: () => scroller.current?.scrollBy(page),
    },
    {
      id: "page.scroll-up",
      title: "Scroll up",
      keys: ["ctrl+u", "pageup"],
      hidden: true,
      run: () => scroller.current?.scrollBy(-page),
    },
    { id: "page.top", title: "First part", keys: ["home", "g g"], hidden: true, run: () => edge(0) },
    { id: "page.bottom", title: "Last part", keys: ["end", "shift+g"], hidden: true, run: () => edge(-1) },
  ])

  const register = (stop: string, box: BoxRenderable) => {
    stops.current.set(stop, box)
    return () => void stops.current.delete(stop)
  }
  return (
    <PageContext.Provider
      value={{ current, register, focus: setCurrent, resized: (stop) => stop === current && reveal(stop) }}
    >
      <scrollbox
        ref={scroller}
        width={width}
        height={height}
        scrollY
        scrollbarOptions={{ trackOptions: { foregroundColor: theme.line, backgroundColor: theme.bg } }}
      >
        <SizeProvider value={{ width: width - PAGE_EDGES, height }}>{children}</SizeProvider>
      </scrollbox>
    </PageContext.Provider>
  )
}

/** Lines up content that the cursor skips, such as a heading, with the parts around it. */
export function Aside({ children }: { children: ReactNode }) {
  return (
    <box paddingLeft={PAGE_INDENT} flexDirection="column" flexShrink={0}>
      {children}
    </box>
  )
}

/** Starts a section of the page. The cursor skips it. */
export function Heading({ name, note }: { name: string; note?: string | number | Segs }) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Aside>
      <Line width={width} segs={[]} />
      <Line width={width} segs={headingSegs(theme, name, note)} />
    </Aside>
  )
}

interface StopProps {
  /** Unique on the page. */
  id: string
  /** What the user can do while the cursor is here. Give the main one the key "return" and a hint. */
  commands?: Command[]
  children: ReactNode | ((current: boolean) => ReactNode)
}

/** A part of a page that the cursor can stop at. The part with the cursor has a bar at its left edge. */
export function Stop({ id, commands = [], children }: StopProps) {
  const page = useContext(PageContext)
  if (!page) throw new Error("A Stop belongs inside a Page")
  const theme = useTheme()
  const box = useRef<BoxRenderable>(null)
  const current = page.current === id
  useEffect(() => page.register(id, box.current!), [id])
  useCommands(
    commands.map((command) => ({ ...command, when: current && command.when !== false })),
    { priority: 2 },
  )
  return (
    <box
      ref={box}
      flexDirection="column"
      flexShrink={0}
      border={["left"]}
      borderStyle="heavy"
      borderColor={current ? theme.accent : theme.bg}
      paddingLeft={1}
      onMouseDown={() => page.focus(id)}
      onSizeChange={() => page.resized(id)}
    >
      {typeof children === "function" ? children(current) : children}
    </box>
  )
}
