import { decodePasteBytes, type TextareaRenderable } from "@opentui/core"
import { usePaste, useRenderer } from "@opentui/react"
import { useContext, useEffect, useRef, useState, type RefObject } from "react"
import { createIssue, type NewIssue } from "../../core/actions/issues.ts"
import { deleteDraft, saveDraft } from "../../core/actions/organize.ts"
import { issueKey } from "../../core/model.ts"
import type { Draft, Issue, Template, User } from "../../core/schema.ts"
import { formatAge, plural } from "../../core/util.ts"
import { useClose, useNow, useServices, useSize, useTheme, useToday, useUi, useWorkspace } from "../context.tsx"
import { ScopeContext, useCommands, type Command } from "../keys.tsx"
import { Confirm, Dialog, Field, TextArea } from "../kit/dialog.tsx"
import { mentionSegs, useMentions } from "../kit/editor.tsx"
import { keySeg } from "../kit/glyphs.ts"
import { Line, textWidth, type Seg, type Segs } from "../kit/line.tsx"
import { Picker } from "../kit/picker.tsx"
import {
  fitForm,
  hasText,
  ownFields,
  templateReplaces,
  withTemplate,
  type IssueForm,
  type UsedTemplate,
} from "./create-issue/form.ts"
import { PropertyMenu, chipSegs, teamProperties, type PropertyId } from "./create-issue/properties.tsx"

export interface CreateIssueProps {
  teamId: string
  defaults?: Partial<NewIssue>
}

type Stop = "title" | "description" | PropertyId

const GROUP = "New issue"

