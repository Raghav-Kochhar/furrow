import type { Command } from "./command.ts"
import type { Ui } from "./ui.ts"

const usageOf = (command: Command) => `${command.name} ${command.usage}`.trim()

const listed = (commands: Command[]) => commands.map((command): [string, string] => [usageOf(command), command.about])

export function printOverview(ui: Ui, commands: Command[]): void {
  ui.paragraph("Furrow, a keyboard-first issue tracker for the terminal")
  ui.heading("Usage")
  ui.pairs(
    [
      ["furrow", "Open the app"],
      ["furrow COMMAND", "Run one command"],
      ["furrow mcp", "Start the MCP server for agents"],
    ],
    { indent: 2, nameStyle: "cyan" },
  )
  ui.heading("Commands")
  ui.pairs(
    [...listed(commands), ["help COMMAND", "Explain a command and its options"], ["version", "Print the version"]],
    { indent: 2, nameStyle: "cyan" },
  )
  ui.heading("Global option")
  ui.pairs([["--db FILE", "Use this workspace file instead of the default one"]], { indent: 2, nameStyle: "cyan" })
  ui.heading("Examples")
  ui.paragraph("furrow issue list --assignee me", { indent: 2 })
  ui.paragraph("furrow help issue create", { indent: 2 })
}

export function printGroup(ui: Ui, group: string, commands: Command[]): void {
  ui.line(ui.paint("bold", `furrow ${group}`))
  ui.line()
  ui.pairs(listed(commands), { indent: 2, nameStyle: "cyan" })
  ui.line()
  ui.paragraph(`Run "furrow help ${commands[0]!.name}" for the options of a command.`)
}

export function printCommand(ui: Ui, command: Command): void {
  const options = Object.entries(command.options)
  ui.paragraph(`furrow ${usageOf(command)}${options.length ? " [options]" : ""}`, { style: "bold" })
  ui.paragraph([command.about, command.details].filter(Boolean).join(". "))
  if (options.length) {
    ui.heading("Options")
    ui.pairs(
      options.map(([name, option]) => [
        `--${name}${option.hint ? ` ${option.hint}` : ""}`,
        option.about + (option.multiple ? " (repeatable)" : ""),
      ]),
      { indent: 2, nameStyle: "cyan" },
    )
  }
  ui.heading(command.examples.length === 1 ? "Example" : "Examples")
  for (const example of command.examples) ui.paragraph(example, { indent: 2 })
}
