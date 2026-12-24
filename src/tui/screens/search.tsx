import { useDeferredValue, useMemo } from "react"
import { issueKey, projectStatusName, statusOf } from "../../core/model.ts"
import { search, type SearchHit } from "../../core/search.ts"
import { clamp } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useMemory, useServices, useSize, useTheme, useUi, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Field } from "../kit/dialog.tsx"
import { projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Line, cutText, textWidth, type Seg, type Segs } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import type { Route } from "../state.ts"
import type { Theme } from "../theme/themes.ts"
import { excerpt } from "./document/text.ts"

const TABS = [
  { id: "all", name: "All" },
  { id: "issue", name: "Issues" },
  { id: "project", name: "Projects" },
  { id: "document", name: "Documents" },
] as const
type TabId = (typeof TABS)[number]["id"]

const LIMIT = 200
const RECENT = 6

/** Something the user can open from here: a result, an earlier search or an issue seen before. */
interface Entry {
  id: string
  open: () => void
}

/**
 * Finds issues, projects and documents by their words. The field keeps the keyboard all the time, so typing always
 * goes to it; `row` says where the cursor is, and is null while it is still in the field.
 */
export function SearchScreen() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { width } = useSize()
  const [text, setText] = useMemory("search.text", "")
  const [tab, setTab] = useMemory<TabId>("search.tab", "all")
  const [row, setRow] = useMemory<number | null>("search.row", null)
  const [recent, setRecent] = useMemory<string[]>("search.recent", [])
  const [seen, setSeen] = useMemory<string[]>("search.seen", [])
  const stack = useUi((state) => state.stack)

  // A slow search never holds back the letters in the field.
  const wanted = useDeferredValue(text)
  const hits = useMemo(() => (wanted.trim() ? search(ws, wanted, LIMIT) : []), [ws, ws.version, wanted])
  const count = (id: TabId) => (id === "all" ? hits.length : hits.filter((hit) => hit.kind === id).length)
  const shown = tab === "all" ? hits : hits.filter((hit) => hit.kind === tab)
  const typed = text.trim() !== ""

  const visited = stack.flatMap((route) => (route.name === "issue" ? [route.issueId] : []))
  const issueIds = [...new Set([...seen, ...visited.toReversed()])]
    .filter((id) => ws.get("issues", id))
    .slice(0, RECENT)
  const edit = (next: string) => {
    setText(next)
    setRow(null)
  }
  const openHit = (hit: SearchHit) => {
    setRecent((list) => [text.trim(), ...list.filter((entry) => entry !== text.trim())].slice(0, RECENT))
    if (hit.kind === "issue") setSeen((list) => [hit.id, ...list.filter((id) => id !== hit.id)].slice(0, RECENT))
    ui.go(routeOf(hit))
  }
  const entries: Entry[] = typed
    ? shown.map((hit) => ({ id: hit.id, open: () => openHit(hit) }))
    : [
        ...recent.map((query) => ({ id: query, open: () => edit(query) })),
        ...issueIds.map((issueId) => ({ id: issueId, open: () => ui.go({ name: "issue", issueId }) })),
      ]
  const cursor = row === null || entries.length === 0 ? null : clamp(row, 0, entries.length - 1)
  const move = (by: number) => {
    if (cursor === null) return by > 0 && setRow(0)
    const next = cursor + by
    setRow(next < 0 && by === -1 ? null : clamp(next, 0, entries.length - 1))
  }
  const choose = (id: string) => {
    setTab(id as TabId)
    setRow(null)
  }
  const step = (by: number) =>
    choose(TABS[(TABS.findIndex((entry) => entry.id === tab) + by + TABS.length) % TABS.length]!.id)
  const group = "Search"
  useCommands(
    [
      {
        id: "search.open",
        title: cursor === null ? "Go to the results" : "Open",
        keys: ["return"],
        hint: cursor === null ? "results" : "open",
        group,
        run: () => (cursor === null ? move(1) : entries[cursor]!.open()),
      },
      { id: "search.down", title: "Down", keys: ["down", "ctrl+n"], hint: "move", hidden: true, run: () => move(1) },
      { id: "search.up", title: "Up", keys: ["up", "ctrl+p"], hidden: true, run: () => move(-1) },
      { id: "search.page-down", title: "Page down", keys: ["pagedown"], hidden: true, run: () => move(8) },
      { id: "search.page-up", title: "Page up", keys: ["pageup"], hidden: true, run: () => move(-8) },
      { id: "search.next-tab", title: "Next kind of result", keys: ["tab"], hint: "kind", group, run: () => step(1) },
      { id: "search.previous-tab", title: "Previous kind of result", keys: ["shift+tab"], group, run: () => step(-1) },
      {
        id: "search.leave",
        title: text ? "Clear the search" : "Leave the search",
        keys: ["escape"],
        hint: text ? "clear" : "back",
        group,
        run: () => (text ? edit("") : ui.back()),
      },
      // The app's own key for this is quiet while a text field has the keyboard.
      { id: "search.palette", title: "Command palette", keys: ["ctrl+k"], hidden: true, run: () => ui.openPalette() },
    ],
    { typing: true, priority: 2 },
  )

  return (
    <Screen
      title={[
        { text: "⌕ ", fg: theme.accent },
        { text: "Search", bold: true },
      ]}
      tabs={TABS.map(({ id, name }) => ({ id, name, count: typed ? count(id) : undefined }))}
      tab={tab}
      onTab={choose}
      toolbar={
        <box flexDirection="row" width={width} height={1} backgroundColor={theme.well}>
          <Line width={3} segs={[{ text: cursor === null ? " ▸ " : "   ", fg: theme.accent }]} />
          <Field
            value={text}
            onChange={edit}
            placeholder="Words, or a key such as NAV-12"
            width={width - 4}
            focused
            onFocus={() => setRow(null)}
          />
        </box>
      }
    >
      {typed ? (
        shown.length > 0 ? (
          <Results hits={shown} cursor={cursor} onPoint={setRow} onOpen={(index) => entries[index]!.open()} />
        ) : (
          wanted === text && (
            <Empty
              title={hits.length > 0 ? "Nothing of this kind" : "Nothing found"}
              text={
                hits.length > 0
                  ? "Other tabs have results for these words."
                  : "Every word has to match. Try fewer words or the start of one."
              }
              keys={hits.length > 0 ? [["tab", "next tab"]] : [["esc", "clear"]]}
            />
          )
        )
      ) : entries.length > 0 ? (
        <Recent queries={recent} issueIds={issueIds} cursor={cursor} onPick={(index) => entries[index]!.open()} />
      ) : (
        <Empty title="Find anything" text="Looks through titles, texts and comments while you type." />
      )}
    </Screen>
  )
}

