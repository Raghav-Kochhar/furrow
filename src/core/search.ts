import { SEARCHED, type SearchedTable } from "./db.ts"
import { findIssue } from "./model.ts"
import type { Workspace } from "./workspace.ts"

export interface SearchHit {
  kind: "issue" | "project" | "document"
  id: string
  /** The matching passage, split so that matched words can be highlighted. */
  passage: { text: string; hit: boolean }[]
  /** Where the best match was found. */
  source: "title" | "body" | "comment"
}

// Characters that cannot appear in user text mark the matched words inside a snippet.
const OPEN = "\u0001"
const CLOSE = "\u0002"

/** Longer text is pasted by accident, and matching every word of it takes seconds. */
const MAX_WORDS = 16

/** Turns typed text into an FTS5 query that matches the start of every word, without endings such as "-ing". */
function toMatch(text: string): string | null {
  const words = text
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{N}\p{M}]+/gu)
  if (!words) return null
  const forms = words.map((word, i) => {
    // The last word may still be incomplete. Of the others, a short one such as "in" only means itself.
    if (word.length < 4 && i < words.length - 1) return `"${word}"`
    const stem = /^(.{4,}?)(?:ing|ed|ies|es|s)$/u.exec(word)?.[1]
    return stem ? `("${word}"* OR "${stem}"*)` : `"${word}"*`
  })
  return [...new Set(forms)].slice(0, MAX_WORDS).join(" AND ")
}

function splitPassage(snippet: string): SearchHit["passage"] {
  return snippet
    .replace(/\s+/g, " ")
    .split(new RegExp(`(${OPEN}[^${CLOSE}]*${CLOSE})`))
    .filter(Boolean)
    .map((part) => (part.startsWith(OPEN) ? { text: part.slice(1, -1), hit: true } : { text: part, hit: false }))
}

/** Leaves out what is archived or in the trash. Comments are only searched on issues. */
const LIVE_ISSUE = "archivedAt IS NULL AND deletedAt IS NULL"
const LIVE: Record<SearchedTable, string> = {
  issues: LIVE_ISSUE,
  comments: `subject = 'issue' AND subjectId IN (SELECT id FROM issues WHERE ${LIVE_ISSUE})`,
  projects: "archivedAt IS NULL",
  documents: "archivedAt IS NULL",
}

type RawHit = { id: string; score: number; title: string; snippet: string }

function searchTable(ws: Workspace, table: SearchedTable, match: string, limit: number): RawHit[] {
  // A match in the first column, the title, counts for much more than one in a long text.
  const weights = SEARCHED[table].map((_, i) => (i === 0 && table !== "comments" ? 10 : 1)).join(", ")
  return ws.db
    .query<RawHit, [string, number]>(
      `SELECT t.id AS id, bm25(${table}_fts, ${weights}) AS score, highlight(${table}_fts, 0, char(1), char(2)) AS title,
         snippet(${table}_fts, -1, char(1), char(2), '…', 14) AS snippet
       FROM ${table}_fts JOIN ${table} t ON t.rowid = ${table}_fts.rowid
       WHERE ${table}_fts MATCH ? AND ${LIVE[table]} ORDER BY score LIMIT ?`,
    )
    .all(match, limit)
}

/** A match in the title says more than one in the text, so it is reported first. */
const whereFound = (raw: RawHit): SearchHit["source"] => (raw.title.includes(OPEN) ? "title" : "body")

/** Finds issues, projects and documents by their text, and issues by their comments. Best matches come first. */
export function search(ws: Workspace, text: string, limit = 50): SearchHit[] {
  const hits = new Map<string, SearchHit & { score: number }>()
  const add = (kind: SearchHit["kind"], id: string, raw: RawHit, source: SearchHit["source"]) => {
    // The file can already hold rows of another process that this one has not read yet.
    if (!ws.get(`${kind}s`, id)) return
    const existing = hits.get(id)
    if (existing && existing.score <= raw.score) return
    hits.set(id, { kind, id, passage: splitPassage(raw.snippet), source, score: raw.score })
  }
  const byKey = findIssue(ws, text)
  if (byKey && byKey.deletedAt === null) {
    hits.set(byKey.id, {
      kind: "issue",
      id: byKey.id,
      passage: [{ text: byKey.title, hit: false }],
      source: "title",
      score: -Infinity,
    })
  }
  const match = toMatch(text)
  if (match) {
    for (const raw of searchTable(ws, "issues", match, limit)) add("issue", raw.id, raw, whereFound(raw))
    for (const raw of searchTable(ws, "comments", match, limit)) {
      const comment = ws.get("comments", raw.id)
      if (comment) add("issue", comment.subjectId, raw, "comment")
    }
    for (const raw of searchTable(ws, "projects", match, limit)) add("project", raw.id, raw, whereFound(raw))
    for (const raw of searchTable(ws, "documents", match, limit)) add("document", raw.id, raw, whereFound(raw))
  }
  return [...hits.values()]
    .toSorted((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ score: _, ...hit }) => hit)
}
