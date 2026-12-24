// What a user can do with one or more issues, wherever they are shown.

import { useState } from "react"
import { archiveIssues, deleteIssues, setSubscribed, updateIssues } from "../../core/actions/issues.ts"
import { addLink, isFavorite, linkProblem, remindAboutIssue, toggleFavorite } from "../../core/actions/organize.ts"
import { branchName, issueKey } from "../../core/model.ts"
import { dateMs, plural } from "../../core/util.ts"
import { useServices, useTheme, useToday, type Services } from "../context.tsx"
import { useCommands, type Command } from "../keys.tsx"
import { Prompt } from "../kit/dialog.tsx"
import { Form } from "../kit/form.tsx"
import { cutText } from "../kit/line.tsx"
import { Picker } from "../kit/picker.tsx"
import { CreateIssue } from "../overlays/create-issue.tsx"
import {
  AssigneePicker,
  CyclePicker,
  DuePicker,
  EstimatePicker,
  LabelPicker,
  MilestonePicker,
  ParentPicker,
  PriorityPicker,
  ProjectPicker,
  RelationPicker,
  RepeatPicker,
  StatusPicker,
  TeamPicker,
  dateItems,
} from "./pickers.tsx"

/** Copies text and says so. */
export async function copyText({ copy, ui }: Services, text: string, what: string): Promise<void> {
  try {
    await copy(text)
    ui.toast(`Copied ${what}`)
  } catch {
    ui.toast("The clipboard is not available", { tone: "danger" })
  }
}

function CopyMenu({ ids }: { ids: string[] }) {
  const services = useServices()
  const { ws } = services
  const theme = useTheme()
  const issues = ids.flatMap((id) => ws.get("issues", id) ?? [])
  const each = (text: (issue: (typeof issues)[number]) => string) => issues.map(text).join("\n")
  const choices = [
    { id: "key", name: "Key", text: each((issue) => issueKey(ws, issue)) },
    { id: "branch", name: "Branch name", text: each((issue) => branchName(ws, issue)) },
    { id: "title", name: "Key and title", text: each((issue) => `${issueKey(ws, issue)} ${issue.title}`) },
    {
      id: "markdown",
      name: "Everything as Markdown",
      text: each((issue) => `# ${issueKey(ws, issue)} ${issue.title}\n\n${issue.description}\n`),
    },
  ]
  return (
    <Picker
      title="Copy"
      width={72}
      items={choices.map(({ id, name, text }) => ({
        id,
        name,
        aside: [{ text: cutText(text.split("\n")[0]!, 40), fg: theme.faint }],
      }))}
      onPick={(id) => {
        const choice = choices.find((entry) => entry.id === id)!
        void copyText(services, choice.text, choice.name.toLowerCase())
      }}
    />
  )
}

function LinkMenu({ issueId }: { issueId: string }) {
  const { ws, openUrl } = useServices()
  const theme = useTheme()
  return (
    <Picker
      title="Open link"
      width={72}
      items={ws.where("links", "issueId", issueId).map((link) => ({
        id: link.id,
        name: link.kind === "pr" ? `#${link.number} ${link.title}` : link.title,
        aside: [{ text: link.state ?? "link", fg: theme.faint }],
      }))}
      onPick={(id) => void openUrl(ws.get("links", id)!.url)}
    />
  )
}

function AddLink({ issueId }: { issueId: string }) {
  const { ws, ui } = useServices()
  const [url, setUrl] = useState("")
  const [title, setTitle] = useState("")
  return (
    <Form
      title={`Add a link to ${issueKey(ws, ws.get("issues", issueId)!)}`}
      verb="add"
      fields={[
        {
          label: "Address",
          value: url,
          onChange: setUrl,
          placeholder: "https://example.com/design",
          problem: linkProblem(url) ?? false,
        },
        { label: "Title", value: title, onChange: setTitle, placeholder: "Shown in place of the address" },
      ]}
      onSave={() => ui.perform(() => addLink(ws, issueId, url, title))}
    />
  )
}

function ReminderPicker({ issueId }: { issueId: string }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const nineOClock = (date: string) => dateMs(date) + 9 * 3_600_000
  return (
    <Picker
      title={`Remind me about ${issueKey(ws, ws.get("issues", issueId)!)}`}
      placeholder="tomorrow, friday, 2w"
      items={(query) => dateItems(theme, today, query, false).filter((item) => item.id > today)}
      onPick={(date) => ui.perform(() => remindAboutIssue(ws, issueId, nineOClock(date)))}
    />
  )
}