function routeOf({ kind, id }: SearchHit): Route {
  if (kind === "issue") return { name: "issue", issueId: id }
  if (kind === "project") return { name: "project", projectId: id, tab: "overview" }
  return { name: "document", documentId: id }
}

/** What a result shows besides its passage. */
function describe(ws: Workspace, theme: Theme, hit: SearchHit) {
  if (hit.kind === "issue") {
    const issue = ws.get("issues", hit.id)!
    const status = statusOf(ws, issue)
    return {
      icon: statusSeg(ws, theme, status),
      key: issueKey(ws, issue),
      title: issue.title,
      // Many issues are only a title, so they say where they belong instead.
      about: excerpt(issue.description) || (ws.get("projects", issue.projectId) ?? ws.get("teams", issue.teamId)!).name,
      kind: status.name,
    }
  }
  if (hit.kind === "project") {
    const project = ws.get("projects", hit.id)!
    const about = project.summary || excerpt(project.description)
    const kind = `Project · ${projectStatusName(project.status)}`
    return { icon: projectGlyph(theme, project), key: "", title: project.name, about, kind }
  }
  const document = ws.get("documents", hit.id)!
  const icon = { text: "≡", fg: theme.hues[document.hue] }
  return { icon, key: "", title: document.title, about: excerpt(document.body), kind: "Document" }
}