/** The form for a new issue. */
export function CreateIssue({ teamId, defaults }: CreateIssueProps) {
  const ws = useWorkspace()
  const { ui, editText } = useServices()
  const theme = useTheme()
  const now = useNow()
  const close = useClose()
  const renderer = useRenderer()
  const scope = useContext(ScopeContext)
  // A menu on top of the form takes the keyboard, and the field gets it back when the menu closes.
  const active = useUi(() => ui.scope) === scope
  const [form, setForm] = useState(() => fitForm(ws, { teamId, ...defaults }))
  const [stop, setStop] = useState<Stop>("title")
  const [draftId, setDraftId] = useState<string | null>(null)
  // Text that the form opens with, such as that of a copied issue, does not count until the user changes it.
  const [used, setUsed] = useState<UsedTemplate | null>({
    filled: form,
    before: { ...form, title: "", description: "" },
  })
  const [more, setMore] = useState(false)
  const [untitled, setUntitled] = useState(false)
  // The description field only reads its text once, so text that comes from elsewhere needs a new field.
  const [round, setRound] = useState(0)
  const area = useRef<TextareaRenderable>(null)
  const { people, track } = useMentions(area, active && stop === "description")

  const properties = teamProperties(ws.get("teams", form.teamId)!)
  const stops: Stop[] = [
    "team",
    "title",
    "description",
    ...properties.map(({ id }) => id).filter((id) => id !== "team"),
  ]
  const drafts = ws
    .all("drafts")
    .filter((draft) => draft.id !== draftId)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)

  const change = (patch: Partial<IssueForm>) => setForm((current) => fitForm(ws, { ...current, ...patch }))
  const setTitle = (title: string) => {
    change({ title })
    setUntitled(false)
  }
  const setDescription = (description: string) => {
    change({ description })
    setRound((n) => n + 1)
  }
  const refill = (next: IssueForm, template: UsedTemplate | null = null) => {
    setForm(next)
    setUsed(template)
    setRound((n) => n + 1)
    setUntitled(false)
    setStop("title")
  }

  const step = (by: number) => {
    // The property under the cursor can disappear with a change of the team.
    const at = Math.max(0, stops.indexOf(stop))
    setStop(stops[(at + by + stops.length) % stops.length]!)
  }
  const openMenu = (id: PropertyId) => ui.open(<PropertyMenu id={id} form={form} onChange={change} />)

  const create = () => {
    if (!form.title.trim()) {
      setUntitled(true)
      return setStop("title")
    }
    // One step, so that undo also brings the draft back.
    const created = ui.perform(() =>
      ws.transact(
        (issue: Issue) => `Created ${issueKey(ws, issue)}`,
        () => {
          if (draftId) deleteDraft(ws, draftId)
          return createIssue(ws, form)
        },
      ),
    )
    if (!created) return
    if (!more) return close()
    setDraftId(null)
    refill({ ...form, title: "", description: "" })
  }

  /** True when there is text to keep. What a template filled in does not count until the user changes it. */
  const written = hasText(draftId ? form : ownFields(form, used))

  /** Stores the text as a draft when there is something new to store. Returns false when that failed. */
  const keep = (): boolean => {
    const { teamId: team, ...fields } = form
    const saved = ws.get("drafts", draftId)
    try {
      if (written) {
        if (saved && Bun.deepEquals([saved.teamId, saved.fields], [team, fields])) return true
        saveDraft(ws, { id: draftId ?? undefined, teamId: team, fields })
        ui.toast("Saved as a draft. Press c and then ctrl+o to continue")
      } else if (saved) {
        deleteDraft(ws, saved.id)
        ui.toast("Deleted the empty draft")
      }
      return true
    } catch (error) {
      ui.toast(`The draft was not saved: ${error instanceof Error ? error.message : error}`, { tone: "danger" })
      return false
    }
  }
  const leave = () => {
    if (keep()) close()
  }
  useEffect(() => {
    ui.onQuit.add(keep)
    return () => void ui.onQuit.delete(keep)
  })
  const resume = (draft: Draft) => {
    if (!keep()) return
    setDraftId(draft.id)
    refill(fitForm(ws, { teamId: draft.teamId, ...draft.fields }))
  }
  const chooseDraft = () => {
    if (drafts.length === 0) return ui.toast("There are no other drafts")
    ui.open(
      <Picker
        title="Drafts"
        width={72}
        items={drafts.map((draft) => ({
          id: draft.id,
          name: draft.fields.title.trim() || draft.fields.description.trim().split("\n")[0]!,
          icon: [{ text: ws.get("teams", draft.teamId)!.key.padEnd(4), fg: theme.faint }],
          aside: [{ text: ` ${formatAge(draft.updatedAt, now)}`, fg: theme.faint }],
        }))}
        onPick={(id) => resume(ws.get("drafts", id)!)}
      />,
    )
  }

  const fillFrom = (template: Template) => {
    // Another template takes the place of the first one.
    const own = ownFields(form, used)
    const { title, description } = template.fields
    const fill = () => {
      const filled = fitForm(ws, withTemplate(own, template.fields))
      const before = { ...own, ...(title && { title: "" }), ...(description && { description: "" }) }
      refill(filled, { filled, before })
    }
    if (!templateReplaces(own, template.fields)) return fill()
    ui.open(
      <Confirm
        title={`Use the template ${template.name}?`}
        text="It replaces the text that you have written."
        action="Replace"
        onConfirm={fill}
      />,
    )
  }
  const chooseTemplate = () => {
    const team = ws.get("teams", form.teamId)!
    const templates = ws.where("templates", "teamId", team.id).toSorted((a, b) => a.position - b.position)
    if (templates.length === 0) return ui.toast(`${team.name} has no templates`)
    ui.open(
      <Picker
        title={`Templates of ${team.name}`}
        width={72}
        items={templates.map(({ id, name, description }) => ({
          id,
          name,
          aside: [{ text: description, fg: theme.faint }],
        }))}
        onPick={(id) => fillFrom(ws.get("templates", id)!)}
      />,
    )
  }
  const editElsewhere = async () => {
    const edited = await editText(form.description, "new-issue.md")
    if (edited === null) return ui.toast("The text did not change")
    setDescription(edited)
  }

  usePaste((event) => {
    if (!active || stop !== "title") return
    const [first, ...rest] = decodePasteBytes(event.bytes)
      .trim()
      .split(/\r\n?|\n/)
    const body = rest.join("\n").trim()
    if (!body) return
    event.preventDefault()
    renderer.currentFocusedEditor?.insertText(first!.trim())
    setDescription([form.description.trimEnd(), body].filter(Boolean).join("\n\n"))
  })

  const property = properties.find(({ id }) => id === stop)
  const commands: Command[] = [
    { id: "create.submit", title: "Create the issue", keys: ["ctrl+s"], run: create },
    ...properties.map(({ id, name, keys }) => ({
      id: `create.${id}`,
      title: `Choose the ${name.toLowerCase()}`,
      keys,
      run: () => openMenu(id),
    })),
    { id: "create.template", title: "Use a template", keys: ["ctrl+t"], run: chooseTemplate },
    { id: "create.drafts", title: "Continue a draft", keys: ["ctrl+o"], run: chooseDraft },
    {
      id: "create.more",
      title: more ? "Close after creating" : "Create more than one",
      keys: ["alt+m"],
      run: () => setMore(!more),
    },
    {
      id: "create.external",
      title: "Write the description in your editor",
      keys: ["ctrl+e"],
      run: () => void editElsewhere(),
    },
    { id: "create.next", title: "Next field", keys: ["tab"], hidden: true, run: () => step(1) },
    { id: "create.previous", title: "Previous field", keys: ["shift+tab"], hidden: true, run: () => step(-1) },
    { id: "create.palette", title: "Command palette", keys: ["ctrl+k"], hidden: true, run: () => ui.openPalette() },
  ]
  const onProperty: Command[] = [
    { id: "chip.open", title: "Open the menu", keys: ["return", "space"], run: () => openMenu(property!.id) },
    { id: "chip.right", title: "Next property", keys: ["right", "l"], run: () => step(1) },
    { id: "chip.left", title: "Previous property", keys: ["left", "h"], run: () => step(-1) },
    {
      id: "chip.clear",
      title: "Clear the property",
      keys: ["delete", "backspace"],
      when: property?.clear !== undefined,
      run: () => change(property!.clear!),
    },
  ]
  useCommands(
    commands.map((command) => ({ ...command, group: GROUP })),
    { typing: true },
  )
  useCommands(
    onProperty.map((command) => ({ ...command, hidden: true, when: property !== undefined && command.when !== false })),
  )

  return (
    <Dialog
      title="New issue"
      width={92}
      height={17}
      aside={
        drafts.length > 0
          ? [
              { text: `${plural(drafts.length, "draft")} `, fg: theme.faint, onClick: chooseDraft },
              { text: "ctrl+o", fg: theme.soft, onClick: chooseDraft },
            ]
          : []
      }
      hints={[
        ["tab", "next field"],
        ["ctrl+t", "template"],
        ["esc", written ? "save as a draft" : "close"],
      ]}
      onEscape={leave}
    >
      <FormBody
        form={form}
        focus={active ? stop : null}
        area={area}
        round={round}
        people={people}
        untitled={untitled}
        more={more}
        onTitle={setTitle}
        onDescription={(description) => {
          change({ description })
          track()
        }}
        onStop={setStop}
        onMenu={(id) => {
          setStop(id)
          openMenu(id)
        }}
        onMore={() => setMore(!more)}
        onCreate={create}
      />
    </Dialog>
  )
}

