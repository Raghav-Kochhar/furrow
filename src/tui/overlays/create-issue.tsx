import { createIssue, type NewIssue } from "../../core/actions/issues.ts"
import { useServices } from "../context.tsx"
import { Prompt } from "../kit/dialog.tsx"

export interface CreateIssueProps {
  teamId: string
  defaults?: Partial<NewIssue>
}

/** The form for a new issue. */
export function CreateIssue({ teamId, defaults }: CreateIssueProps) {
  const { ws, ui } = useServices()
  return (
    <Prompt
      title="New issue"
      placeholder="Title"
      onSubmit={(title) => ui.perform(() => createIssue(ws, { teamId, ...defaults, title }))}
    />
  )
}
