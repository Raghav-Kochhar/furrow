import { useState } from "react"
import type { WorkspaceInput } from "../../core/actions/organize.ts"
import { Form } from "../kit/form.tsx"

/** A key for a team name: "Sensor Hub" gives SEN. */
export function suggestKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^\d+/, "")
    .slice(0, 3)
}

interface NewWorkspaceProps {
  /** The name to start with, for someone who has a workspace already. */
  userName?: string
  /** Returns false after an error. */
  onCreate: (input: WorkspaceInput) => boolean
}

/** Asks for the four things a new workspace needs. */
export function NewWorkspace({ userName: known = "", onCreate }: NewWorkspaceProps) {
  const [name, setName] = useState("")
  const [userName, setUserName] = useState(known)
  const [teamName, setTeamName] = useState("")
  const [teamKey, setTeamKey] = useState("")
  return (
    <Form
      title="New workspace"
      verb="create"
      onSave={() =>
        onCreate({
          name: name.trim(),
          userName: userName.trim(),
          teamName: teamName.trim(),
          teamKey: teamKey || suggestKey(teamName),
        })
      }
      fields={[
        {
          label: "Workspace",
          value: name,
          onChange: setName,
          placeholder: "The name of your company or project",
          problem: !name.trim() && "A workspace needs a name",
        },
        {
          label: "Your name",
          value: userName,
          onChange: setUserName,
          placeholder: "First and last name",
          problem: !userName.trim() && "Type your name",
        },
        {
          label: "First team",
          value: teamName,
          onChange: setTeamName,
          placeholder: "Design",
          problem: !teamName.trim() && "A team needs a name",
        },
        {
          label: "Team key",
          value: teamKey,
          onChange: setTeamKey,
          placeholder: suggestKey(teamName) || "The start of its issue keys, such as DES in DES-12",
        },
      ]}
    />
  )
}
