import { useMemo } from "react"
import { createView, deleteView, isFavorite, toggleFavorite } from "../../core/actions/organize.ts"
import { DEFAULT_DISPLAY, NO_FILTER, describeRule, queryIssues } from "../../core/query.ts"
import type { Issue, View } from "../../core/schema.ts"
import { plural, toDate } from "../../core/util.ts"
import type { Workspace } from "../../core/workspace.ts"
import { useMemory, useNow, useServices, useSize, useTheme, useWorkspace } from "../context.tsx"
import { issueRow, rowLayout } from "../issues/row.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
import { Prompt } from "../kit/dialog.tsx"
import { avatarSeg } from "../kit/glyphs.ts"
import { Line, Rule, cutText, textWidth, wrapText, type Seg } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { Split } from "../kit/split.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import { EditView } from "../overlays/edit-view.tsx"
import type { Theme } from "../theme/themes.ts"

/** The issues that the view shows when it is opened. */
function viewIssues(ws: Workspace, view: View, now: number): Issue[] {
  const base = (issue: Issue) => view.teamId === null || issue.teamId === view.teamId
  return queryIssues(ws, { base, filter: view.filter, display: view.display, now }).issues
}

function teamSegs(ws: Workspace, theme: Theme, view: View): [mark: Seg, name: Seg] {
  const team = ws.get("teams", view.teamId)
  return [
    { text: "■ ", fg: team ? theme.hues[team.hue] : theme.edge },
    { text: team?.name ?? "All teams", fg: theme.soft },
  ]
}

const layoutText = (view: View) => (view.display.layout === "board" ? "▥ board" : "≣ list")

/** The directory of saved views. */
export function ViewsScreen() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const [preview, setPreview] = useMemory("views.preview", false)
  const views = ws.all("views").toSorted((a, b) => a.name.localeCompare(b.name))
  const matches = useMemo(
    () => new Map(ws.all("views").map((view) => [view.id, viewIssues(ws, view, now)])),
    [ws, ws.version, now],
  )
  const cursor = useCursor(
    views.map((view) => view.id),
    useMemory("views.cursor", START),
  )
  const current = ws.get("views", cursor.id)
  const open = (viewId: string) => ui.go({ name: "view", viewId })
  const create = () =>
    ui.open(
      <Prompt
        title="New view"
        placeholder="Name of the view"
        onSubmit={(name) => {
          let viewId = ""
          const created = ui.perform(() => {
            viewId = createView(ws, { name, teamId: null, filter: NO_FILTER, display: DEFAULT_DISPLAY }).id
          })
          if (!created) return false
          cursor.point(viewId)
          open(viewId)
        }}
      />,
    )
  const favorite = (id: string) => ui.perform(() => toggleFavorite(ws, "view", id))
  const some = current !== undefined
  const group = "Views"
  useCommands(
    [
      {
        id: "views.open",
        title: "Open the view",
        keys: ["return"],
        hint: "open",
        group,
        when: some,
        run: () => open(current!.id),
      },
      { id: "views.create", title: "New view", keys: ["c"], hint: "new", group, run: create },
      {
        id: "views.edit",
        title: "Edit name, color and team",
        keys: ["e"],
        hint: "edit",
        group,
        when: some,
        run: () => ui.open(<EditView view={current!} />),
      },
      {
        id: "views.preview",
        title: preview ? "Hide the preview" : "Preview the issues",
        keys: ["space"],
        hint: "preview",
        group,
        when: some,
        run: () => setPreview(!preview),
      },
      {
        id: "views.favorite",
        title: some && isFavorite(ws, current.id) ? "Remove from favorites" : "Add to favorites",
        keys: ["*"],
        hint: "favorite",
        group,
        when: some,
        run: () => favorite(current!.id),
      },
      {
        id: "views.delete",
        title: "Delete the view",
        keys: ["delete"],
        hint: "delete",
        group,
        when: some,
        run: () => ui.perform(() => deleteView(ws, current!.id)),
      },
    ],
    { priority: 1 },
  )
  return (
    <Screen
      title={[
        { text: "◇ ", fg: theme.accent },
        { text: "Views", bold: true },
      ]}
      meta={[{ text: plural(views.length, "view"), fg: theme.faint }]}
    >
      {current ? (
        <Split pane={preview && <ViewPreview view={current} issues={matches.get(current.id)!} />}>
          <ViewList
            views={views}
            matches={matches}
            cursor={current.id}
            onPoint={cursor.point}
            onOpen={open}
            onFavorite={favorite}
          />
        </Split>
      ) : (
        <Empty
          title="No views yet"
          text="A view is a list of issues that keeps its filters and layout."
          keys={[["c", "new view"]]}
        />
      )}
    </Screen>
  )
}

