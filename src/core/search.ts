import { SEARCHED, type SearchedTable } from "./db.ts"
import { findIssue, isLive } from "./model.ts"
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

/** Turns typed text into an FTS5 query that matches every word, the last one as a prefix. */
function toMatch(text: string): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu)
  if (!words) return null
  return words.map((word, i) => (i === words.length - 1 ? `"${word}"*` : `"${word}"`)).join(" ")
}

function splitPassage(snippet: string): SearchHit["passage"] {
  return snippet
    .replace(/\s+/g, " ")
    .split(new RegExp(`(${OPEN}[^${CLOSE}]*${CLOSE})`))
    .filter(Boolean)
    .map((part) => (part.startsWith(OPEN) ? { text: part.slice(1, -1), hit: true } : { text: part, hit: false }))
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
       WHERE ${table}_fts MATCH ? ORDER BY score LIMIT ?`,
    )
    .all(match, limit)
}

/** A match in the title says more than one in the text, so it is reported first. */
const whereFound = (raw: RawHit): SearchHit["source"] => (raw.title.includes(OPEN) ? "title" : "body")

/** Finds issues, projects and documents by their text, and issues by their comments. Best matches come first. */
export function search(ws: Workspace, text: string, limit = 50): SearchHit[] {
  const hits = new Map<string, SearchHit & { score: number }>()
  const add = (kind: SearchHit["kind"], id: string, raw: RawHit, source: SearchHit["source"]) => {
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
    for (const raw of searchTable(ws, "issues", match, limit)) {
      const issue = ws.get("issues", raw.id)
      if (issue && isLive(issue)) add("issue", raw.id, raw, whereFound(raw))
    }
    for (const raw of searchTable(ws, "comments", match, limit)) {
      const comment = ws.get("comments", raw.id)
      const issue = comment?.subject === "issue" ? ws.get("issues", comment.subjectId) : undefined
      if (issue && isLive(issue)) add("issue", issue.id, raw, "comment")
    }
    for (const raw of searchTable(ws, "projects", match, limit)) {
      if (ws.get("projects", raw.id)?.archivedAt === null) add("project", raw.id, raw, whereFound(raw))
    }
    for (const raw of searchTable(ws, "documents", match, limit)) {
      if (ws.get("documents", raw.id)?.archivedAt === null) add("document", raw.id, raw, whereFound(raw))
    }
  }
  return [...hits.values()]
    .toSorted((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ score: _, ...hit }) => hit)
}
