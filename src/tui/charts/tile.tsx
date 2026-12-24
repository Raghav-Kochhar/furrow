import { useTheme } from "../context.tsx"
import { Line } from "../kit/line.tsx"
import { formatValue, sparkline } from "./plot.ts"

export interface TileData {
  label: string
  value: number
  /** The change against a week ago. */
  change: number
  /** Whether more is good news. */
  moreIsBetter: boolean
  /** The value over the last weeks, ending with now. */
  trend: number[]
}

export const TILE_HEIGHT = 3

/** One number with its name, its recent course and its change. The arrow gives the direction, the color the meaning. */
export function Tile({ tile, width, active }: { tile: TileData; width: number; active: boolean }) {
  const theme = useTheme()
  const { label, value, moreIsBetter, trend } = tile
  // A change too small to show counts as none.
  const change = Math.round(tile.change * 10) / 10
  const good = change > 0 === moreIsBetter
  const bg = active ? { bg: theme.cursor } : {}
  return (
    <box flexDirection="column" width={width} flexShrink={0}>
      <Line {...bg} width={width} segs={[{ text: label, fg: active ? theme.text : theme.soft }]} />
      <Line
        {...bg}
        width={width}
        segs={[
          { text: `${formatValue(value)}  `, bold: true },
          { text: sparkline(trend), fg: theme.ramp[2]!, drop: 1 },
        ]}
      />
      <Line
        {...bg}
        width={width}
        segs={
          change === 0
            ? [{ text: "same as last week", fg: theme.faint }]
            : [
                {
                  text: `${change > 0 ? "▲" : "▼"} ${formatValue(Math.abs(change))}`,
                  fg: good ? theme.ok : theme.danger,
                },
                { text: " in a week", fg: theme.faint },
              ]
        }
      />
    </box>
  )
}
