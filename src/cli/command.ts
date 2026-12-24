// What a command is, and how its arguments are read.

import { parseArgs } from "node:util"
import type { Workspace } from "../core/workspace.ts"
import type { Ui } from "./ui.ts"

/** The command was typed wrong. Leads to exit code 2 and a pointer to the help. */
export class UsageError extends Error {}

export interface Option {
  type: "string" | "boolean"
  multiple?: boolean
  /** Stands for the value in the help. */
  hint?: string
  about: string
}

type Options = Record<string, Option>
type Values<O extends Options> = {
  [K in keyof O]?: O[K] extends { type: "boolean" } ? boolean : O[K] extends { multiple: true } ? string[] : string
}

export interface Call<O extends Options> {
  ws: Workspace
  values: Values<O>
  /** The arguments that are not options. */
  words: string[]
  ui: Ui
  /** Prints a remark next to the result, on the error stream. */
  note: (text: string) => void
  now: number
  readInput: () => Promise<string>
}

export interface Command<O extends Options = Options> {
  /** One or two words: "search", "issue list". */
  name: string
  /** The arguments that are not options, as the help shows them. */
  usage: string
  about: string
  details?: string
  words: { min: number; max: number; missing?: string }
  options: O
  examples: string[]
  run: (call: Call<O>) => void | Promise<void>
}

/** Declares a command. The types of its values follow from its options. */
export function command<const O extends Options>(definition: Command<O>): Command {
  return definition as unknown as Command
}

export const NO_WORDS = { min: 0, max: 0 }
export const JSON_OPTION = { type: "boolean", about: "Print JSON" } as const

export function readArguments(command: Command, args: string[]): { values: Values<Options>; words: string[] } {
  try {
    const { values, positionals } = parseArgs({ args, options: command.options, strict: true, allowPositionals: true })
    const { min, max, missing } = command.words
    if (positionals.length < min) throw new UsageError(missing)
    if (positionals.length > max)
      throw new UsageError(`"${positionals[max]}" is one argument too many. Put quotes around text with spaces`)
    return { values: values as Values<Options>, words: positionals }
  } catch (error) {
    throw plainError(error, command)
  }
}

function plainError(error: unknown, command: Command): unknown {
  const { code, message } = error as { code?: string; message: string }
  const option = /'(-[^\s'=]+)/.exec(message)?.[1]
  if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
    const names = Object.keys(command.options).map((name) => `--${name}`)
    return new UsageError(`There is no option ${option}${didYouMean(option!, names)}`)
  }
  if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
    const takesNone = command.options[option!.slice(2)]?.type === "boolean"
    return new UsageError(takesNone ? `${option} does not take a value` : `${option} needs a value`)
  }
  return error
}

/** `. Did you mean "list"?`, or a full stop when nothing is close. */
export function didYouMean(typed: string, names: string[]): string {
  const best = names
    .map((name) => ({ name, distance: editDistance(typed.toLowerCase(), name) }))
    .toSorted((a, b) => a.distance - b.distance)[0]
  return best && best.distance <= Math.max(2, typed.length / 3) ? `. Did you mean "${best.name}"?` : ""
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]!
}

/** Checks a value that has a fixed set of choices. */
export function choice<T extends string>(option: string, value: string, choices: readonly T[]): T {
  const found = choices.find((entry) => entry === value.toLowerCase())
  if (!found) throw new UsageError(`--${option} takes one of ${choices.join(", ")}, not "${value}"`)
  return found
}

export const LIMIT_OPTION = { type: "string", hint: "50", about: "Show at most this many" } as const

export function readLimit(value = "50"): number {
  if (!/^[1-9]\d{0,8}$/.test(value)) throw new UsageError(`--limit takes a whole number above 0, not "${value}"`)
  return Number(value)
}
