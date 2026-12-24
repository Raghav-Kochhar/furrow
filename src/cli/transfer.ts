// The whole workspace as one JSON file, and back.

import { readFile } from "node:fs/promises"
import { InputError } from "../core/external.ts"
import { everyRow } from "../core/model.ts"
import { TABLES, TABLE_NAMES, type ColumnKind, type TableName, type Tables } from "../core/schema.ts"
import { plural } from "../core/util.ts"
import type { Workspace } from "../core/workspace.ts"
import { command } from "./command.ts"

type Rows = { [T in TableName]: Tables[T][] }

/** Changes when an older Furrow could no longer read the file. */
const FORMAT = 1

const exported = (ws: Workspace) => ({
  furrow: FORMAT,
  exportedAt: new Date(ws.now()).toISOString(),
  tables: everyRow(ws),
})

/** Writes the whole workspace as JSON. An existing file is overwritten. */
export async function exportToFile(ws: Workspace, file: string): Promise<void> {
  await Bun.write(file, `${JSON.stringify(exported(ws), null, 2)}\n`)
}

const exportCommand = command({
  name: "export",
  usage: "[FILE]",
  about: "Write the whole workspace as JSON",
  details: "Without a file, the JSON goes to standard output. An existing file is overwritten.",
  words: { min: 0, max: 1 },
  options: {},
  examples: ["furrow export backup.json"],
  async run({ ws, words: [file], ui }) {
    if (file === undefined) return ui.json(exported(ws))
    await exportToFile(ws, file)
    ui.line(`Exported ${describeWorkspace(ws)} to ${file}`)
  },
})

const importCommand = command({
  name: "import",
  usage: "FILE",
  about: "Replace the workspace with an exported one",
  details: "Everything in the current workspace is deleted first. Without --yes, nothing changes.",
  words: { min: 1, max: 1, missing: "Say which file to import" },
  options: { yes: { type: "boolean", about: "Really replace the workspace" } },
  examples: ["furrow export before.json", "furrow import backup.json --yes"],
  async run({ ws, values, words, ui }) {
    const file = words[0]!
    const tables = parseExport(await read(file), file)
    if (!values.yes) {
      throw new InputError(
        `This deletes ${workspaceName(ws)} with ${describeWorkspace(ws)}, and puts ${describe(tables)} ` +
          `from ${file} in its place. It cannot be undone. Save a copy with "furrow export before.json", ` +
          "then run the import again with --yes",
      )
    }
    ws.replaceAll(`Imported ${file}`, tables)
    ui.line(`Imported ${describe(tables)} from ${file}`)
  },
})

export const transferCommands = [exportCommand, importCommand]

const workspaceName = (ws: Workspace) => `the workspace "${ws.setting("workspaceName", "")}"`

function counts(issues: number, projects: number, comments: number): string {
  return `${plural(issues, "issue")}, ${plural(projects, "project")} and ${plural(comments, "comment")}`
}
const describe = (rows: Rows) => counts(rows.issues.length, rows.projects.length, rows.comments.length)
export const describeWorkspace = (ws: Workspace) =>
  counts(ws.all("issues").length, ws.all("projects").length, ws.all("comments").length)

async function read(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8")
  } catch (error) {
    const missing = (error as { code?: string }).code === "ENOENT"
    throw new InputError(missing ? `There is no file "${file}"` : `Cannot read "${file}": ${(error as Error).message}`)
  }
}

const JS_TYPES: Record<Exclude<ColumnKind, "json">, string> = {
  text: "string",
  int: "number",
  real: "number",
  bool: "boolean",
}

/** Checks a file before it replaces anything, because a broken row would leave a workspace that cannot open. */
function parseExport(text: string, file: string): Rows {
  let content: { furrow?: unknown; tables?: Record<string, unknown> } | null
  try {
    content = JSON.parse(text)
  } catch {
    throw new InputError(`"${file}" is not a JSON file`)
  }
  const tables = content?.tables
  if (typeof content?.furrow !== "number" || typeof tables !== "object" || tables === null)
    throw new InputError(`"${file}" is not a Furrow export`)
  if (content.furrow > FORMAT)
    throw new InputError(`"${file}" comes from a newer version of Furrow. Update Furrow first`)

  for (const table of TABLE_NAMES) {
    const rows = tables[table]
    if (!Array.isArray(rows)) throw new InputError(`"${file}" has no list of ${table}`)
    rows.forEach((row, i) => {
      for (const [column, kind] of Object.entries(TABLES[table]) as [string, ColumnKind][]) {
        // An export of an earlier version does not have the newest columns.
        const value = row?.[column] ?? null
        const valid =
          column === "id"
            ? typeof value === "string"
            : kind === "json"
              ? table === "settings" || (typeof value === "object" && value !== null)
              : value === null || typeof value === JS_TYPES[kind]
        if (!valid) throw new InputError(`"${file}" is damaged: row ${i + 1} of ${table} has no valid ${column}`)
      }
    })
  }

  const rows = tables as unknown as Rows
  const ids = (table: TableName) => new Set(rows[table].map((row) => row.id))
  const [users, teams, statuses] = [ids("users"), ids("teams"), ids("statuses")]
  if (!users.has(rows.settings.find((setting) => setting.id === "me")?.value as string))
    throw new InputError(`"${file}" is damaged: it does not say which person uses the workspace`)
  const orphan = rows.issues.find((issue) => !teams.has(issue.teamId) || !statuses.has(issue.statusId))
  if (orphan) throw new InputError(`"${file}" is damaged: the issue "${orphan.title}" has no team or no status`)
  return rows
}
