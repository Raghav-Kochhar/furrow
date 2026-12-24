import { issueKey } from "../model.ts"
import type { Comment, SubjectType, User } from "../schema.ts"
import { newId } from "../util.ts"
import type { Workspace } from "../workspace.ts"
import { notify, notifyIssue } from "./events.ts"

/** The handles named with @ in a text, in lower case. */
export function mentionedHandles(text: string): Set<string> {
  const names = text.matchAll(/(?<![\w@])@([a-z0-9][a-z0-9._-]*)/gi)
  return new Set([...names].map((match) => match[1]!.toLowerCase().replace(/[._-]+$/, "")))
}

/** People named with @handle in a text. */
export function mentionedUsers(ws: Workspace, text: string): User[] {
  const handles = mentionedHandles(text)
  return ws.all("users").filter((user) => handles.has(user.handle.toLowerCase()))
}

function subjectName(ws: Workspace, subject: SubjectType, id: string): string {
  if (subject === "issue") return issueKey(ws, ws.get("issues", id)!)
  if (subject === "update") {
    const update = ws.get("updates", id)!
    return `an update on ${subjectName(ws, update.subject, update.subjectId)}`
  }
  if (subject === "project") return ws.get("projects", id)!.name
  if (subject === "initiative") return ws.get("initiatives", id)!.name
  return ws.get("documents", id)!.title
}

export interface NewComment {
  subject: SubjectType
  subjectId: string
  body: string
  parentId?: string | null
}

export function addComment(ws: Workspace, input: NewComment): Comment {
  const body = input.body.trim()
  if (!body) throw new Error("A comment needs some text")
  return ws.transact(`Commented on ${subjectName(ws, input.subject, input.subjectId)}`, () => {
    // A reply to a reply joins the same thread.
    const parent = ws.get("comments", input.parentId)
    const comment = ws.insert("comments", {
      id: newId("cmt"),
      subject: input.subject,
      subjectId: input.subjectId,
      parentId: parent?.parentId ?? parent?.id ?? null,
      authorId: ws.actorId,
      body,
      reactions: {},
      createdAt: ws.now(),
      editedAt: null,
      resolvedAt: null,
    })
    const mentioned = mentionedUsers(ws, body)
    const mentionsMe = mentioned.some((user) => user.id === ws.me.id)
    const preview = body.split("\n")[0]!.slice(0, 120)
    if (input.subject === "issue") {
      const issue = ws.get("issues", input.subjectId)!
      const subscriberIds = [...new Set([...issue.subscriberIds, ws.actorId, ...mentioned.map((user) => user.id)])]
      const saved = ws.update("issues", issue.id, { subscriberIds, updatedAt: ws.now() })
      notifyIssue(ws, saved, mentionsMe ? "mentioned" : "commented", preview, comment)
    } else if (mentionsMe) {
      notify(ws, {
        kind: "mentioned",
        projectId: input.subject === "project" ? input.subjectId : null,
        commentId: comment.id,
        detail: preview,
      })
    }
    return comment
  })
}

export function editComment(ws: Workspace, id: string, body: string): void {
  const text = body.trim()
  if (!text) throw new Error("A comment needs some text")
  ws.transact("Edited a comment", () => ws.update("comments", id, { body: text, editedAt: ws.now() }))
}

/** Deletes a comment and its replies. */
export function deleteComment(ws: Workspace, id: string): void {
  ws.transact("Deleted a comment", () => {
    for (const reply of ws.where("comments", "parentId", id)) removeComment(ws, reply.id)
    removeComment(ws, id)
  })
}

function removeComment(ws: Workspace, id: string): void {
  for (const item of ws.where("notifications", "commentId", id)) ws.remove("notifications", item.id)
  ws.remove("comments", id)
}

/** Removes the comments on something that is about to be deleted. */
export function removeCommentsOn(ws: Workspace, subjectId: string): void {
  for (const comment of ws.where("comments", "subjectId", subjectId)) removeComment(ws, comment.id)
}

export function resolveComment(ws: Workspace, id: string, resolved: boolean): void {
  ws.transact(resolved ? "Resolved a thread" : "Reopened a thread", () =>
    ws.update("comments", id, { resolvedAt: resolved ? ws.now() : null }),
  )
}

export const REACTIONS = ["👍", "🎉", "❤️", "👀", "🚀", "😄", "🤔", "👎"] as const

/** Adds or removes the current actor's reaction on a comment or a status update. */
export function toggleReaction(ws: Workspace, table: "comments" | "updates", id: string, emoji: string): void {
  const mine = ws.get(table, id)?.reactions[emoji]?.includes(ws.actorId)
  ws.transact(mine ? `Removed ${emoji}` : `Reacted with ${emoji}`, () => {
    const { [emoji]: users = [], ...rest } = ws.get(table, id)!.reactions
    const others = users.filter((user) => user !== ws.actorId)
    const next = mine ? others : [...others, ws.actorId]
    ws.update(table, id, { reactions: next.length ? { ...rest, [emoji]: next } : rest })
  })
}