/** Registers the commands for the given issues. Nothing is registered while `ids` is empty. */
export function useIssueCommands(ids: string[], options: { priority?: number } = {}): void {
  const services = useServices()
  const { ws, ui, openUrl } = services
  const first = ws.get("issues", ids[0])
  const single = ids.length === 1
  const group = single && first ? issueKey(ws, first) : plural(ids.length, "issue")
  const links = first ? ws.where("links", "issueId", first.id) : []
  const watching = ids.every((id) => ws.get("issues", id)?.subscriberIds.includes(ws.me.id))

  const commands: Command[] = [
    {
      id: "issue.status",
      title: "Change status",
      keys: ["s"],
      hint: "status",
      run: () => ui.open(<StatusPicker ids={ids} />),
    },
    {
      id: "issue.priority",
      title: "Change priority",
      keys: ["p"],
      hint: "priority",
      run: () => ui.open(<PriorityPicker ids={ids} />),
    },
    {
      id: "issue.assign",
      title: "Assign to…",
      keys: ["a"],
      hint: "assign",
      run: () => ui.open(<AssigneePicker ids={ids} />),
    },
    {
      id: "issue.mine",
      title: "Assign to me",
      keys: ["m"],
      run: () => ui.perform(() => updateIssues(ws, ids, { assigneeId: ws.me.id })),
    },
    {
      id: "issue.labels",
      title: "Change labels",
      keys: ["l"],
      hint: "labels",
      run: () => ui.open(<LabelPicker ids={ids} />),
    },
    { id: "issue.estimate", title: "Change estimate", keys: ["e"], run: () => ui.open(<EstimatePicker ids={ids} />) },
    { id: "issue.due", title: "Set due date", keys: ["d"], run: () => ui.open(<DuePicker ids={ids} />) },
    { id: "issue.repeat", title: "Repeat", keys: ["shift+d"], run: () => ui.open(<RepeatPicker ids={ids} />) },
    { id: "issue.cycle", title: "Move to cycle", keys: ["shift+c"], run: () => ui.open(<CyclePicker ids={ids} />) },
    {
      id: "issue.project",
      title: "Move to project",
      keys: ["shift+p"],
      run: () => ui.open(<ProjectPicker ids={ids} />),
    },
    {
      id: "issue.milestone",
      title: "Move to milestone",
      keys: ["shift+m"],
      run: () => ui.open(<MilestonePicker ids={ids} />),
    },
    {
      id: "issue.team",
      title: "Move to another team",
      keys: ["shift+t"],
      run: () => ui.open(<TeamPicker ids={ids} />),
    },
    {
      id: "issue.parent",
      title: "Set parent issue",
      keys: ["shift+u"],
      run: () => ui.open(<ParentPicker ids={ids} />),
    },
    {
      id: "issue.relate",
      title: "Relate to another issue",
      keys: ["r"],
      when: single,
      run: () => ui.open(<RelationPicker issueId={ids[0]!} />),
    },
    {
      id: "issue.rename",
      title: "Rename",
      keys: ["t"],
      when: single,
      run: () =>
        ui.open(
          <Prompt
            title={`Rename ${group}`}
            initial={first!.title}
            onSubmit={(title) => ui.perform(() => updateIssues(ws, ids, { title }))}
          />,
        ),
    },
    { id: "issue.copy", title: "Copy…", keys: ["y"], run: () => ui.open(<CopyMenu ids={ids} />) },
    {
      id: "issue.branch",
      title: "Copy branch name",
      keys: ["shift+y"],
      when: single,
      run: () => void copyText(services, branchName(ws, first!), "the branch name"),
    },
    {
      id: "issue.open-link",
      title: "Open a link or pull request",
      keys: ["o"],
      when: single && links.length > 0,
      run: () => (links.length === 1 ? void openUrl(links[0]!.url) : ui.open(<LinkMenu issueId={ids[0]!} />)),
    },
    {
      id: "issue.link",
      title: "Add a link",
      keys: ["shift+l"],
      when: single,
      run: () => ui.open(<AddLink issueId={ids[0]!} />),
    },
    {
      id: "issue.duplicate",
      title: "Make a copy",
      keys: [],
      when: single,
      run: () => ui.open(<CreateIssue teamId={first!.teamId} defaults={{ ...first!, statusId: null, repeat: null }} />),
    },
    {
      id: "issue.watch",
      title: watching ? "Stop watching" : "Watch",
      keys: ["w"],
      run: () => ui.perform(() => setSubscribed(ws, ids, !watching)),
    },
    {
      id: "issue.remind",
      title: "Remind me later",
      keys: ["h"],
      when: single,
      run: () => ui.open(<ReminderPicker issueId={ids[0]!} />),
    },
    {
      id: "issue.favorite",
      title: single && isFavorite(ws, ids[0]!) ? "Remove from favorites" : "Add to favorites",
      keys: ["*"],
      when: single,
      run: () => ui.perform(() => toggleFavorite(ws, "issue", ids[0]!)),
    },
    { id: "issue.archive", title: "Archive", keys: ["shift+x"], run: () => ui.perform(() => archiveIssues(ws, ids)) },
    { id: "issue.delete", title: "Delete", keys: ["delete"], run: () => ui.perform(() => deleteIssues(ws, ids)) },
  ]
  useCommands(
    commands.map((command) => ({ ...command, group, when: first !== undefined && command.when !== false })),
    { priority: options.priority ?? 1 },
  )
}
