// Writing a status update: choose the health, then write below the outline of what changed.

import { HEALTH, healthOf, issueKey, projectChanges, updatesOf } from "../../../core/model.ts"
import type { Health, Issue } from "../../../core/schema.ts"
import { formatDate, toDate } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { useTheme, type Services } from "../../context.tsx"
import { healthSegs } from "../../kit/glyphs.ts"
import { Picker } from "../../kit/picker.tsx"

/** An update that is being written. It stays in memory when the user leaves, until it is posted. */
export interface UpdateDraft {
  health: Health
  body: string
  /** False when the user left the editor and kept the text. */
  open: boolean
}

export const draftKey = (projectId: string) => `project.${projectId}.draft`
export const updatesPage = (projectId: string) => `project.${projectId}.updates`
/** The part of the updates page that holds the editor. */
export const EDITOR_STOP = "editor"
export const COMMENT_STOP = "comment-editor"

const LISTED = 6

/**
 * What changed in a project since its last update, as Markdown below an empty line for the author's own words.
 * Empty when nothing changed.
 */
export function updateOutline(ws: Workspace, projectId: string, now: number): string {
  const last = updatesOf(ws, projectId)[0]
  const { finished, added, reached } = projectChanges(ws, projectId, last?.createdAt ?? 0)
  const list = (title: string, names: string[]) => {
    if (names.length === 0) return []
    const more = names.length - LISTED
    const shown = names.slice(0, LISTED).map((name) => `- ${name}`)
    return ["", `**${title}: ${names.length}**`, "", ...shown, ...(more > 0 ? [`- and ${more} more`] : [])]
  }
  const named = (issues: Issue[]) => issues.map((issue) => `${issueKey(ws, issue)} ${issue.title}`)
  const since = last ? `since ${formatDate(toDate(last.createdAt), toDate(now))}` : "so far"
  const lines = [
    ...list(
      `Milestones reached ${since}`,
      reached.map((milestone) => milestone.name),
    ),
    ...list(`Issues finished ${since}`, named(finished)),
    ...list(`Issues added ${since}`, named(added)),
  ]
  return lines.length > 0 ? `\n${lines.join("\n")}\n` : ""
}

/** Goes to the updates of a project and opens the editor there. */
export function openEditor({ ui }: Services, projectId: string, draft: UpdateDraft): void {
  ui.memory.set(draftKey(projectId), draft)
  ui.memory.set(`${updatesPage(projectId)}.stop`, EDITOR_STOP)
  const route = { name: "project", projectId, tab: "updates" } as const
  if (ui.route.name === "project" && ui.route.projectId === projectId) ui.replace(route)
  else ui.go(route)
}

/** Continues the draft that was kept, or asks for the health and starts a new one. */
export function startUpdate(services: Services, projectId: string): void {
  const { ws, ui } = services
  const kept = ui.memory.get(draftKey(projectId)) as UpdateDraft | null | undefined
  if (kept) return openEditor(services, projectId, { ...kept, open: true })
  const body = updateOutline(ws, projectId, ui.get().now)
  ui.open(
    <HealthPicker
      title={`How is ${ws.get("projects", projectId)!.name} going?`}
      current={healthOf(ws, projectId)}
      onPick={(health) => openEditor(services, projectId, { health, body, open: true })}
    />,
  )
}

interface HealthPickerProps {
  title: string
  current: Health | null
  onPick: (health: Health) => void
}

function HealthPicker({ title, current, onPick }: HealthPickerProps) {
  const theme = useTheme()
  return (
    <Picker
      title={title}
      items={HEALTH.map(({ value, name }) => ({ id: value, name, icon: [healthSegs(theme, value)[0]!] }))}
      checked={current ? [current] : []}
      onPick={(health) => onPick(health as Health)}
    />
  )
}
