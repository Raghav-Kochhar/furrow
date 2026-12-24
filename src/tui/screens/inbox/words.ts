// How a notification reads: who did what, and what it is about.

import { issueKey } from "../../../core/model.ts"
import type { Notification, SubjectType, Update } from "../../../core/schema.ts"
import { formatDue } from "../../../core/util.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { healthSegs, initiativeGlyph, projectGlyph, statusSeg } from "../../kit/glyphs.ts"
import type { Seg } from "../../kit/line.tsx"
import type { Route } from "../../state.ts"
import type { Theme } from "../../theme/themes.ts"

/** When a notification showed up in the inbox. A snoozed one shows up again when its time comes. */
export function arrivedAt(item: Notification): number {
  return item.snoozedUntil ?? item.createdAt
}

const PULL_REQUEST: Record<string, string> = {
  open: "was opened",
  draft: "is a draft again",
  merged: "was merged",
  closed: "was closed",
}

/** Who did what, in plain words, with a symbol for the kind. */
export function describe(ws: Workspace, theme: Theme, item: Notification, today: string): { icon: Seg; text: string } {
  const who = ws.get("users", item.actorId)?.name.split(" ")[0] ?? "Someone"
  const { hues } = theme
  switch (item.kind) {
    case "assigned":
      return { icon: { text: "●", fg: theme.accent }, text: `${who} assigned you` }
    case "mentioned":
      return { icon: { text: "@", fg: hues.plum, bold: true }, text: `${who} mentioned you` }
    case "commented":
      return { icon: { text: "❞", fg: hues.sky }, text: `${who} commented` }
    case "status": {
      const issue = ws.get("issues", item.issueId)
      const status = ws.where("statuses", "teamId", issue?.teamId ?? "").find((entry) => entry.name === item.detail)
      return {
        icon: status ? statusSeg(ws, theme, status) : { text: "■", fg: theme.soft },
        text: `${who} moved this to ${item.detail}`,
      }
    }
    case "due": {
      const due = ws.get("issues", item.issueId)?.dueDate
      const text = due ? `This is due: ${formatDue(due, today)}` : "This is due soon"
      return { icon: { text: "◷", fg: theme.warn }, text }
    }
    case "blocked":
      return { icon: { text: "⊘", fg: theme.danger }, text: `${item.detail} blocks this` }
    case "unblocked":
      return { icon: { text: "✓", fg: theme.ok, bold: true }, text: `${item.detail} no longer blocks this` }
    case "project_update":
      return {
        icon: healthSegs(theme, updateOf(ws, item)?.health ?? null)[0]!,
        text: `${who} posted an update${item.detail ? `: ${item.detail.toLowerCase()}` : ""}`,
      }
    case "reaction":
      return { icon: { text: "♥", fg: hues.rose }, text: `${who} reacted with ${item.detail}` }
    case "pr": {
      const [number, state = ""] = item.detail.split(" ")
      const color = { open: theme.ok, draft: hues.stone, merged: hues.iris, closed: theme.danger }[state]
      return {
        icon: { text: "⇄", fg: color ?? theme.soft },
        text: `Pull request ${number} ${PULL_REQUEST[state] ?? "changed"}`,
      }
    }
    case "reminder":
      return { icon: { text: "◷", fg: theme.accent }, text: "You asked for a reminder" }
  }
}

/** The project update that a notification is about: the latest one its author had posted by then. */
export function updateOf(ws: Workspace, item: Notification): Update | undefined {
  if (item.kind !== "project_update" || !item.projectId) return undefined
  return ws
    .where("updates", "subjectId", item.projectId)
    .filter((update) => update.authorId === item.actorId && update.createdAt <= item.createdAt)
    .toSorted((a, b) => b.createdAt - a.createdAt)[0]
}

export interface Subject {
  mark: Seg
  title: string
  route: Route
}

/** What a notification is about: an issue, a project, or the page that a comment is on. */
export function subjectOf(ws: Workspace, theme: Theme, item: Notification): Subject | null {
  if (item.issueId) return find(ws, theme, "issue", item.issueId)
  if (item.projectId) {
    const subject = find(ws, theme, "project", item.projectId)
    return subject && item.kind === "project_update"
      ? { ...subject, route: { name: "project", projectId: item.projectId, tab: "updates" } }
      : subject
  }
  const comment = ws.get("comments", item.commentId)
  return comment ? find(ws, theme, comment.subject, comment.subjectId) : null
}

function find(ws: Workspace, theme: Theme, kind: SubjectType, id: string): Subject | null {
  switch (kind) {
    case "issue": {
      const issue = ws.get("issues", id)
      return issue
        ? {
            mark: { text: issueKey(ws, issue), fg: theme.faint },
            title: issue.title,
            route: { name: "issue", issueId: id },
          }
        : null
    }
    case "project": {
      const project = ws.get("projects", id)
      return project
        ? {
            mark: projectGlyph(theme, project),
            title: project.name,
            route: { name: "project", projectId: id, tab: "overview" },
          }
        : null
    }
    case "initiative": {
      const initiative = ws.get("initiatives", id)
      return initiative
        ? {
            mark: initiativeGlyph(theme, initiative),
            title: initiative.name,
            route: { name: "initiative", initiativeId: id },
          }
        : null
    }
    case "document": {
      const document = ws.get("documents", id)
      return document
        ? {
            mark: { text: "≡", fg: theme.hues[document.hue] },
            title: document.title,
            route: { name: "document", documentId: id },
          }
        : null
    }
    case "update": {
      const update = ws.get("updates", id)
      return update ? find(ws, theme, update.subject, update.subjectId) : null
    }
  }
}

/** The first line of a Markdown text without its markup. */
export function firstWords(markdown: string): string {
  const line = markdown.split("\n").find((entry) => /[\p{L}\p{N}]/u.test(entry)) ?? ""
  return line.replace(/^[\s>#*-]+/, "").replace(/\*\*|`/g, "")
}
