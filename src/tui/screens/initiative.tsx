import type { ReactNode } from "react"
import { updateInitiative } from "../../core/actions/projects.ts"
import { INITIATIVE_STATUSES, healthOf, initiativeProjects, updatesOf } from "../../core/model.ts"
import type { Initiative, Project } from "../../core/schema.ts"
import { formatAge, plural } from "../../core/util.ts"
import { NewUpdate, UpdateStop } from "../comments/update.tsx"
import { SizeProvider, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../context.tsx"
import { DescriptionStop, usePageEditor, type PageEditor } from "../kit/editor.tsx"
import { avatarSeg, dueSeg, healthSegs, initiativeGlyph, percent, progressSegs } from "../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../kit/line.tsx"
import { Aside, Heading, Page, Stop } from "../kit/page.tsx"
import { Empty, Screen } from "../kit/screen.tsx"
import { EditInitiative } from "../overlays/edit-initiative.tsx"
import { useInitiativeCommands } from "./initiative/commands.tsx"
import { initiativeProgress, projectRow } from "./initiative/rows.ts"
import { WriteUpdate } from "./initiative/write-update.tsx"
import { RoadmapChart, type ChartRow } from "./roadmap/chart.tsx"
import { planOf } from "./roadmap/plan.ts"
import { dayNumber } from "./roadmap/scale.ts"

const PANEL = 34
/** Narrower screens show the properties at the top of the page instead of next to it. */
const PANEL_MIN_WIDTH = 104

/** One initiative: where it stands, what it consists of, and what has been said about it. */
export function InitiativeScreen({ initiativeId }: { initiativeId: string }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const initiative = ws.get("initiatives", initiativeId)
  const pageId = `initiative.${initiativeId}`
  const page = usePageEditor(pageId)
  useInitiativeCommands(initiative, () => ui.back())
  if (!initiative) return <Empty title="This initiative is gone" text="It was deleted." />
  const wide = width >= PANEL_MIN_WIDTH
  const room = { width: wide ? width - PANEL : width, height: height - 1 }
  return (
    <Screen
      title={[
        { text: "Initiatives", fg: theme.soft, onClick: () => ui.go({ name: "initiatives" }) },
        { text: "  /  ", fg: theme.faint },
        initiativeGlyph(theme, initiative),
        { text: ` ${initiative.name}`, bold: true },
      ]}
    >
      <box flexDirection="row" width={width} height={height - 1}>
        <SizeProvider value={room}>
          <Page id={pageId}>
            <Content initiative={initiative} page={page} showFacts={!wide} />
          </Page>
        </SizeProvider>
        {wide && (
          <box
            width={PANEL}
            height={height - 1}
            border={["left"]}
            borderColor={theme.line}
            paddingLeft={2}
            paddingTop={1}
          >
            <SizeProvider value={{ width: PANEL - 4, height: height - 2 }}>
              <Facts initiative={initiative} />
            </SizeProvider>
          </box>
        )}
      </box>
    </Screen>
  )
}

/** The properties, one per row with labels or all in one row without. */
function Facts({ initiative, inline = false }: { initiative: Initiative; inline?: boolean }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const today = useToday()
  const now = useNow()
  const { width } = useSize()
  const owner = ws.get("users", initiative.ownerId)
  const updated = Math.max(initiative.updatedAt, updatesOf(ws, initiative.id)[0]?.createdAt ?? 0)
  const facts: [string, Segs][] = [
    [
      "Status",
      [
        initiativeGlyph(theme, initiative),
        { text: ` ${INITIATIVE_STATUSES.find((entry) => entry.value === initiative.status)!.name}` },
      ],
    ],
    ["Health", healthSegs(theme, healthOf(ws, initiative.id))],
    ["Owner", owner ? [avatarSeg(theme, owner), { text: ` ${owner.name}` }] : [{ text: "Nobody", fg: theme.faint }]],
    [
      "Target",
      initiative.targetDate
        ? [dueSeg(theme, initiative.targetDate, today, initiative.status !== "completed")]
        : [{ text: "No date", fg: theme.faint }],
    ],
    [
      "Changed",
      [{ text: inline ? `changed ${formatAge(updated, now)} ago` : `${formatAge(updated, now)} ago`, fg: theme.soft }],
    ],
  ]
  if (inline)
    return (
      <Line
        width={width}
        segs={facts.flatMap(([, value], i) =>
          [...value, { text: "    ", drop: 0 }].map((seg) => seg && { ...seg, drop: i }),
        )}
      />
    )
  return facts.map(([label, value]) => (
    <Line key={label} width={width} segs={[{ text: label, width: 10, fg: theme.faint }, ...value]} />
  ))
}

interface ContentProps {
  initiative: Initiative
  page: PageEditor
  showFacts: boolean
}

function Content({ initiative, page, showFacts }: ContentProps) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { width } = useSize()
  const projects = initiativeProjects(ws, initiative)
  const [latest, ...older] = updatesOf(ws, initiative.id)
  const progress = initiativeProgress(ws, initiative)
  const color = theme.hues[initiative.hue]
  const writeUpdate = () => ui.open(<WriteUpdate initiative={initiative} />)
  const removeProject = (project: Project) =>
    ui.perform(() =>
      updateInitiative(ws, initiative.id, { projectIds: initiative.projectIds.filter((id) => id !== project.id) }),
    )
  const placeholder = (text: string, key: string, after: string): ReactNode => (
    <Line
      width={width}
      segs={[
        { text, fg: theme.faint },
        { text: key, fg: theme.accent, bold: true },
        { text: after, fg: theme.faint },
      ]}
    />
  )
  return (
    <>
      <Aside>
        <Line width={width} segs={[]} />
      </Aside>
      <Stop
        id="head"
        commands={[
          {
            id: "head.edit",
            title: "Edit the initiative",
            keys: ["return"],
            hint: "edit",
            hidden: true,
            run: () => ui.open(<EditInitiative initiative={initiative} />),
          },
        ]}
      >
        <Line width={width} segs={[initiativeGlyph(theme, initiative), { text: ` ${initiative.name}`, bold: true }]} />
        {initiative.summary !== "" &&
          wrapText(initiative.summary, width, 3).map((line, i) => (
            <Line key={i} width={width} segs={[{ text: line, fg: theme.soft }]} />
          ))}
        {showFacts && <Line width={width} segs={[]} />}
        {showFacts && <Facts initiative={initiative} inline />}
        <Line width={width} segs={[]} />
        <Line
          width={width}
          segs={[
            ...progressSegs(theme, progress, Math.min(48, width - 44), color),
            { text: `  ${percent(progress)}`, bold: true },
            {
              text: `   ${progress.done} done, ${progress.started} started, ${plural(progress.total, "point")}`,
              fg: theme.faint,
              drop: 1,
            },
          ]}
        />
      </Stop>

      <Heading name="Latest update" />
      <NewUpdate subjectId={initiative.id} onContinue={writeUpdate} />
      {latest ? (
        <UpdateStop page={page} update={latest} />
      ) : (
        <Stop
          id="no-update"
          commands={[
            {
              id: "update.first",
              title: "Write an update",
              keys: ["return"],
              hint: "write",
              hidden: true,
              run: writeUpdate,
            },
          ]}
        >
          {placeholder("Nobody has written an update yet. Press ", "u", " to say how it is going.")}
        </Stop>
      )}

      <Heading name="Projects" note={projects.length} />
      {projects.length === 0 && <Aside>{placeholder("No projects yet. Press ", "n", " to add some.")}</Aside>}
      {projects.map((project) => (
        <Stop
          key={project.id}
          id={project.id}
          commands={[
            {
              id: "project.open",
              title: `Open ${project.name}`,
              keys: ["return"],
              hint: "open",
              group: "Project",
              run: () => ui.go({ name: "project", projectId: project.id, tab: "overview" }),
            },
            {
              id: "project.remove",
              title: `Remove ${project.name} from the initiative`,
              keys: ["delete"],
              hint: "remove",
              group: "Project",
              run: () => removeProject(project),
            },
          ]}
        >
          {(current) => (
            <Line
              width={width}
              bg={current ? theme.cursor : undefined}
              segs={projectRow(ws, theme, today, project, current)}
              onDoubleClick={() => ui.go({ name: "project", projectId: project.id, tab: "overview" })}
            />
          )}
        </Stop>
      ))}
      {projects.length > 0 && (
        <Aside>
          <Line width={width} segs={[]} />
          <Strip projects={projects} />
        </Aside>
      )}

      <Heading name="Description" />
      <DescriptionStop
        page={page}
        name={`initiative.${initiative.id}.description`}
        saved={initiative.description}
        placeholder="What this is about, and how you will know that it worked"
        fileName="initiative.md"
        group="Initiative"
        onSave={(description) => ui.perform(() => updateInitiative(ws, initiative.id, { description }))}
      />

      {older.length > 0 && <Heading name="Earlier updates" note={older.length} />}
      {older.map((update, i) => (
        <box key={update.id} flexDirection="column" flexShrink={0}>
          {i > 0 && <Line width={width} segs={[]} />}
          <UpdateStop page={page} update={update} />
        </box>
      ))}
      <Line width={width} segs={[]} />
    </>
  )
}

/** The part of the roadmap that these projects cover, scaled to fit. */
function Strip({ projects }: { projects: Project[] }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const today = useToday()
  const { width } = useSize()
  const plans = projects.map((project) => planOf(ws, project, today))
  const ends = plans.flatMap((plan) => (plan.span ? [plan.span.start, plan.projected ?? plan.span.end] : []))
  const first = Math.min(dayNumber(today), ...ends) - 4
  const last = Math.max(dayNumber(today), ...ends) + 4
  const side = 28
  // Room at the right end for the percentage behind the last bar.
  const cells = (width - side - 6) / (last - first)
  return (
    <SizeProvider value={{ width, height: projects.length + 2 }}>
      <RoadmapChart
        rows={plans.map((plan): ChartRow => ({ kind: "project", id: plan.project.id, plan }))}
        lines={1}
        scale={{ left: first, cells }}
        side={side}
        onOpen={(projectId) => ui.go({ name: "project", projectId, tab: "overview" })}
      />
    </SizeProvider>
  )
}
