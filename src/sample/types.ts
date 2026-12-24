// The short form that sample issues are written in. build.ts turns it into workspace rows.

import type { Issue, LinkChecks, LinkReview, LinkState } from "../core/schema.ts"
import type { LabelName, MilestoneRef, PersonHandle, ProjectSlug } from "./world.ts"

export type SampleStatus = "triage" | "backlog" | "ready" | "progress" | "review" | "done" | "canceled" | "duplicate"

export interface CommentSeed {
  by: PersonHandle
  /** Markdown. May mention people as @handle and issues by key. */
  text: string
  /** Hours after the previous comment, or after the issue was started for the first one. */
  after?: number
  reactions?: Record<string, PersonHandle[]>
  replies?: Omit<CommentSeed, "replies">[]
}

export interface IssueSeed {
  title: string
  /** Markdown description. */
  body?: string
  status: SampleStatus
  priority: Issue["priority"]
  /** Assignee. */
  who?: PersonHandle
  /** Creator. Left out, build.ts picks a teammate. */
  by?: PersonHandle
  size?: 1 | 2 | 3 | 5 | 8
  labels?: LabelName[]
  project?: ProjectSlug
  milestone?: MilestoneRef
  /** 0 is the current cycle, -1 the one before it, 1 the next one. */
  cycle?: number
  /** Due this many days from today. Negative is overdue. */
  due?: number
  /** How often it repeats: "2w". */
  repeat?: string
  /** Created this many days ago. Left out, build.ts derives it from the status and cycle. */
  age?: number
  /** For finished issues: days between starting and finishing. */
  took?: number
  comments?: CommentSeed[]
  pr?: { number: number; state: LinkState; checks?: LinkChecks; review?: LinkReview }
  /** A plain link, such as a design file or a vendor data sheet. Use example.com or example.org addresses. */
  link?: { title: string; url: string }
  /** Put away after it was finished, so that the archive and the trash have something to show. */
  gone?: "archived" | "deleted"
  /** A name that other issues use to refer to this one. Unique across all teams. */
  ref?: string
  /** Refs of issues that this one blocks. */
  blocks?: string[]
  relates?: string[]
  duplicateOf?: string
  subs?: Omit<IssueSeed, "subs">[]
}

/** Finished work in brief. It fills the past cycles, so that charts show a steady history. */
export type HistorySeed = [
  title: string,
  size: 1 | 2 | 3 | 5 | 8,
  who: PersonHandle,
  label: LabelName,
  project?: ProjectSlug,
]
