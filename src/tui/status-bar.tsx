import { useActiveKeys, usePendingSequence } from "@opentui/keymap/react"
import { useServices, useTheme, useUi } from "./context.tsx"
import { showKeys } from "./keys.tsx"
import { Line, type Seg, type Segs } from "./kit/line.tsx"
import { useProgress } from "./kit/motion.ts"
import type { Toast } from "./state.ts"

/** The bottom row: what the keyboard can do right now. After a first key such as g, what can follow it. */
export function StatusBar({ width }: { width: number }) {
  const theme = useTheme()
  const { ui } = useServices()
  const pending = usePendingSequence()
  const seen = new Set<unknown>()
  // A command with several keys shows only its first one.
  const active = useActiveKeys({ includeMetadata: true }).filter(
    (key) => !seen.has(key.command) && seen.add(key.command),
  )
  const first = active.filter((key) => key.commandAttrs?.hint === "move" || key.commandAttrs?.hint === "open")
  const attribute = (key: (typeof active)[number], name: string) => key.commandAttrs?.[name] as string | undefined
  const chip = (key: string, label: string): Seg[] => [
    { text: ` ${key}`, fg: theme.accent, bold: true },
    { text: ` ${label} `, fg: theme.soft },
  ]
  const hints: Segs =
    pending.length > 0
      ? [
          {
            text: ` ${showKeys(pending.map((part) => part.display))} `,
            bg: theme.accent,
            fg: theme.onAccent,
            bold: true,
          },
          ...active.flatMap((key) => chip(showKeys([key.display]), attribute(key, "title") ?? "more")),
        ]
      : [...first, ...active.filter((key) => !first.includes(key))].flatMap((key) => {
          const label = attribute(key, "hint")
          return label ? chip(showKeys([key.display]), label) : []
        })
  return (
    <Line
      width={width}
      bg={theme.side}
      segs={[
        ...hints.map((seg, i) => (seg ? { ...seg, drop: Math.floor(i / 2) + 2 } : seg)),
        { text: "", grow: true },
        { text: " ctrl+k", fg: theme.accent, bold: true, drop: 1, onClick: () => ui.openPalette() },
        { text: " commands ", fg: theme.soft, drop: 1, onClick: () => ui.openPalette() },
        { text: " ?", fg: theme.accent, bold: true },
        { text: " help ", fg: theme.soft },
      ]}
    />
  )
}

/** Short messages above the status bar, newest at the bottom. */
export function Toasts({ width, bottom }: { width: number; bottom: number }) {
  const toasts = useUi((state) => state.toasts)
  return toasts.map((toast, i) => (
    <ToastLine key={toast.id} toast={toast} screenWidth={width} bottom={bottom + toasts.length - 1 - i} />
  ))
}

function ToastLine({ toast, screenWidth, bottom }: { toast: Toast; screenWidth: number; bottom: number }) {
  const theme = useTheme()
  const { ui } = useServices()
  const appear = useProgress(180)
  const danger = toast.tone === "danger"
  const segs: Segs = [
    { text: "▌", fg: danger ? theme.danger : theme.accent },
    { text: ` ${toast.text} `, fg: theme.text },
    toast.undo && { text: " z", fg: theme.accent, bold: true, onClick: () => ui.revert("undo") },
    toast.undo && { text: " undo ", fg: theme.soft, onClick: () => ui.revert("undo") },
  ]
  const natural = segs.reduce((sum, seg) => sum + (seg ? Bun.stringWidth(seg.text) : 0), 0)
  const width = Math.min(natural, screenWidth - 4)
  return (
    <box
      position="absolute"
      right={2 - Math.round((1 - appear) * 6)}
      bottom={bottom}
      zIndex={200}
      opacity={0.3 + appear * 0.7}
      onMouseDown={() => ui.dismiss(toast.id)}
    >
      <Line width={width} bg={theme.raised} segs={segs} />
    </box>
  )
}
