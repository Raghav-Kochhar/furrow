import { existsSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { useState } from "react"
import { describeWorkspace, exportToFile } from "../../../cli/transfer.ts"
import { maintainCycles } from "../../../core/actions/cycles.ts"
import { renameWorkspace, replaceWorkspace, startEmpty } from "../../../core/actions/organize.ts"
import { slugify, toDate } from "../../../core/util.ts"
import { buildSample } from "../../../sample/build.ts"
import { useMemory, useServices, useSize, useTheme, useWorkspace, type Services } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Confirm, Prompt } from "../../kit/dialog.tsx"
import { cutText } from "../../kit/line.tsx"
import { Form } from "./form.tsx"
import { RowList, START, roomy, useRows, type Row } from "./rows.tsx"
import { suggestKey } from "./teams.tsx"

interface Action {
  run: () => void
  title: string
  hint: string
}

/** Size of the file and of the recent changes that SQLite keeps next to it. */
function fileSize(path: string): string {
  const bytes = [path, `${path}-wal`].reduce((sum, file) => sum + (existsSync(file) ? statSync(file).size : 0), 0)
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} KB`
}

async function writeExport({ ws, ui }: Services, file: string): Promise<void> {
  try {
    await exportToFile(ws, file, ui.wallTime())
    ui.toast(`Exported ${describeWorkspace(ws)} to ${file}`)
  } catch (error) {
    ui.toast(`The file could not be written: ${(error as Error).message}`, { tone: "danger" })
  }
}

/** Puts other data in the place of the current one. Screens that show old rows are closed first. */
function replaceData({ ws, ui }: Services, change: () => void): boolean {
  while (ui.back());
  ui.replace({ name: "settings", section: "data" })
  try {
    change()
  } catch (error) {
    ui.toast((error as Error).message, { tone: "danger" })
    return false
  }
  ui.memory.clear()
  maintainCycles(ws, ui.wallTime())
  ui.toast(`This is now the workspace ${ws.setting("workspaceName", "")}`)
  return true
}

export function DataSettings() {
  const ws = useWorkspace()
  const services = useServices()
  const { ui, copy } = services
  const theme = useTheme()
  const { height } = useSize()
  const name = ws.setting("workspaceName", "")
  const inFile = ws.db.filename !== ":memory:"
  const path = resolve(ws.db.filename)

  const rename = () =>
    ui.open(
      <Prompt
        title="Name of the workspace"
        initial={name}
        onSubmit={(text) => ui.perform(() => renameWorkspace(ws, text))}
      />,
    )
  const copyPath = async () => {
    await copy(path)
    ui.toast("Copied the path of the file")
  }
  const exportAll = () => {
    const suggested = join(homedir(), `${slugify(name) || "furrow"}-${toDate(ui.wallTime())}.json`)
    ui.open(
      <Prompt
        title="Export to this file"
        initial={suggested}
        onSubmit={(text) => {
          if (!text) return false
          const file = resolve(text.replace(/^~(?=[\\/])/, homedir()))
          if (!existsSync(file)) return void writeExport(services, file)
          ui.open(
            <Confirm
              title="Replace the file?"
              text={`${file} exists already.`}
              action="Replace"
              onConfirm={() => void writeExport(services, file)}
            />,
          )
        }}
      />,
    )
  }
  const warning = `This deletes ${cutText(name, 24)}: ${describeWorkspace(ws)}. Export it first if you may want it back.`
  const loadSample = () =>
    ui.open(
      <Confirm
        title="Load the sample workspace?"
        text={warning}
        action="Delete and load"
        onConfirm={() =>
          replaceData(services, () => replaceWorkspace(ws, "Loaded the sample workspace", buildSample(ui.wallTime())))
        }
      />,
    )
  const empty = () =>
    ui.open(
      <Confirm
        title="Start with an empty workspace?"
        text={warning}
        action="Continue"
        onConfirm={() => ui.open(<StartEmpty />)}
      />,
    )

  const size: Row<Action>[] = inFile
    ? [{ kind: "fact", name: "Size", value: [{ text: fileSize(path), fg: theme.soft }] }]
    : []
  const list: Row<Action>[] = [
    { kind: "heading", name: "Workspace" },
    {
      kind: "item",
      id: "name",
      data: { run: rename, title: "Rename the workspace", hint: "rename" },
      name: "Name",
      value: [{ text: name, grow: true }],
      hints: [["enter", "rename"]],
    },
    inFile
      ? {
          kind: "item",
          id: "file",
          data: { run: () => void copyPath(), title: "Copy the path of the file", hint: "copy" },
          name: "File",
          value: [{ text: path, grow: true }],
          hints: [["enter", "copy path"]],
        }
      : {
          kind: "fact",
          name: "File",
          value: [{ text: "None. Everything is gone when Furrow closes", fg: theme.soft, grow: true }],
        },
    ...size,
    { kind: "fact", name: "Content", value: [{ text: describeWorkspace(ws), fg: theme.soft, grow: true }] },
    { kind: "heading", name: "Backup" },
    {
      kind: "item",
      id: "export",
      data: { run: exportAll, title: "Export everything to a file", hint: "export" },
      name: "Export",
      value: [{ text: "Write everything to a JSON file", fg: theme.soft, grow: true }],
      hints: [["enter", "export"]],
    },
    { kind: "heading", name: "Start over", note: "Deletes what is here now" },
    {
      kind: "item",
      id: "sample",
      data: { run: loadSample, title: "Load the sample workspace", hint: "load" },
      name: "Sample",
      value: [{ text: "A made-up company to try things out", fg: theme.soft, grow: true }],
      hints: [["enter", "load"]],
    },
    {
      kind: "item",
      id: "empty",
      data: { run: empty, title: "Start with an empty workspace", hint: "start" },
      name: "Empty",
      value: [{ text: "One team, one person and no issues", fg: theme.soft, grow: true }],
      hints: [["enter", "start"]],
    },
  ]
  const rows = roomy(list, height)
  const state = useRows(rows, useMemory("settings.data", START))
  const { run, title, hint } = state.data!
  useCommands(
    [
      { id: "data.run", title, keys: ["return"], group: "Data", hint, run },
      ...rows.flatMap((row) =>
        row.kind === "item" && row.data !== state.data
          ? [{ id: `data.${row.id}`, title: row.data.title, group: "Data", run: row.data.run }]
          : [],
      ),
    ],
    { priority: 1 },
  )
  return <RowList rows={rows} state={state} height={height} onOpen={run} />
}

function StartEmpty() {
  const services = useServices()
  const { ws } = services
  const [name, setName] = useState("")
  const [userName, setUserName] = useState(ws.me.name)
  const [teamName, setTeamName] = useState("")
  const [teamKey, setTeamKey] = useState("")
  const save = () =>
    replaceData(services, () =>
      startEmpty(ws, {
        name: name.trim(),
        userName: userName.trim(),
        teamName: teamName.trim(),
        teamKey: teamKey || suggestKey(teamName),
      }),
    )
  return (
    <Form
      title="Start with an empty workspace"
      verb="start"
      onSave={save}
      fields={[
        { label: "Workspace", value: name, onChange: setName, placeholder: "The name of your company or project" },
        { label: "Your name", value: userName, onChange: setUserName },
        { label: "First team", value: teamName, onChange: setTeamName, placeholder: "Design" },
        {
          label: "Team key",
          value: teamKey,
          onChange: setTeamKey,
          placeholder: teamName ? suggestKey(teamName) : "The start of its issue keys, such as DES in DES-12",
        },
      ]}
    />
  )
}
