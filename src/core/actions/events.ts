// History entries and inbox notifications. Other actions call these inside their own transaction.

import type { Comment, Issue, Notification, NotificationKind, SubjectType } from "../schema.ts"
import { newId } from "../util.ts"
import type { Workspace } from "../workspace.ts"

export function recordActivity(
  ws: Workspace,
  subject: SubjectType,
  subjectId: string,
  field: string,
  from: string | null,
  to: string | null,
  at = Date.now(),
): void {
  ws.insert("activities", {
    id: newId("act"),
    subject,
    subjectId,
    actorId: ws.actorId,
    field,
    from,
    to,
    createdAt: at,
  })
}

type NotificationInput = Pick<Notification, "kind"> &
  Partial<Pick<Notification, "issueId" | "projectId" | "commentId" | "detail" | "snoozedUntil">>

/** Adds an inbox notification for the user of this workspace, unless they caused the event themselves. */
export function notify(ws: Workspace, input: NotificationInput): void {
  if (ws.actorId === ws.me.id && input.kind !== "reminder") return
  ws.insert("notifications", {
    id: newId("ntf"),
    actorId: ws.actorId,
    issueId: null,
    projectId: null,
    commentId: null,
    detail: "",
    snoozedUntil: null,
    ...input,
    createdAt: Date.now(),
    readAt: null,
    archivedAt: null,
  })
}

/** Notifies the user about an issue they follow. An assignment only concerns its new assignee. */
export function notifyIssue(ws: Workspace, issue: Issue, kind: NotificationKind, detail = "", comment?: Comment): void {
  const me = ws.me.id
  const concerned =
    kind === "assigned" ? issue.assigneeId === me : issue.assigneeId === me || issue.subscriberIds.includes(me)
  if (concerned || kind === "mentioned") notify(ws, { kind, issueId: issue.id, commentId: comment?.id ?? null, detail })
}