interface ViewListProps {
  views: View[]
  matches: ReadonlyMap<string, Issue[]>
  cursor: string
  onPoint: (id: string) => void
  onOpen: (id: string) => void
  onFavorite: (id: string) => void
}

function ViewList({ views, matches, cursor, onPoint, onOpen, onFavorite }: ViewListProps) {
  const { ws } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  // Decided once for the whole list, so that the columns line up.
  const roomy = width >= 72
  const teamWidth = Math.min(22, Math.max(...views.map((view) => textWidth(teamSegs(ws, theme, view)[1].text)))) + 3
  return (
    <VirtualList
      count={views.length}
      cursor={views.findIndex((view) => view.id === cursor)}
      width={width}
      height={height}
      rowHeight={2}
      render={(index, inner) => {
        const view = views[index]!
        const on = view.id === cursor
        const starred = isFavorite(ws, view.id)
        const [mark, team] = teamSegs(ws, theme, view)
        const row = {
          width: inner,
          bg: on ? theme.cursor : undefined,
          onClick: () => onPoint(view.id),
          onDoubleClick: () => onOpen(view.id),
        }
        return (
          <>
            <Line
              {...row}
              segs={[
                { text: on ? " ▸ " : "   ", fg: theme.accent },
                { text: "◇ ", fg: theme.hues[view.hue] },
                { text: view.name, grow: true, bold: true },
                { text: "  " },
                roomy && mark,
                roomy && { ...team, text: cutText(team.text, teamWidth - 3), width: teamWidth },
                roomy && { text: layoutText(view), width: 9, fg: theme.faint },
                { text: String(matches.get(view.id)!.length), width: 4, align: "right", bold: true },
                { text: roomy ? " issues  " : "  ", fg: theme.faint },
                {
                  text: starred ? "★ " : "☆ ",
                  fg: starred ? theme.accent : theme.edge,
                  onClick: () => onFavorite(view.id),
                },
                { text: " " },
                avatarSeg(theme, ws.get("users", view.ownerId)),
                { text: " " },
              ]}
            />
            <Line
              {...row}
              segs={[{ text: "     " }, { text: view.description, grow: true, fg: theme.faint }, { text: "  " }]}
            />
          </>
        )
      }}
    />
  )
}

/** What the view filters by, and as many of its issues as fit. */
function ViewPreview({ view, issues }: { view: View; issues: Issue[] }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const inner = width - 2
  const rules = view.filter.rules.map((rule) => Object.values(describeRule(ws, rule, toDate(now))).join(" "))
  const filter = rules.length > 0 ? rules.join(view.filter.match === "all" ? ", " : " or ") : "No filters"
  const about = wrapText(filter, inner - 1, 2)
  const room = Math.max(1, height - about.length - 2)
  const shown = issues.slice(0, issues.length > room ? room - 1 : room)
  const layout = rowLayout(ws, shown, ["id", "status", "priority", "assignee"], inner)
  return (
    <box flexDirection="column" width={width} height={height} paddingLeft={1}>
      <Line
        width={inner}
        segs={[
          { text: " " },
          { text: view.name, bold: true, grow: true },
          { text: ` ${plural(issues.length, "issue")}`, fg: theme.faint },
        ]}
      />
      {about.map((text, i) => (
        <Line key={i} width={inner} segs={[{ text: ` ${text}`, fg: theme.soft }]} />
      ))}
      <Rule width={inner} />
      {shown.map((issue) => (
        <Line
          key={issue.id}
          width={inner}
          onDoubleClick={() => ui.go({ name: "issue", issueId: issue.id })}
          segs={issueRow(ws, theme, issue, { layout, now, cursor: false, selected: false, onSelect: () => {} })}
        />
      ))}
      {issues.length > shown.length && (
        <Line width={inner} segs={[{ text: `  and ${issues.length - shown.length} more`, fg: theme.faint }]} />
      )}
      {issues.length === 0 && <Line width={inner} segs={[{ text: " Nothing matches right now", fg: theme.faint }]} />}
    </box>
  )
}
