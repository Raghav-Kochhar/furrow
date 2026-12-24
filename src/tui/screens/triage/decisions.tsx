// The five answers to an issue that waits in triage, on the triage screen and on the page of the issue.

import { acceptIssues, snoozeIssues } from "../../../core/actions/issues.ts"
import { useServices } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { SnoozeMenu } from "../inbox/snooze.tsx"
import { AcceptSteps, DeclineDialog, DuplicateSearch, nameOf } from "./dialogs.tsx"

export interface Decision {
  key: string
  name: string
  run: () => void
}

/** Registers the keys that decide about these issues. Nothing is registered while there are none. */
export function useDecisions(teamId: string, ids: string[]): Decision[] {
  const { ws, ui } = useServices()
  const snooze = () =>
    ui.open(
      <SnoozeMenu
        title={`Snooze ${nameOf(ws, ids)} until`}
        onPick={(until) => ui.perform(() => snoozeIssues(ws, ids, until))}
      />,
    )
  const decisions = [
    { key: "1", name: "Accept", title: "Accept", run: () => ui.perform(() => acceptIssues(ws, ids)) },
    {
      key: "2",
      name: "Accept…",
      title: "Accept with details",
      run: () => ui.open(<AcceptSteps teamId={teamId} ids={ids} />),
    },
    { key: "3", name: "Duplicate", title: "Mark as a duplicate", run: () => ui.open(<DuplicateSearch ids={ids} />) },
    { key: "4", name: "Decline", title: "Decline", run: () => ui.open(<DeclineDialog ids={ids} />) },
    { key: "5", name: "Snooze", title: "Snooze", run: snooze },
  ]
  useCommands(
    decisions.map(({ key, title, run }) => ({
      id: `triage.${key}`,
      title,
      keys: [key],
      group: "Triage",
      when: ids.length > 0,
      run: () => void run(),
    })),
    { priority: 2 },
  )
  return decisions
}
