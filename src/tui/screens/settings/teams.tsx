import { useState } from "react"
import { maintainCycles } from "../../../core/actions/cycles.ts"
import { createTeam } from "../../../core/actions/organize.ts"
import { isLive, isOpen } from "../../../core/model.ts"
import type { Team } from "../../../core/schema.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { useMemory, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { avatarSeg } from "../../kit/glyphs.ts"
import type { Seg, Segs } from "../../kit/line.tsx"
import type { Theme } from "../../theme/themes.ts"
import { Form } from "./form.tsx"
import { RowList, START, useRows, type Row } from "./rows.tsx"
import { TeamPage } from "./team-page.tsx"

export function sortedTeams(ws: Workspace): Team[] {
  return ws.all("teams").toSorted((a, b) => a.position - b.position)
}

export const teamIcon = (theme: Theme, team: Team): Seg => ({ text: "■", fg: theme.hues[team.hue] })

/** A key for a team name: "Sensor Hub" gives SEN. */
export function suggestKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^\d+/, "")
    .slice(0, 3)
}

const AVATARS = 6

/** The list of teams, or the settings of one of them. */
export function TeamSettings() {
  const ws = useWorkspace()
  const [teamId, setTeamId] = useMemory<string | null>("settings.team", null)
  const team = ws.get("teams", teamId)
  return team ? <TeamPage key={team.id} team={team} onClose={() => setTeamId(null)} /> : <TeamList onOpen={setTeamId} />
}

function TeamList({ onOpen }: { onOpen: (teamId: string) => void }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { height } = useSize()
  const rows: Row<Team>[] = [
    { kind: "heading", name: "Teams", note: "Issues, statuses and cycles belong to a team" },
    ...sortedTeams(ws).map((team): Row<Team> => {
      const issues = ws.where("issues", "teamId", team.id).filter(isLive)
      const open = issues.filter((issue) => isOpen(ws, issue))
      const people = [...new Set(open.map((issue) => issue.assigneeId))].flatMap((id) => ws.get("users", id) ?? [])
      return {
        kind: "item",
        id: team.id,
        data: team,
        icon: [teamIcon(theme, team)],
        name: team.name,
        value: [
          { text: team.key, width: 7, fg: theme.soft },
          { text: String(issues.length), width: 5, align: "right" },
          { text: " issues  ", fg: theme.faint },
          { text: String(open.length), width: 4, align: "right" },
          { text: " open   ", fg: theme.faint },
          { text: String(people.length), width: 2, align: "right" },
          { text: people.length === 1 ? " person  " : " people  ", fg: theme.faint },
          ...people.slice(0, AVATARS).flatMap((user, i): Segs => [
            { ...avatarSeg(theme, user), drop: 30 + i },
            { text: " ", drop: 30 + i },
          ]),
        ],
        hints: [["enter", "settings"]],
      }
    }),
  ]
  const state = useRows(rows, useMemory("settings.teams", START))
  const open = () => state.data && onOpen(state.data.id)
  useCommands(
    [
      {
        id: "teams.open",
        title: "Settings of this team",
        keys: ["return"],
        group: "Settings",
        hint: "open",
        run: open,
      },
      {
        id: "teams.create",
        title: "New team",
        keys: ["c"],
        group: "Settings",
        hint: "new",
        run: () => ui.open(<NewTeam onCreated={onOpen} />),
      },
    ],
    { priority: 1 },
  )
  return <RowList rows={rows} state={state} height={height} onOpen={open} />
}

function NewTeam({ onCreated }: { onCreated: (teamId: string) => void }) {
  const { ws, ui } = useServices()
  const [name, setName] = useState("")
  const [key, setKey] = useState("")
  const [description, setDescription] = useState("")
  const save = () =>
    ui.perform(() => {
      const team = ws.transact(`Created the team ${name.trim()}`, () => {
        const created = createTeam(ws, { name: name.trim(), key: key || suggestKey(name), description })
        maintainCycles(ws, ui.wallTime())
        return created
      })
      onCreated(team.id)
    })
  return (
    <Form
      title="New team"
      verb="create"
      onSave={save}
      fields={[
        { label: "Name", value: name, onChange: setName, placeholder: "Design" },
        {
          label: "Key",
          value: key,
          onChange: setKey,
          placeholder: name ? suggestKey(name) : "The start of its issue keys, such as DES in DES-12",
        },
        {
          label: "Description",
          value: description,
          onChange: setDescription,
          placeholder: "What the team looks after",
        },
      ]}
    />
  )
}
