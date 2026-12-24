import { version } from "../../package.json"
import type { Workspace } from "../core/workspace.ts"
import { UsageError, didYouMean, readArguments, type Command } from "./command.ts"
import { printCommand, printGroup, printOverview } from "./help.ts"
import { issueCommands, searchCommand } from "./issues.ts"
import { overviewCommands } from "./overview.ts"
import { transferCommands } from "./transfer.ts"
import { Ui, clean } from "./ui.ts"

const COMMANDS: Command[] = [...issueCommands, searchCommand, ...overviewCommands, ...transferCommands]
const HELP_FLAGS = ["--help", "-h"]

export interface CliIo {
  /** Receives finished text, line breaks included. */
  out: (text: string) => void
  err: (text: string) => void
  color: boolean
  width: number
  /** Reads all of standard input. */
  readInput: () => Promise<string>
  /** Called once a command is known to be well formed. The caller closes the workspace. */
  openWorkspace: () => Workspace
  now: () => number
}

/** Runs one command. Returns 0 for success, 1 for an error the user can fix, and 2 for wrong usage. */
export async function runCli(args: string[], io: CliIo): Promise<number> {
  const ui = new Ui(io.out, io.width, io.color)
  const errors = new Ui(io.err, io.width, io.color)
  let topic = ""
  try {
    const end = args.indexOf("--")
    const flags = end < 0 ? args : args.slice(0, end)
    const [first] = args
    if (first === undefined || first === "help" || flags.some((arg) => HELP_FLAGS.includes(arg))) {
      const words = (first === "help" ? args.slice(1) : flags).filter((arg) => !arg.startsWith("-"))
      printHelp(ui, words)
      return 0
    }
    if (first === "version" || first === "--version") {
      ui.line(version)
      return 0
    }
    const { command, group } = find(args)
    topic = ` ${command?.name ?? args[0]}`
    if (!command) {
      const actions = group.map((entry) => entry.name.split(" ")[1])
      throw new UsageError(`"furrow ${args[0]}" needs one of ${actions.join(", ")}`)
    }
    const { values, words } = readArguments(command, args.slice(command.name.split(" ").length))
    const ws = io.openWorkspace()
    const note = (text: string) => errors.paragraph(text, { style: "dim" })
    await command.run({ ws, values, words, ui, note, now: io.now(), readInput: io.readInput })
    return 0
  } catch (error) {
    // Anything else, such as a TypeError, is a bug in Furrow and keeps its stack trace.
    if (!(error instanceof Error) || error instanceof TypeError || error instanceof ReferenceError) throw error
    errors.line(`${errors.paint("red", "error:")} ${clean(error.message)}`)
    if (!(error instanceof UsageError)) return 1
    errors.line(`Run "furrow help${topic}" to see how it works`)
    return 2
  }
}

/** The command that the first words name. A first word such as "issue" alone names a group. */
function find(words: string[]): { command?: Command; group: Command[] } {
  const [first, second] = words
  const command = COMMANDS.find(({ name }) => name === first || name === `${first} ${second}`)
  if (command) return { command, group: [] }
  const group = COMMANDS.filter(({ name }) => name.startsWith(`${first} `))
  if (group.length === 0) {
    const names = [...new Set(COMMANDS.map(({ name }) => name.split(" ")[0]!)), "help", "version"]
    throw new UsageError(`There is no command "${first}"${didYouMean(first!, names)}`)
  }
  if (second !== undefined && !second.startsWith("-")) {
    const names = group.map(({ name }) => name.split(" ")[1]!)
    throw new UsageError(`There is no command "${first} ${second}"${didYouMean(second, names)}`)
  }
  return { group }
}

function printHelp(ui: Ui, words: string[]): void {
  if (words.length === 0) return printOverview(ui, COMMANDS)
  const { command, group } = find(words)
  if (command) printCommand(ui, command)
  else printGroup(ui, words[0]!, group)
}
