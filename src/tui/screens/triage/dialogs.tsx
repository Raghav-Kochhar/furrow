// The questions behind the triage decisions.

import { useState } from "react"
import { addComment } from "../../../core/actions/comments.ts"
import { declineIssues, relateIssues, updateIssues } from "../../../core/actions/issues.ts"
import { cycleName, cyclePhase, defaultStatus, issueKey, teamCycles, teamStatuses } from "../../../core/model.ts"
import { formatDate, plural } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { useClose, useServices, useSize, useTheme, useToday } from "../../context.tsx"
import { IssueSearch, peopleItems } from "../../issues/pickers.tsx"
import { Dialog, Field } from "../../kit/dialog.tsx"
import { avatarSeg, statusSeg } from "../../kit/glyphs.ts"
import { Line } from "../../kit/line.tsx"
import { Picker } from "../../kit/picker.tsx"

const NONE = "none"

/** "NAV-12", or "3 issues". */
export function nameOf(ws: Workspace, ids: string[]): string {
  return ids.length === 1 ? issueKey(ws, ws.get("issues", ids[0])!) : plural(ids.length, "issue")
}

interface Choice {
  statusId?: string
  assigneeId?: string | null
}

/** Accepts issues in short steps: status, assignee, cycle. Nothing changes before the last one. */
export function AcceptSteps({ teamId, ids, choice = {} }: { teamId: string; ids: string[]; choice?: Choice }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const team = ws.get("teams", teamId)!
  const cycles = team.cycles ? teamCycles(ws, teamId).filter((cycle) => cyclePhase(cycle, today) !== "past") : []
  const title = (step: number, name: string) =>
    `Accept ${nameOf(ws, ids)}: ${name} (${step} of ${cycles.length > 0 ? 3 : 2})`
  const next = (made: Choice) => ui.open(<AcceptSteps teamId={teamId} ids={ids} choice={{ ...choice, ...made }} />)
  const finish = (patch: { assigneeId: string | null; cycleId?: string | null }) =>
    ui.perform(() =>
      ws.transact(`Accepted ${nameOf(ws, ids)} into ${ws.get("statuses", choice.statusId)!.name}`, () =>
        updateIssues(ws, ids, { statusId: choice.statusId, ...patch }),
      ),
    )

  if (choice.statusId === undefined) {
    const statuses = teamStatuses(ws, teamId).filter(({ category }) => category !== "triage" && category !== "canceled")
    return (
      <Picker
        title={title(1, "status")}
        items={statuses.map((status) => ({
          id: status.id,
          name: status.name,
          icon: [statusSeg(ws, theme, status)],
        }))}
        checked={[defaultStatus(ws, teamId).id]}
        onPick={(statusId) => next({ statusId })}
      />
    )
  }
  if (choice.assigneeId === undefined) {
    const assignees = new Set(ids.map((id) => ws.get("issues", id)!.assigneeId ?? NONE))
    return (
      <Picker
        title={title(2, "assignee")}
        items={[{ id: NONE, name: "Unassigned", icon: [avatarSeg(theme, undefined)] }, ...peopleItems(ws, theme)]}
        checked={assignees.size === 1 ? [...assignees] : []}
        onPick={(id) => {
          const assigneeId = id === NONE ? null : id
          if (cycles.length > 0) next({ assigneeId })
          else finish({ assigneeId })
        }}
      />
    )
  }
  const { assigneeId } = choice
  return (
    <Picker
      title={title(3, "cycle")}
      items={[
        { id: NONE, name: "No cycle" },
        ...cycles.map((cycle) => ({
          id: cycle.id,
          name: cycleName(cycle),
          group: cyclePhase(cycle, today) === "current" ? "Current" : "Upcoming",
          aside: [
            { text: `${formatDate(cycle.startDate, today)} to ${formatDate(cycle.endDate, today)}`, fg: theme.faint },
          ],
        })),
      ]}
      onPick={(id) => finish({ assigneeId, cycleId: id === NONE ? null : id })}
    />
  )
}

/** Finds the issue that says the same, and closes these as its duplicates. */
export function DuplicateSearch({ ids }: { ids: string[] }) {
  const { ws, ui } = useServices()
  return (
    <IssueSearch
      title={`${nameOf(ws, ids)} ${ids.length === 1 ? "is a duplicate" : "are duplicates"} of`}
      exclude={ids}
      onPick={(otherId) => {
        if (!otherId) return
        ui.perform(() =>
          ws.transact(`Marked ${nameOf(ws, ids)} as duplicate of ${nameOf(ws, [otherId])}`, () => {
            for (const id of ids) relateIssues(ws, id, "duplicates", otherId)
          }),
        )
      }}
    />
  )
}

/** Declines issues, with a comment for the person who reported them when there is something to say. */
export function DeclineDialog({ ids }: { ids: string[] }) {
  const { ws, ui } = useServices()
  const close = useClose()
  const [text, setText] = useState("")
  const submit = () => {
    const done = ui.perform(() =>
      ws.transact(`Declined ${nameOf(ws, ids)}`, () => {
        if (text.trim()) for (const id of ids) addComment(ws, { subject: "issue", subjectId: id, body: text })
        declineIssues(ws, ids)
      }),
    )
    if (done) close()
  }
  return (
    <Dialog
      title={`Decline ${nameOf(ws, ids)}`}
      width={72}
      height={3}
      hints={[
        ["enter", "decline"],
        ["esc", "cancel"],
      ]}
    >
      <DeclineForm text={text} onChange={setText} onSubmit={submit} several={ids.length > 1} />
    </Dialog>
  )
}

function DeclineForm(props: {
  text: string
  onChange: (text: string) => void
  onSubmit: () => void
  several: boolean
}) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <>
      <Line
        width={width}
        segs={[
          {
            text: `Your reason becomes a comment on ${props.several ? "each issue" : "the issue"}. You can leave it empty.`,
            fg: theme.soft,
          },
        ]}
      />
      <Line width={width} segs={[]} />
      <Field
        value={props.text}
        onChange={props.onChange}
        onSubmit={props.onSubmit}
        placeholder="Why not?"
        width={width}
        focused
      />
    </>
  )
}
