import { useRef } from "react"
import { updateInitiative } from "../../core/actions/projects.ts"
import { initiativeProjects } from "../../core/model.ts"
import type { Initiative, Project } from "../../core/schema.ts"
import { clamp, plural } from "../../core/util.ts"
import { useMemory, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { initiativeGlyph } from "../kit/glyphs.ts"
import { Line } from "../kit/line.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { VirtualList } from "../kit/virtual-list.tsx"
import { EditInitiative } from "../overlays/edit-initiative.tsx"
import { useInitiativeCommands } from "./initiative/commands.tsx"
import { factColumns, initiativeProgress, projectRow } from "./initiative/rows.ts"

type Row = { key: string; initiative: Initiative } & (
  | { kind: "initiative"; count: number }
  | { kind: "summary" }
  | { kind: "project"; project: Project }
  | { kind: "gap" }
)

const EMPTY = {
  title: "No initiatives yet",
  text: "An initiative is a goal that several projects work towards.",
  keys: [["c", "new initiative"]] as [string, string][],
}

/** Every initiative with its projects under it. */
export function InitiativesScreen() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width, height } = useSize()
  const [cursorKey, setCursorKey] = useMemory("initiatives.cursor", "")
  const [closed, setClosed] = useMemory<ReadonlySet<string>>("initiatives.closed", new Set())
  const lastStop = useRef(0)

  const initiatives = ws.all("initiatives").toSorted((a, b) => a.position - b.position)
  const rows = initiatives.flatMap((initiative, i): Row[] => {
    const projects = initiativeProjects(ws, initiative)
    const { id } = initiative
    return [
      ...(i > 0 ? [{ kind: "gap", key: `${id}/gap`, initiative } as const] : []),
      { kind: "initiative", key: id, initiative, count: projects.length },
      ...(initiative.summary ? [{ kind: "summary", key: `${id}/summary`, initiative } as const] : []),
      ...(closed.has(id)
        ? []
        : projects.map((project) => ({ kind: "project", key: `${id}/${project.id}`, initiative, project }) as const)),
    ]
  })
  const stops = rows.flatMap((row, i) => (row.kind === "initiative" || row.kind === "project" ? [i] : []))
  let stop = stops.findIndex((index) => rows[index]!.key === cursorKey)
  // When the row is gone, the cursor stays at the same height.
  if (stop < 0) stop = clamp(lastStop.current, 0, Math.max(0, stops.length - 1))
  lastStop.current = stop
  const cursor = stops[stop] ?? -1
  const row = rows[cursor]
  const initiative = row?.initiative

  const move = (by: number) => {
    const next = stops[clamp(stop + by, 0, stops.length - 1)]
    if (next !== undefined) setCursorKey(rows[next]!.key)
  }
  const fold = (id: string, close: boolean) => {
    setClosed((current) => {
      const next = new Set(current)
      if (close) next.add(id)
      else next.delete(id)
      return next
    })
    if (close) setCursorKey(id)
  }
  const open = (target: Row | undefined) => {
    if (target?.kind === "project") ui.go({ name: "project", projectId: target.project.id, tab: "overview" })
    else if (target) ui.go({ name: "initiative", initiativeId: target.initiative.id })
  }

  useInitiativeCommands(initiative)
  useCommands(
    [
      { id: "initiatives.down", title: "Down", keys: ["j", "down"], hint: "move", hidden: true, run: () => move(1) },
      { id: "initiatives.up", title: "Up", keys: ["k", "up"], hidden: true, run: () => move(-1) },
      { id: "initiatives.first", title: "First", keys: ["home", "g g"], hidden: true, run: () => move(-Infinity) },
      { id: "initiatives.last", title: "Last", keys: ["end", "shift+g"], hidden: true, run: () => move(Infinity) },
      { id: "initiatives.open", title: "Open", keys: ["return"], hint: "open", hidden: true, run: () => open(row) },
      {
        id: "initiatives.collapse",
        title: "Hide the projects",
        keys: ["left"],
        group: "Initiative",
        when: initiative !== undefined && !closed.has(initiative.id),
        run: () => fold(initiative!.id, true),
      },
      {
        id: "initiatives.expand",
        title: "Show the projects",
        keys: ["right"],
        group: "Initiative",
        when: initiative !== undefined && closed.has(initiative.id),
        run: () => fold(initiative!.id, false),
      },
      {
        id: "initiatives.create",
        title: "New initiative",
        keys: ["c"],
        hint: "new",
        group: "Create",
        run: () => ui.open(<EditInitiative />),
      },
    ],
    { priority: 1 },
  )
  useCommands(
    [
      {
        id: "initiatives.remove-project",
        title: "Remove the project from the initiative",
        keys: ["delete"],
        group: "Initiative",
        when: row?.kind === "project",
        run: () => {
          if (row?.kind !== "project") return
          const projectIds = row.initiative.projectIds.filter((id) => id !== row.project.id)
          ui.perform(() => updateInitiative(ws, row.initiative.id, { projectIds }))
        },
      },
    ],
    { priority: 2 },
  )

  return (
    <Screen
      title={[{ text: "Initiatives", bold: true }]}
      meta={initiatives.length > 0 ? [{ text: plural(initiatives.length, "initiative"), fg: theme.faint }] : []}
    >
      {initiatives.length === 0 ? (
        <Empty {...EMPTY} />
      ) : (
        <VirtualList
          count={rows.length}
          cursor={cursor}
          width={width}
          height={height - 1}
          render={(index, inner) => {
            const entry = rows[index]!
            const chosen = index === cursor
            const press = {
              onClick: () => setCursorKey(entry.kind === "project" ? entry.key : entry.initiative.id),
              onDoubleClick: () => open(entry),
            }
            const mark = { text: chosen ? "▸" : " ", fg: theme.accent, bold: true }
            const background = chosen ? theme.cursor : undefined
            if (entry.kind === "gap") return <Line width={inner} segs={[]} />
            if (entry.kind === "summary")
              return (
                <Line
                  width={inner}
                  {...press}
                  segs={[{ text: "      " }, { text: entry.initiative.summary, fg: theme.soft, grow: true }]}
                />
              )
            if (entry.kind === "project")
              return (
                <Line
                  width={inner}
                  bg={background}
                  {...press}
                  segs={[mark, { text: "     " }, ...projectRow(ws, theme, today, entry.project, chosen)]}
                />
              )
            const target = entry.initiative
            const folded = closed.has(target.id)
            return (
              <Line
                width={inner}
                bg={background}
                {...press}
                segs={[
                  mark,
                  { text: " " },
                  { text: folded ? "▸ " : "▾ ", fg: theme.faint, onClick: () => fold(target.id, !folded) },
                  initiativeGlyph(theme, target),
                  { text: ` ${target.name}`, bold: true, grow: true, min: 30 },
                  { text: folded ? ` ${plural(entry.count, "project")}   ` : " ", fg: theme.faint, drop: 3 },
                  ...factColumns(ws, theme, today, {
                    subjectId: target.id,
                    progress: initiativeProgress(ws, target),
                    color: theme.hues[target.hue],
                    userId: target.ownerId,
                    targetDate: target.targetDate,
                    open: target.status !== "completed",
                  }),
                ]}
              />
            )
          }}
        />
      )}
    </Screen>
  )
}
