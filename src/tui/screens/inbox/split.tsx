/** The first line of a Markdown text without its markup. */
export function firstWords(markdown: string): string {
  const line = markdown.split("\n").find((entry) => /[\p{L}\p{N}]/u.test(entry)) ?? ""
  return line.replace(/^[\s>#*-]+/, "").replace(/\*\*|`/g, "")
}
