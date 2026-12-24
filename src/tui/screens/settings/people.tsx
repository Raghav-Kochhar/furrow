import { useState } from "react"
import { savePerson, updateUser } from "../../../core/actions/organize.ts"
import { isLive, isOpen } from "../../../core/model.ts"
import { HUES, type Hue, type User } from "../../../core/schema.ts"
import { slugify } from "../../../core/util.ts"
import { useMemory, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { avatarSeg } from "../../kit/glyphs.ts"
import { Picker } from "../../kit/picker.tsx"
import { HuePicker } from "../../overlays/hue-picker.tsx"
import { Form } from "../../kit/form.tsx"
import { RowList, START, roomy, useRows, type Row } from "./rows.tsx"

const ROLES: Record<User["role"], string> = { admin: "Admin", member: "Member", guest: "Guest" }

export function PeopleSettings() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { height } = useSize()
  const longestHandle = Math.max(...ws.all("users").map((user) => user.handle.length))
  const group = (kind: User["kind"]) =>
    ws
      .all("users")
      .filter((user) => user.kind === kind)
      .toSorted((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
      .map((user): Row<User> => ({
        kind: "item",
        id: user.id,
        data: user,
        icon: [user.active ? avatarSeg(theme, user) : { ...avatarSeg(theme, user), fg: theme.faint, bg: theme.line }],
        name: user.name,
        quiet: !user.active,
        value: [
          { text: `@${user.handle}`, width: longestHandle + 3, fg: theme.soft },
          {
            text: String(
              ws.where("issues", "assigneeId", user.id).filter((issue) => isLive(issue) && isOpen(ws, issue)).length,
            ),
            width: 3,
            align: "right",
          },
          { text: " open  ", fg: theme.faint },
          {
            text: user.active ? ROLES[user.role] : "Deactivated",
            width: 12,
            fg: user.active ? theme.soft : theme.warn,
          },
          { text: user.id === ws.me.id ? `${user.title} (you)` : user.title, fg: theme.soft, grow: true, min: 12 },
        ],
        hints: [
          ["enter", "issues"],
          ["e", "edit"],
        ],
      }))
  const agents = group("agent")
  const list: Row<User>[] = [
    { kind: "heading", name: "People" },
    ...group("human"),
    ...(agents.length
      ? [
          {
            kind: "heading",
            name: "Agents",
            note: "Programs that work on issues, such as a coding assistant",
          } as const,
          ...agents,
        ]
      : []),
  ]
  const rows = roomy(list, height)
  const state = useRows(rows, useMemory("settings.people", START))
  const user = state.data!
  const open = () => ui.go({ name: "person", userId: user.id })
  useCommands(
    [
      { id: "people.open", title: "Issues of this person", keys: ["return"], group: "People", hint: "open", run: open },
      {
        id: "people.create",
        title: "Add a person",
        keys: ["c"],
        group: "People",
        hint: "add",
        run: () => ui.open(<PersonForm onSaved={state.point} />),
      },
      {
        id: "people.edit",
        title: "Edit the person",
        keys: ["e"],
        group: "People",
        hint: "edit",
        run: () => ui.open(<PersonForm user={user} onSaved={state.point} />),
      },
      {
        id: "people.color",
        title: "Change the color of the person",
        keys: ["o"],
        group: "People",
        hint: "color",
        run: () =>
          ui.open(
            <HuePicker
              title={`Color of ${user.name}`}
              current={user.hue}
              onPick={(hue) => ui.perform(() => updateUser(ws, user.id, { hue }))}
            />,
          ),
      },
      {
        id: "people.active",
        title: user.active ? "Deactivate the person" : "Reactivate the person",
        keys: ["a"],
        group: "People",
        hint: user.active ? "deactivate" : "reactivate",
        run: () =>
          ui.perform(() =>
            ws.transact(`${user.active ? "Deactivated" : "Reactivated"} ${user.name}`, () =>
              updateUser(ws, user.id, { active: !user.active }),
            ),
          ),
      },
    ],
    { priority: 1 },
  )
  return <RowList rows={rows} state={state} height={height} onOpen={open} />
}

function PersonForm({ user, onSaved }: { user?: User; onSaved: (userId: string) => void }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const [name, setName] = useState(user?.name ?? "")
  const [handle, setHandle] = useState(user?.handle ?? "")
  const [title, setTitle] = useState(user?.title ?? "")
  const [email, setEmail] = useState(user?.email ?? "")
  const [role, setRole] = useState<User["role"]>(user?.role ?? "member")
  const [hue, setHue] = useState<Hue>(user?.hue ?? HUES[ws.all("users").length % HUES.length]!)
  const suggested = slugify(name).split("-")[0]!
  const pickRole = () =>
    ui.open(
      <Picker
        title="Role"
        items={Object.entries(ROLES).map(([id, label]) => ({ id, name: label }))}
        checked={[role]}
        onPick={(id) => setRole(id as User["role"])}
      />,
    )
  return (
    <Form
      title={user ? `Edit ${user.name}` : "Add a person"}
      verb="save"
      onSave={() =>
        ui.perform(() =>
          onSaved(savePerson(ws, { id: user?.id, name, handle: handle || suggested, title, email, role, hue }).id),
        )
      }
      fields={[
        {
          label: "Name",
          value: name,
          onChange: setName,
          placeholder: "First and last name",
          problem: !name.trim() && "A person needs a name",
        },
        {
          label: "Handle",
          value: handle,
          onChange: setHandle,
          placeholder: suggested || "One word, for @mentions",
        },
        { label: "Title", value: title, onChange: setTitle, placeholder: "What they do" },
        { label: "Email", value: email, onChange: setEmail, placeholder: "Optional" },
        { label: "Role", gap: true, shown: [{ text: ROLES[role] }], onPick: pickRole },
        {
          label: "Color",
          shown: [{ text: "███", fg: theme.hues[hue] }, { text: ` ${hue[0]!.toUpperCase()}${hue.slice(1)}` }],
          onPick: () => ui.open(<HuePicker title="Color" current={hue} onPick={setHue} />),
        },
      ]}
    />
  )
}
