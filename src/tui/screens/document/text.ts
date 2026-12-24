// What the document screens read out of a Markdown text.

export interface Section {
  id: string
  /** 1 to 6, or 0 for the text before the first heading. */
  level: number
  title: string
  /** The Markdown of the section, with its heading. */
  text: string
}

/** Splits a text at its headings. A line that starts with # inside a code block is not a heading. */
export function splitSections(body: string): Section[] {
  const sections: { level: number; title: string; lines: string[] }[] = [{ level: 0, title: "", lines: [] }]
  let fence: string | null = null
  for (const line of body.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (mark && fence === null) fence = mark[1]!
    else if (mark && mark[1]!.startsWith(fence!) && !mark[2]!.trim()) fence = null
    const heading = fence === null ? /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line) : null
    if (heading) sections.push({ level: heading[1]!.length, title: plainText(heading[2]!), lines: [line] })
    else sections.at(-1)!.lines.push(line)
  }
  return sections
    .map(({ level, title, lines }, i) => ({ id: `section-${i}`, level, title, text: lines.join("\n").trim() }))
    .filter((section) => section.text !== "")
}

/** Markdown as one line of plain words, without the marks for links, code, lists and emphasis. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*+>]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/\*\*|__|~~|[*`|]/g, "")
    .replace(/\s+/g, " ")
}

/** The first line of prose, for a list of texts. */
export function excerpt(body: string): string {
  const [first] = splitSections(body).flatMap(({ text }) =>
    text.split("\n").filter((line) => line.trim() && !/^\s*(#{1,6}\s|```|~~~)/.test(line)),
  )
  return plainText(first ?? "").trim()
}

const WORDS_PER_MINUTE = 220

export function readingMinutes(body: string): number {
  return Math.max(1, Math.round((body.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) / WORDS_PER_MINUTE))
}
