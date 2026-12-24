import { useEffect, useMemo, useRef } from "react"
import { reorderIssue, updateIssues, type NewIssue } from "../../core/actions/issues.ts"
import { NO_FILTER, queryIssues, DEFAULT_DISPLAY, type IssueGroup } from "../../core/query.ts"
import type { Display, Filter, Issue, StatusCategory } from "../../core/schema.ts"
import { clamp } from "../../core/util.ts"
import { SizeProvider, useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { Empty } from "../kit/screen.tsx"
import { CreateIssue } from "../overlays/create-issue.tsx"
import type { Route } from "../state.ts"
import { Board } from "./board.tsx"
import { useIssueCommands } from "./commands.tsx"
import { DisplayMenu } from "./display-menu.tsx"
import { FilterBar, FilterMenu, saveAsView } from "./filters.tsx"
import { groupDefaults, groupPatch } from "./groups.ts"
import { IssueList, listRows } from "./list.tsx"
import { IssuePreview } from "./preview.tsx"

/** The list that an issue was opened from, in memory as "issue.opened-from". */
export interface OpenedFrom {
  /** The visit to the issue page that began in the list. */
  route: Route
  /** The id of the `IssueBrowser`. */
  list: string
  issueIds: string[]
}

interface IssueBrowserProps {
  /** Names this list in memory. Filters, cursor and collapsed groups are kept per id. */
  id: string
  /** The fixed part of the list, such as "issues of this team". */
  base: (issue: Issue) => boolean
  /** Limits the list to these types of status. */
  categories?: readonly StatusCategory[]
  /** Null for lists that span teams. */
  teamId: string | null
  filter?: Filter
  display?: Partial<Display>
  empty: { title: string; text: string }
  /** What new issues created from this list start with. */
  defaults?: Partial<NewIssue>
  /** Stores a changed filter and display in the saved view that is open. */
  onSave?: (filter: Filter, display: Display) => void
}

/** Lists shorter than this many cells wide have no room for a preview next to them. */
const PREVIEW_MIN_WIDTH = 100

/** A filterable list or board of issues with a cursor, selection, preview and all issue commands. */
export function IssueBrowser({
  id,
  base,
  categories,
  teamId,
  filter: savedFilter = NO_FILTER,
  display: savedDisplay,
  empty,
  defaults,
  onSave,
}: IssueBrowserProps) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const startDisplay: Display = { ...DEFAULT_DISPLAY, ...savedDisplay }
  const [filter, setFilter] = useMemory(`${id}.filter`, savedFilter)
  const [display, setDisplay] = useMemory(`${id}.display`, startDisplay)
  const [find, setFind] = useMemory<string | null>(`${id}.find`, null)
  const [finding, setFinding] = useMemory(`${id}.finding`, false)
  const [collapsed, setCollapsed] = useMemory<ReadonlySet<string>>(`${id}.collapsed`, new Set())
  const [selected, setSelected] = useMemory<ReadonlySet<string>>(`${id}.selected`, new Set())
  const [cursorKey, setCursorKey] = useMemory(`${id}.cursor`, "")
  const [preview, setPreview] = useMemory(`${id}.preview`, false)
  const lastIndex = useRef(0)

  const fullFilter: Filter = find
    ? {
        match: "all",
        rules: [{ field: "text", op: "is", values: [find] }, ...(filter.match === "all" ? filter.rules : [])],
      }
    : filter
  const result = useMemo(
    () => queryIssues(ws, { base, categories, filter: fullFilter, display, now }),
    // ws.version changes with every commit. `base` is rebuilt on each render but only depends on the list's id.
    [ws, ws.version, id, JSON.stringify(fullFilter), display, now],
  )
  const board = display.layout === "board"
  const rows = useMemo(
    () => listRows(result.groups, display, board ? new Set() : collapsed),
    [result, display, collapsed, board],
  )

  // The cursor remembers its row. When an issue moves to another group, the cursor follows the issue.
  const issueOf = (key: string) => key.slice(key.lastIndexOf("/") + 1)
  let cursor = rows.findIndex((row) => row.key === cursorKey)
  if (cursor < 0 && cursorKey)
    cursor = rows.findIndex((row) => row.kind === "issue" && row.issue.id === issueOf(cursorKey))
  if (cursor < 0) cursor = clamp(lastIndex.current, 0, rows.length - 1)
  if (rows[cursor]?.kind === "group" && (cursorKey === "" || board))
    cursor = rows.findIndex((row, i) => i > cursor && row.kind === "issue")
  lastIndex.current = Math.max(0, cursor)
  const row = rows[cursor]
  const issue = row?.kind === "issue" ? row.issue : undefined
  // Remember the row even when the user has not moved yet, so that the cursor can follow its issue.
  useEffect(() => {
    if (row) ui.memory.set(`${id}.cursor`, row.key)
  }, [ui, id, row?.key])

  const liveSelection = [...selected].filter((issueId) => result.issues.some((entry) => entry.id === issueId))
  const targets = liveSelection.length > 0 ? liveSelection : issue ? [issue.id] : []
  useIssueCommands(targets)

  const point = (index: number) => {
    const next = rows[clamp(index, 0, rows.length - 1)]
    if (next) setCursorKey(next.key)
  }
  /** Moves over issues and collapsed groups. The headings of open groups are skipped. */
  const move = (by: number) => {
    const stops = rows.flatMap((entry, i) => (entry.kind === "issue" || entry.collapsed ? [i] : []))
    const at = by > 0 ? stops.findLastIndex((stop) => stop <= cursor) : stops.findIndex((stop) => stop >= cursor)
    const next = stops[clamp(at + by, 0, stops.length - 1)]
    if (next !== undefined) point(next)
  }
  const toggleSelected = (issueId: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(issueId)) next.add(issueId)
      return next
    })
  const setClosed = (key: string, closed: boolean) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (closed) next.add(key)
      else next.delete(key)
      return next
    })
  /** Opens an issue. Its page can then step through this list. */
  const openIssue = (issueId: string) => {
    const route = { name: "issue", issueId } as const
    const issueIds = [...new Set(rows.flatMap((entry) => (entry.kind === "issue" ? [entry.issue.id] : [])))]
    ui.memory.set("issue.opened-from", { route, list: id, issueIds } satisfies OpenedFrom)
    ui.go(route)
  }
  const open = (index: number) => {
    const target = rows[index]
    if (target?.kind === "issue") openIssue(target.issue.id)
    else if (target) {
      setCursorKey(target.key)
      setClosed(target.key, !target.collapsed)
    }
  }
  /** Collapses the group around the cursor, or opens the one under it. */
  const fold = (closed: boolean) => {
    const heading = row?.kind === "group" ? row : rows.findLast((entry, i) => i < cursor && entry.kind === "group")
    if (!heading) return
    setClosed(heading.key, closed)
    if (closed) setCursorKey(heading.key)
  }

  // Board positions
  const groups = result.groups
  const column = Math.max(
    0,
    groups.findIndex((group) => (row?.kind === "issue" ? group.key === row.group.key : false)),
  )
  const cardRow = issue ? (groups[column]?.issues.indexOf(issue) ?? 0) : 0
  const pointCard = (toColumn: number, toRow: number) => {
    const group = groups[clamp(toColumn, 0, groups.length - 1)]
    const target = group?.issues[clamp(toRow, 0, Math.max(0, group.issues.length - 1))]
    if (group && target) setCursorKey(`${group.key}/${target.id}`)
  }
  const stepColumn = (by: number) => {
    for (let next = column + by; next >= 0 && next < groups.length; next += by) {
      if (groups[next]!.issues.length > 0) return pointCard(next, cardRow)
    }
  }
  const moveTo = (ids: string[], group: IssueGroup | undefined) => {
    if (!group || ids.length === 0) return
    ui.perform(() =>
      ws.transact(`Moved ${ids.length === 1 ? "an issue" : `${ids.length} issues`} to ${group.name}`, () => {
        for (const issueId of ids) {
          const patch = groupPatch(ws, display.groupBy, group, ws.get("issues", issueId)!)
          if (patch) updateIssues(ws, [issueId], patch)
        }
      }),
    )
    if (issue && ids.includes(issue.id)) setCursorKey(`${group.key}/${issue.id}`)
  }
  const shift = (by: number) => {
    const siblings = row?.kind === "issue" ? row.group.issues : []
    const at = issue ? siblings.indexOf(issue) : -1
    if (!issue || at < 0 || !siblings[at + by]) return
    const above = siblings[by < 0 ? at - 2 : at + 1]?.id ?? null
    const below = siblings[by < 0 ? at - 1 : at + 2]?.id ?? null
    ui.perform(() =>
      display.descending ? reorderIssue(ws, issue.id, below, above) : reorderIssue(ws, issue.id, above, below),
    )
  }
  const create = () => {
    const team = teamId ?? defaults?.teamId ?? issue?.teamId ?? ws.all("teams")[0]!.id
    const group = row?.kind === "issue" || row?.kind === "group" ? row.group : undefined
    ui.open(
      <CreateIssue teamId={team} defaults={{ ...groupDefaults(ws, display.groupBy, group, team), ...defaults }} />,
    )
  }

  const differs = JSON.stringify([filter, display]) !== JSON.stringify([savedFilter, startDisplay])
  const page = Math.max(1, Math.floor(height / 2))
  const escape = () => {
    if (liveSelection.length > 0) setSelected(new Set())
    else if (find !== null) setFind(null)
    else ui.back()
  }
  useCommands(
    [
      {
        id: "list.down",
        title: "Down",
        keys: ["j", "down"],
        hint: "move",
        hidden: true,
        run: () => (board ? pointCard(column, cardRow + 1) : move(1)),
      },
      {
        id: "list.up",
        title: "Up",
        keys: ["k", "up"],
        hidden: true,
        run: () => (board ? pointCard(column, cardRow - 1) : move(-1)),
      },
      { id: "list.open", title: "Open", keys: ["return"], hint: "open", hidden: true, run: () => open(cursor) },
      { id: "list.create", title: "New issue here", keys: ["c"], hint: "new", group: "List", run: create },
      {
        id: "list.select",
        title: "Select",
        keys: ["x"],
        hint: "select",
        group: "List",
        when: issue !== undefined,
        run: () => toggleSelected(issue!.id),
      },
      {
        id: "list.select-down",
        title: "Select and move down",
        keys: ["shift+down", "shift+j"],
        group: "List",
        when: issue !== undefined && !board,
        run: () => {
          toggleSelected(issue!.id)
          move(1)
        },
      },
      {
        id: "list.select-all",
        title: "Select all",
        keys: ["ctrl+a"],
        group: "List",
        run: () => setSelected(new Set(result.issues.map((entry) => entry.id))),
      },
      {
        id: "list.preview",
        title: preview ? "Hide the preview" : "Preview",
        keys: ["space"],
        hint: "preview",
        group: "List",
        run: () => setPreview(!preview),
      },
      {
        id: "list.filter",
        title: "Filter",
        keys: ["f"],
        hint: "filter",
        group: "List",
        run: () => ui.open(<FilterMenu teamId={teamId} filter={filter} onChange={setFilter} />),
      },
      {
        id: "list.clear",
        title: "Clear all filters",
        keys: ["shift+f"],
        group: "List",
        when: filter.rules.length > 0,
        run: () => setFilter(NO_FILTER),
      },
      {
        id: "list.find",
        title: "Find in this list",
        keys: ["ctrl+f"],
        group: "List",
        run: () => {
          setFind(find ?? "")
          setFinding(true)
        },
      },
      {
        id: "list.display",
        title: "Display options",
        keys: ["v"],
        hint: "display",
        group: "List",
        run: () => ui.open(<DisplayMenu initial={display} onChange={setDisplay} />),
      },
      {
        id: "list.layout",
        title: board ? "Show as a list" : "Show as a board",
        keys: ["shift+v"],
        group: "List",
        run: () => setDisplay({ ...display, layout: board ? "list" : "board" }),
      },
      {
        id: "list.save-view",
        title: "Save as a view",
        keys: ["ctrl+s"],
        group: "List",
        run: () => (onSave && differs ? onSave(filter, display) : saveAsView(ws, ui, teamId, filter, display)),
      },
      {
        id: "list.page-down",
        title: "Half a page down",
        keys: ["ctrl+d", "pagedown"],
        hidden: true,
        run: () => (board ? pointCard(column, cardRow + 3) : move(page)),
      },
      {
        id: "list.page-up",
        title: "Half a page up",
        keys: ["ctrl+u", "pageup"],
        hidden: true,
        run: () => (board ? pointCard(column, cardRow - 3) : move(-page)),
      },
      {
        id: "list.top",
        title: "First",
        keys: ["home", "g g"],
        hidden: true,
        run: () => (board ? pointCard(column, 0) : point(0)),
      },
      {
        id: "list.bottom",
        title: "Last",
        keys: ["end", "shift+g"],
        hidden: true,
        run: () => (board ? pointCard(column, Infinity) : point(rows.length - 1)),
      },
      {
        id: "list.left",
        title: board ? "Previous column" : "Collapse the group",
        keys: ["left"],
        hidden: true,
        run: () => (board ? stepColumn(-1) : fold(true)),
      },
      {
        id: "list.right",
        title: board ? "Next column" : "Expand the group",
        keys: ["right"],
        hidden: true,
        run: () => (board ? stepColumn(1) : fold(false)),
      },
      {
        id: "list.move-left",
        title: "Move to the previous column",
        keys: ["shift+left"],
        group: "List",
        when: board,
        run: () => moveTo(targets, groups[column - 1]),
      },
      {
        id: "list.move-right",
        title: "Move to the next column",
        keys: ["shift+right"],
        group: "List",
        when: board,
        run: () => moveTo(targets, groups[column + 1]),
      },
      {
        id: "list.shift-up",
        title: "Move up in the order",
        keys: ["alt+up"],
        group: "List",
        when: display.orderBy === "manual",
        run: () => shift(-1),
      },
      {
        id: "list.shift-down",
        title: "Move down in the order",
        keys: ["alt+down"],
        group: "List",
        when: display.orderBy === "manual",
        run: () => shift(1),
      },
      { id: "list.escape", title: "Back", keys: ["escape"], hidden: true, run: escape },
    ],
    { priority: 1 },
  )
  useCommands(
    [
      {
        id: "find.close",
        title: "Close",
        keys: ["escape"],
        hidden: true,
        when: finding,
        run: () => {
          setFind(null)
          setFinding(false)
        },
      },
    ],
    { typing: true, priority: 2 },
  )

  const showPreview = preview && issue !== undefined && width >= PREVIEW_MIN_WIDTH
  const listWidth = showPreview ? Math.floor(width * 0.55) : width
  const listSize = { width: listWidth, height: height - 1 }
  return (
    <box flexDirection="column" width={width} height={height}>
      <FilterBar
        teamId={teamId}
        filter={filter}
        onChange={setFilter}
        display={display}
        shown={result.issues.length}
        total={result.unfiltered}
        find={find}
        finding={finding}
        onFind={setFind}
        onFindDone={() => {
          setFinding(false)
          if (!find) setFind(null)
        }}
        onOpenDisplay={() => ui.open(<DisplayMenu initial={display} onChange={setDisplay} />)}
        changed={
          onSave && differs
            ? {
                onSave: () => onSave(filter, display),
                onReset: () => {
                  setFilter(savedFilter)
                  setDisplay(startDisplay)
                },
              }
            : undefined
        }
      />
      <box flexDirection="row" width={width} height={height - 1}>
        <SizeProvider value={listSize}>
          {result.issues.length === 0 && !board ? (
            <Empty
              title={result.unfiltered > 0 ? "No issue matches" : empty.title}
              text={result.unfiltered > 0 ? "Change the filters or the display options to see more." : empty.text}
              keys={
                result.unfiltered > 0
                  ? [
                      ["shift+f", "clear filters"],
                      ["v", "display"],
                    ]
                  : [["c", "new issue"]]
              }
            />
          ) : board ? (
            <Board
              groups={groups}
              display={display}
              column={column}
              row={cardRow}
              selected={selected}
              onPoint={pointCard}
              onOpen={(target) => openIssue(target.id)}
              onDrop={(target, group) => moveTo([target.id], group)}
            />
          ) : (
            <IssueList
              rows={rows}
              display={display}
              cursor={cursor}
              selected={selected}
              onPoint={point}
              onOpen={open}
              onSelect={toggleSelected}
            />
          )}
        </SizeProvider>
        {showPreview && (
          <box width={width - listWidth} height={height - 1} border={["left"]} borderColor={theme.line}>
            <SizeProvider value={{ width: width - listWidth - 1, height: height - 1 }}>
              <IssuePreview issueId={issue.id} />
            </SizeProvider>
          </box>
        )}
      </box>
    </box>
  )
}
