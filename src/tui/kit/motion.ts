// Small animations. They never hold back input, and they jump to the end when motion is turned off.

import { useAnimationTick } from "@opentui/react"
import { useRef, useState } from "react"
import { useUi } from "../context.tsx"

const FPS = 30

export const easeOut = (t: number): number => 1 - (1 - t) ** 3

/** Runs from 0 to 1 once after the component appears, and again whenever `key` changes. */
export function useProgress(ms: number, key: unknown = null): number {
  const motion = useUi((state) => state.motion)
  const run = useRef({ key, elapsed: 0 })
  const [, redraw] = useState(0)
  if (run.current.key !== key) run.current = { key, elapsed: 0 }
  const t = motion ? Math.min(1, run.current.elapsed / ms) : 1
  useAnimationTick(t < 1 ? FPS : undefined, (delta) => {
    run.current.elapsed += delta
    redraw((n) => n + 1)
  })
  return easeOut(t)
}

/** Follows a number smoothly, for bars and counters. Starts at `from` when given. */
export function useTween(target: number, ms = 260, from = target): number {
  const start = useRef(from)
  const shown = useRef(from)
  const goal = useRef(target)
  if (goal.current !== target) {
    start.current = shown.current
    goal.current = target
  }
  const t = useProgress(ms, target)
  shown.current = start.current + (target - start.current) * t
  return shown.current
}

/** Counts frames while `active`, for spinners. */
export function useFrames(fps: number, active: boolean): number {
  const motion = useUi((state) => state.motion)
  const [frame, setFrame] = useState(0)
  useAnimationTick(active && motion ? fps : undefined, (_delta, ticks) => setFrame((n) => n + ticks))
  return frame
}
