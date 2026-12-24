import type { CycleBurnup, ProjectBurnup } from "../../core/insights.ts"
import { useTheme } from "../context.tsx"
import { Line } from "../kit/line.tsx"

interface BurnChartProps {
  data: CycleBurnup | ProjectBurnup
  width: number
  height: number
}

/** Scope, started and finished work over time, with the pace that would finish it. */
export function BurnChart({ width }: BurnChartProps) {
  const theme = useTheme()
  return <Line width={width} segs={[{ text: "This chart is not built yet", fg: theme.faint }]} />
}