interface FormBodyProps {
  form: IssueForm
  /** Null while a menu is open on top of the form. */
  focus: Stop | null
  area: RefObject<TextareaRenderable | null>
  round: number
  people: User[]
  untitled: boolean
  more: boolean
  onTitle: (title: string) => void
  onDescription: (description: string) => void
  onStop: (stop: Stop) => void
  onMenu: (id: PropertyId) => void
  onMore: () => void
  onCreate: () => void
}

function FormBody({ form, focus, people, untitled, more, onMenu, ...props }: FormBodyProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width, height } = useSize()
  const [team, ...rest] = teamProperties(ws.get("teams", form.teamId)!).map((property) =>
    chipSegs(ws, theme, form, property, today, focus === property.id, () => onMenu(property.id)),
  )
  const chips = wrapChips(rest, width - CAPTION)
  const missing: Seg = { text: " An issue needs a title", fg: theme.danger }
  const titleWidth = untitled ? width - textWidth(missing.text) : width
  const rule = <Line width={width} segs={[{ text: "─", fill: true, grow: true, fg: theme.line }]} />
  return (
    <>
      <Line width={width} segs={[{ text: "alt+ ", fg: theme.faint }, ...team!]} />
      <box height={1} />
      <box flexDirection="row" width={width} height={1}>
        <Field
          value={form.title}
          onChange={props.onTitle}
          onSubmit={() => props.onStop("description")}
          placeholder="What needs to happen?"
          width={titleWidth}
          focused={focus === "title"}
          onFocus={() => props.onStop("title")}
        />
        {untitled && <Line width={width - titleWidth} segs={[missing]} />}
      </box>
      {rule}
      <TextArea
        key={props.round}
        ref={props.area}
        initial={form.description}
        onChange={props.onDescription}
        placeholder="Add details in Markdown. @ mentions a person."
        width={width}
        height={Math.max(1, height - chips.length - 7)}
        focused={focus === "description"}
        onFocus={() => props.onStop("description")}
      />
      {people.length > 0 ? <Line width={width} segs={mentionSegs(theme, people)} /> : rule}
      {chips.map((segs, i) => (
        <Line key={i} width={width} segs={[{ text: i === 0 ? "alt+ " : "     ", fg: theme.faint }, ...segs]} />
      ))}
      <box height={1} />
      <Line
        width={width}
        segs={[
          { text: more ? "● " : "○ ", fg: more ? theme.accent : theme.faint, onClick: props.onMore },
          { text: "Create more ", fg: more ? theme.text : theme.soft, onClick: props.onMore },
          { text: "alt+m", fg: theme.faint, onClick: props.onMore },
          { text: "", grow: true },
          { ...keySeg(theme, "ctrl+s"), onClick: props.onCreate },
          { text: " Create issue ", fg: theme.onAccent, bg: theme.accent, bold: true, onClick: props.onCreate },
        ]}
      />
    </>
  )
}

/** Cells for "alt+ " in front of the chips. */
const CAPTION = 5

/** Sets chips side by side and starts a new row when one does not fit. */
function wrapChips(chips: Seg[][], width: number): Segs[] {
  const rows: Seg[][] = [[]]
  const cells = (segs: Seg[]) => segs.reduce((sum, seg) => sum + textWidth(seg.text), 0)
  for (const chip of chips) {
    const row = rows.at(-1)!
    if (row.length === 0) row.push(...chip)
    else if (cells(row) + 1 + cells(chip) <= width) row.push({ text: " " }, ...chip)
    else rows.push([...chip])
  }
  return rows
}
