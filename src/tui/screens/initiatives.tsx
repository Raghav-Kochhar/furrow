import { updateInitiative } from "../../core/actions/projects.ts"
import { initiativeProjects } from "../../core/model.ts"
import type { Initiative, Project } from "../../core/schema.ts"
import { plural } from "../../core/util.ts"
import { useMemory, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { useCommands } from "../keys.tsx"
import { START, useCursor } from "../kit/cursor.ts"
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
  const [closed, setClosed] = useMemory<ReadonlySet<string>>("initiatives.closed", new Set())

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
  const cursor = useCursor(
    rows.flatMap((row) => (row.kind === "initiative" || row.kind === "project" ? [row.key] : [])),
    useMemory("initiatives.cursor", START),
  )
  const row = rows.find((entry) => entry.key === cursor.id)
  const initiative = row?.initiative

  const fold = (id: string, close: boolean) => {
    setClosed((current) => {
      const next = new Set(current)
      if (close) next.add(id)
      else next.delete(id)
      return next
    })
    if (close) cursor.point(id)
  }
  const open = (target: Row) => {
    if (target.kind === "project") ui.go({ name: "project", projectId: target.project.id, tab: "overview" })
    else ui.go({ name: "initiative", initiativeId: target.initiative.id })
  }

  useInitiativeCommands(initiative)
  useCommands(
    [
      {
        id: "initiatives.open",
        title: "Open",
        keys: ["return"],
        hint: "open",
        hidden: true,
        when: row !== undefined,
        run: () => open(row!),
      },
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
          cursor={rows.findIndex((entry) => entry.key === cursor.id)}
          width={width}
          height={height - 1}
          render={(index, inner) => {
            const entry = rows[index]!
            const chosen = entry.key === cursor.id
            const press = {
              onClick: () => cursor.point(entry.kind === "project" ? entry.key : entry.initiative.id),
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
