import type { ReactNode } from "react"
import { SizeProvider, useSize, useTheme } from "../context.tsx"

interface SplitProps {
  /** Shows next to the list, or below it on a narrow screen. Without it the list gets all the room. */
  pane: ReactNode
  /** From this width on the pane goes next to the list. */
  from?: number
  /** The part of the width that the list gets, and the fewest cells it can do with. */
  share?: number
  min?: number
  children: ReactNode
}

/** A list with a pane that shows more about the row with the cursor. Both read their room from useSize. */
export function Split({ pane, from = 88, share = 0.54, min = 0, children }: SplitProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  if (!pane) return children
  const beside = width >= from
  const list = beside
    ? { width: Math.max(min, Math.floor(width * share)), height }
    : { width, height: Math.floor(height / 2) }
  const rest = beside ? { width: width - list.width, height } : { width, height: height - list.height }
  // The line between the two takes one cell of the pane.
  const inner = beside ? { width: rest.width - 1, height } : { width, height: rest.height - 1 }
  return (
    <box flexDirection={beside ? "row" : "column"} width={width} height={height}>
      <box {...list}>
        <SizeProvider value={list}>{children}</SizeProvider>
      </box>
      <box {...rest} border={[beside ? "left" : "top"]} borderColor={theme.line} overflow="hidden">
        <SizeProvider value={inner}>{pane}</SizeProvider>
      </box>
    </box>
  )
}
