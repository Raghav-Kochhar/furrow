import { cleanLabels, matchStatus } from "../../../core/actions/issues.ts"
import { defaultStatus, estimateOptions, isLive } from "../../../core/model.ts"
import type { Draft, TemplateFields } from "../../../core/schema.ts"
import type { Workspace } from "../../../core/workspace.ts"

/** Everything the user can fill in. */
export type IssueForm = Draft["fields"] & { teamId: string }

/** Completes a form and drops what its team cannot use, and what was deleted or ended since its source was saved. */
export function fitForm(ws: Workspace, input: Partial<IssueForm> & { teamId: string }): IssueForm {
  const team = ws.get("teams", input.teamId)!
  const status = ws.get("statuses", input.statusId)
  const cycle = ws.get("cycles", input.cycleId)
  const milestone = ws.get("milestones", input.milestoneId)
  const parent = ws.get("issues", input.parentId)
  return {
    teamId: team.id,
    title: input.title ?? "",
    description: input.description ?? "",
    statusId: (status ? matchStatus(ws, team.id, status) : defaultStatus(ws, team.id)).id,
    priority: input.priority ?? 0,
    assigneeId: ws.get("users", input.assigneeId)?.id ?? null,
    labelIds: cleanLabels(ws, team.id, input.labelIds ?? []),
    estimate: estimateOptions(team.estimates).find(({ value }) => value === input.estimate)?.value ?? null,
    projectId: milestone?.projectId ?? ws.get("projects", input.projectId)?.id ?? null,
    milestoneId: milestone?.id ?? null,
    cycleId: cycle?.teamId === team.id && cycle.completedAt === null ? cycle.id : null,
    dueDate: input.dueDate ?? null,
    repeat: input.repeat ?? null,
    parentId: parent && isLive(parent) ? parent.id : null,
  }
}

export function hasText(form: IssueForm): boolean {
  return form.title.trim() !== "" || form.description.trim() !== ""
}

/** What a template put into a form, and the form from before without the text that it replaced. */
export interface UsedTemplate {
  filled: IssueForm
  before: IssueForm
}

/** What the user filled in: everything that the template set and that is still the same goes back. */
export function ownFields(form: IssueForm, used: UsedTemplate | null): IssueForm {
  if (!used) return form
  const fields = Object.keys(form) as (keyof IssueForm)[]
  const kept = fields.map((field) => {
    const untouched = Bun.deepEquals(form[field], used.filled[field])
    return [field, untouched ? used.before[field] : form[field]]
  })
  return Object.fromEntries(kept) as IssueForm
}

/** True when a template would replace text that the user wrote. */
export function templateReplaces(form: IssueForm, template: TemplateFields): boolean {
  return (
    (template.title !== "" && form.title.trim() !== "") ||
    (template.description !== "" && form.description.trim() !== "")
  )
}

/** Fills in what the template sets and keeps the rest. */
export function withTemplate(form: IssueForm, template: TemplateFields): IssueForm {
  return {
    ...form,
    title: template.title || form.title,
    description: template.description || form.description,
    priority: template.priority || form.priority,
    labelIds: [...form.labelIds.filter((id) => !template.labelIds.includes(id)), ...template.labelIds],
    assigneeId: template.assigneeId ?? form.assigneeId,
    projectId: template.projectId ?? form.projectId,
    milestoneId: template.projectId && template.projectId !== form.projectId ? null : form.milestoneId,
    estimate: template.estimate ?? form.estimate,
  }
}
