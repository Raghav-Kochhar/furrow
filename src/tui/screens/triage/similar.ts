import { isLive, isOpen } from "../../../core/model.ts"
import type { Issue } from "../../../core/schema.ts"
import { search } from "../../../core/search.ts"
import type { Workspace } from "../../../core/workspace.ts"

/** Words of four letters and more that say nothing about the subject of an issue. */
const COMMON = new Set(
  (
    "about after again also always another back because been before being both cannot could does down during each even " +
    "every first from have here instead into just like long make many more most much must need never next only other " +
    "over same should show shows since some still than that their them then there these they this through time turn " +
    "turned under until very want wants were what when where which while will with without work works would wrong"
  ).split(" "),
)

function telling(title: string): string[] {
  const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words)].filter((word) => word.length >= 4 && !COMMON.has(word))
}

/** "route" and "routes", but not "station" and "status". */
const sameWord = (a: string, b: string) => a.startsWith(b) || b.startsWith(a)

/**
 * Open issues that may be about the same thing. Two telling words have to appear in both titles: a single shared
 * word is mostly a coincidence in a workspace that has one subject. Rare words count for more.
 */
export function similarIssues(ws: Workspace, issue: Issue): Issue[] {
  const scores = new Map<string, { score: number; words: number }>()
  for (const word of telling(issue.title)) {
    const hits = search(ws, word, 200).filter((hit) => hit.kind === "issue" && hit.id !== issue.id)
    for (const { id } of hits) {
      const other = ws.get("issues", id)!
      if (!isLive(other) || !isOpen(ws, other) || !telling(other.title).some((entry) => sameWord(entry, word))) continue
      const { score, words } = scores.get(id) ?? { score: 0, words: 0 }
      scores.set(id, { score: score + 1 / hits.length, words: words + 1 })
    }
  }
  return [...scores]
    .filter(([, { words }]) => words >= 2)
    .toSorted(([, a], [, b]) => b.words - a.words || b.score - a.score)
    .slice(0, 3)
    .map(([id]) => ws.get("issues", id)!)
}