/** Clears Markdown marks out of a passage. The search joins its lines, so marks that began a line become a dot. */
function readable(text: string): string {
  return text
    .replace(/ (?:#{1,6}|[-*+>]) (?:\[[ xX]\] )?/g, " · ")
    .replace(/\*\*|__|~~|[*`|]/g, "")
    .replace(/\s+/g, " ")
}

/** Cuts a passage to `width` cells and marks the words that matched. */
function passageSegs(theme: Theme, passage: SearchHit["passage"], width: number, plain: Partial<Seg>): Seg[] {
  const segs: Seg[] = []
  let room = width
  for (const part of passage) {
    const text = cutText(part.text, room)
    if (text) segs.push(part.hit ? { text, fg: theme.accent, bold: true, underline: true } : { ...plain, text })
    room -= textWidth(text)
    if (text !== part.text) break
  }
  return [...segs, { text: " ".repeat(Math.max(0, room)) }]
}

interface ResultsProps {
  hits: SearchHit[]
  cursor: number | null
  onPoint: (index: number) => void
  onOpen: (index: number) => void
}

function Results({ hits, cursor, onPoint, onOpen }: ResultsProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const keyWidth = Math.max(
    0,
    ...hits.map((hit) => (hit.kind === "issue" ? issueKey(ws, ws.get("issues", hit.id)!).length : 0)),
  )
  // Passages line up with the titles above them.
  const sourceWidth = Math.max(8, keyWidth + 1)
  return (
    <VirtualList
      count={hits.length}
      cursor={cursor ?? 0}
      width={width}
      height={height}
      rowHeight={2}
      render={(index, inner) => {
        const hit = hits[index]!
        const on = index === cursor
        const { icon, key, title, about, kind } = describe(ws, theme, hit)
        const passage = hit.passage.map((part) => ({ ...part, text: readable(part.text) }))
        const words = passage.map((part) => part.text).join("")
        // A match in the title is marked there, and the second row shows how the text begins.
        const inTitle = hit.source !== "comment" && readable(title).includes(words.replaceAll("…", "").trim())
        const marked = inTitle && words === readable(title)
        const source = inTitle ? "title" : hit.source === "comment" ? "comment" : "text"
        const keyCells = key ? keyWidth + 1 : 0
        const titleWidth = inner - 5 - keyCells - 2 - textWidth(kind) - 1
        const row = {
          width: inner,
          bg: on ? theme.cursor : undefined,
          onClick: () => onPoint(index),
          onDoubleClick: () => onOpen(index),
        }
        return (
          <>
            <Line
              {...row}
              segs={[
                { text: on ? " ▸ " : "   ", fg: theme.accent },
                icon,
                { text: " " },
                { text: key, width: keyCells, fg: theme.faint },
                ...passageSegs(theme, marked ? passage : [{ text: title, hit: false }], titleWidth, { bold: on }),
                { text: `  ${kind} `, fg: theme.soft },
              ]}
            />
            <Line
              {...row}
              segs={[
                { text: "     " },
                { text: source, width: sourceWidth, fg: theme.faint },
                ...(inTitle
                  ? [{ text: about, grow: true, fg: theme.faint }]
                  : passageSegs(theme, passage, inner - 7 - sourceWidth, { fg: theme.soft })),
                { text: "  " },
              ]}
            />
          </>
        )
      }}
    />
  )
}

interface RecentProps {
  queries: string[]
  issueIds: string[]
  cursor: number | null
  onPick: (index: number) => void
}

/** Earlier searches and issues, while the field is empty. */
function Recent({ queries, issueIds, cursor, onPick }: RecentProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const { width } = useSize()
  const heading = (text: string) => <Line width={width} segs={[{ text: ` ${text}`, fg: theme.faint }]} />
  const row = (index: number, id: string, segs: Segs) => (
    <Line
      key={id}
      width={width}
      bg={index === cursor ? theme.cursor : undefined}
      onClick={() => onPick(index)}
      segs={[{ text: index === cursor ? " ▸ " : "   ", fg: theme.accent }, ...segs, { text: " " }]}
    />
  )
  return (
    <>
      {queries.length > 0 && heading("Recent searches")}
      {queries.map((query, i) =>
        row(i, query, [
          { text: "⌕ ", fg: theme.faint },
          { text: query, grow: true },
        ]),
      )}
      {queries.length > 0 && issueIds.length > 0 && <Line width={width} segs={[]} />}
      {issueIds.length > 0 && heading("Recently opened")}
      {issueIds.map((id, i) => {
        const issue = ws.get("issues", id)!
        return row(queries.length + i, id, [
          statusSeg(ws, theme, statusOf(ws, issue)),
          { text: ` ${issueKey(ws, issue)} `, fg: theme.faint },
          { text: issue.title, grow: true },
        ])
      })}
    </>
  )
}
