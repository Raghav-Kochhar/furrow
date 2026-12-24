// Keyboard commands. Components declare what they can do with useCommands, and the status bar, the help screen and
// the command palette all read the same declarations.
//
// Only one scope is active at a time: the top dialog, or "screen" when no dialog is open. Commands also stay
// quiet while a text field has the focus, unless they are declared with `typing`.

import type { CliRenderer, KeyEvent, Renderable } from "@opentui/core"
import type { Keymap } from "@opentui/keymap"
import { registerEscapeClearsPendingSequence } from "@opentui/keymap/addons"
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui"
import { useBindings } from "@opentui/keymap/react"
import { useRenderer } from "@opentui/react"
import { createContext, useContext } from "react"

export type Keys = Keymap<Renderable, KeyEvent>

export interface Command {
  /** Unique within a component: "issue.status". */
  id: string
  title: string
  /** Heading in the help screen and the command palette. */
  group?: string
  /** Such as "s", "shift+s", "ctrl+k" or "g i" for g then i. The first one is shown to the user. */
  keys?: string[]
  /** A one-word label that puts the command in the status bar. */
  hint?: string
  /** Keeps movement keys and other plumbing out of the command palette. */
  hidden?: boolean
  /** False removes the command for now. */
  when?: boolean
  run: () => void
}

export const ScopeContext = createContext("screen")

export function createKeys(renderer: CliRenderer): Keys {
  const keymap = createDefaultOpenTuiKeymap(renderer)
  keymap.registerLayerFields({
    scope(value, ctx) {
      ctx.require("scope", value)
    },
  })
  keymap.registerCommandFields({
    hint(value, ctx) {
      ctx.attr("hint", value)
    },
  })
  // Reads "g t" as g and then t. Without the space, "gt" would be the greater-than key.
  keymap.prependBindingParser(({ input, index, parseObjectKey }) => {
    const strokes = input.split(" ")
    if (index !== 0 || strokes.length < 2 || strokes.some((stroke) => stroke.length !== 1)) return undefined
    return { parts: strokes.map((name) => parseObjectKey({ name })), nextIndex: input.length }
  })
  registerEscapeClearsPendingSequence(keymap)
  keymap.setData("scope", "screen")
  return keymap
}

interface CommandOptions {
  /** Also works while a text field has the focus. For keys that do not type a character. */
  typing?: boolean
  /** Beats commands with the same key in the same scope. A screen's commands beat the app's with 1. */
  priority?: number
}

/** Makes commands available while the component is mounted and its scope is active. */
export function useCommands(commands: Command[], options: CommandOptions = {}): void {
  const scope = useContext(ScopeContext)
  const renderer = useRenderer()
  const { typing = false, priority = 0 } = options
  const active = commands.filter((command) => command.when !== false)
  useBindings(
    () => ({
      scope,
      priority,
      enabled: () => typing || !renderer.currentFocusedEditor,
      commands: active.map(({ id, title, group, hint, hidden, run }) => ({
        name: id,
        title,
        category: group ?? "General",
        hidden: hidden ?? false,
        ...(hint ? { hint } : {}),
        run: () => run(),
      })),
      bindings: active.flatMap(({ id, keys = [] }) => keys.map((key) => ({ key, cmd: id }))),
    }),
    // The hook compares layers and only registers again when something other than a function changed.
    [active],
  )
}

export interface ListedCommand {
  id: string
  title: string
  group: string
  /** Every key that runs it, ready to show: "g i", "shift+s". */
  keys: string[]
}

/** The commands that would run now, in the order they were declared. */
export function listCommands(keymap: Keys): ListedCommand[] {
  const taken = new Set<string>()
  return keymap.getCommandEntries({ visibility: "reachable" }).flatMap(({ command, bindings }) => {
    const { title, category, hidden } = command as { title?: string; category?: string; hidden?: boolean }
    // Entries come in order of precedence, so a key belongs to the first command that has it.
    const keys = bindings
      .map((binding) => showKeys(binding.sequence.map((part) => part.display)))
      .filter((key) => !taken.has(key) && taken.add(key))
    return title && !hidden ? [{ id: command.name, title, group: category ?? "General", keys }] : []
  })
}

const KEY_NAMES: Record<string, string> = {
  return: "enter",
  escape: "esc",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  pageup: "pgup",
  pagedown: "pgdn",
  backspace: "bksp",
  delete: "del",
  meta: "alt",
}

/** Key names the way the interface writes them: "g i", "shift+↑", "ctrl+k". */
export function showKeys(sequence: readonly string[]): string {
  return sequence
    .map((stroke) =>
      stroke === "+"
        ? stroke
        : stroke
            .split("+")
            .map((part) => KEY_NAMES[part] ?? part)
            .join("+"),
    )
    .join(" ")
}
