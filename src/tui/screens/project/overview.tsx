import { useMemo, useState } from "react"
import {
  createMilestone,
  deleteMilestone,
  moveMilestone,
  updateMilestone,
  updateProject,
} from "../../../core/actions/projects.ts"
import { projectBurnup } from "../../../core/insights.ts"
import { healthOf, projectMilestones, updatesOf } from "../../../core/model.ts"
import { NO_FILTER } from "../../../core/query.ts"
import type { Milestone, Project } from "../../../core/schema.ts"
import { clamp, formatAge, formatDate, plural } from "../../../core/util.ts"
import { BurnChart } from "../../charts/burn-chart.tsx"
import { SizeProvider, useNow, useServices, useSize, useTheme, useToday, useWorkspace } from "../../context.tsx"
import { dateItems } from "../../issues/pickers.tsx"
import { useCommands } from "../../keys.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { MarkdownEditor } from "../../kit/editor.tsx"
import { healthSegs, initiativeGlyph, percent, progressSegs } from "../../kit/glyphs.ts"
import { Line, wrapText, type Segs } from "../../kit/line.tsx"
import { Markdown } from "../../kit/markdown.tsx"
import { Aside, Page, Stop } from "../../kit/page.tsx"
import { Picker } from "../../kit/picker.tsx"
import { EditProject } from "../../overlays/edit-project.tsx"
import { InitiativesMenu, openField } from "../projects/commands.tsx"
import { milestoneTally, projectFacts, projectIsOpen } from "../projects/facts.ts"
import { FIELD_NAMES, fieldSegs, type ProjectField } from "../projects/fields.tsx"
import { ActivityLines } from "./activity.tsx"
import { startUpdate, updatesPage } from "./draft.tsx"
import { PROSE_WIDTH, UpdateView } from "./update-view.tsx"

/** From this width on, the properties stand in a panel of their own instead of above the text. */
const PANEL_MIN_WIDTH = 120
const PANEL_WIDTH = 38

export function ProjectOverview({ project }: { project: Project }) {
  const theme = useTheme()
  const { width, height } = useSize()
  const properties = useProperties(project)
  if (width < PANEL_MIN_WIDTH) return <Overview project={project} strip />
  return (
    <box flexDirection="row" width={width} height={height}>
      <SizeProvider value={{ width: width - PANEL_WIDTH, height }}>
        <Overview project={project} strip={false} />
      </SizeProvider>
      <box flexDirection="column" width={PANEL_WIDTH} height={height} border={["left"]} borderColor={theme.line}>
        {properties.map((property) => (
          <Line
            key={property.name}
            width={PANEL_WIDTH - 1}
            onClick={property.open}
            segs={[
              { text: `  ${property.name}`, width: 13, fg: theme.faint },
              ...property.value,
              !property.value.some((seg) => seg && seg.grow) && { text: "", grow: true },
              { text: ` ${property.keys} `, fg: theme.faint, drop: 1 },
            ]}
          />
        ))}
      </box>
    </box>
  )
}

interface Property {
  name: string
  keys: string
  value: Segs
  open: () => void
}

function useProperties(project: Project): Property[] {
  const ws = useWorkspace()
  const services = useServices()
  const theme = useTheme()
  const today = useToday()
  const field = (name: ProjectField, keys: string): Property => ({
    name: FIELD_NAMES[name],
    keys,
    value: fieldSegs(ws, theme, today, name, project),
    open: () => openField(services, project, name),
  })
  const initiatives = ws.where("initiatives", "projectIds", project.id)
  return [
    field("status", "s"),
    field("priority", "p"),
    {
      name: "Health",
      keys: "u",
      value: healthSegs(theme, healthOf(ws, project.id)),
      open: () => startUpdate(services, project.id),
    },
    field("leadId", "a"),
    field("memberIds", "m"),
    field("teamIds", "shift+t"),
    field("startDate", "shift+d"),
    field("targetDate", "d"),
    {
      name: "Initiative",
      keys: "i",
      value: initiatives[0]
        ? [
            initiativeGlyph(theme, initiatives[0]),
            { text: ` ${initiatives[0].name}`, grow: true },
            initiatives.length > 1 && { text: ` +${initiatives.length - 1}`, fg: theme.faint },
          ]
        : [{ text: "None", fg: theme.faint }],
      open: () => services.ui.open(<InitiativesMenu project={project} />),
    },
  ]
}

/** The properties three to a row, for screens without room for a panel. */
function PropertyStrip({ project, width }: { project: Project; width: number }) {
  const theme = useTheme()
  const properties = useProperties(project)
  const cell = Math.floor(width / 3)
  return [0, 3, 6].map((start) => (
    <box key={start} flexDirection="row" width={width} height={1} flexShrink={0}>
      {properties.slice(start, start + 3).map((property) => (
        <Line
          key={property.name}
          width={cell}
          onClick={property.open}
          segs={[{ text: property.name, width: 11, fg: theme.faint }, ...property.value]}
        />
      ))}
    </box>
  ))
}

function Heading({ text, aside, width }: { text: string; aside?: string; width: number }) {
  const theme = useTheme()
  return (
    <Aside>
      <Line width={width} segs={[]} />
      <Line
        width={width}
        segs={[
          { text, bold: true },
          { text: aside ? `  ${aside} ` : " ", fg: theme.faint },
          { text: "─", grow: true, fill: true, fg: theme.line },
        ]}
      />
    </Aside>
  )
}

function Overview({ project, strip }: { project: Project; strip: boolean }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const now = useNow()
  const { width, height } = useSize()
  const inner = width - 3
  const pageId = `project.${project.id}.overview`
  const facts = projectFacts(ws, project)
  const latest = updatesOf(ws, project.id)[0]
  const milestones = projectMilestones(ws, project.id)
  const documents = ws.where("documents", "projectId", project.id).filter((entry) => entry.archivedAt === null)
  const burnup = useMemo(() => projectBurnup(ws, project, now, "points"), [ws, ws.version, project, now])
  const show = (tab: "issues" | "updates") => ui.replace({ name: "project", projectId: project.id, tab })

  useCommands(
    [
      {
        id: "milestone.new",
        title: "New milestone",
        keys: ["n"],
        hint: "milestone",
        group: project.name,
        run: () =>
          ui.open(
            <Prompt
              title={`New milestone in ${project.name}`}
              placeholder="What is reached, such as Beta with 40 boats"
              onSubmit={(name) =>
                ui.perform(() => {
                  const { id } = createMilestone(ws, project.id, { name })
                  ui.memory.set(`${pageId}.stop`, id)
                })
              }
            />,
          ),
      },
    ],
    { priority: 1 },
  )

  return (
    <Page id={pageId}>
      <Stop
        id="name"
        commands={[
          {
            id: "project.edit-name",
            title: "Edit name and summary",
            keys: ["return"],
            hint: "edit",
            group: project.name,
            run: () => ui.open(<EditProject project={project} />),
          },
        ]}
      >
        <Line width={inner} segs={[{ text: project.name, bold: true, fg: theme.accent }]} />
        {wrapText(project.summary || "No summary", Math.min(inner, PROSE_WIDTH), 3).map((line, i) => (
          <Line key={i} width={inner} segs={[{ text: line, fg: project.summary ? theme.soft : theme.faint }]} />
        ))}
      </Stop>
      {strip && (
        <Aside>
          <Line width={inner} segs={[]} />
          <PropertyStrip project={project} width={inner} />
        </Aside>
      )}

      <Heading text="Progress" width={inner} />
      <Stop
        id="progress"
        commands={[
          {
            id: "project.issues",
            title: "Show the issues",
            keys: ["return"],
            hint: "issues",
            group: project.name,
            run: () => show("issues"),
          },
        ]}
      >
        <Line
          width={inner}
          segs={
            facts.progress.issues === 0
              ? [{ text: "No issues yet. Press c to add the first one", fg: theme.faint }]
              : [
                  ...progressSegs(theme, facts.progress, 20),
                  { text: `  ${percent(facts.progress)}`, bold: true },
                  { text: `   ${facts.done} of ${plural(facts.progress.issues, "issue")} finished`, fg: theme.soft },
                  { text: `, ${facts.open} open`, fg: theme.soft },
                ]
          }
        />
        {facts.progress.issues > 0 && (
          <box width={inner} height={clamp(height - 8, 10, 14)} flexShrink={0}>
            <BurnChart data={burnup} width={inner} height={clamp(height - 8, 10, 14)} />
          </box>
        )}
      </Stop>

      <Heading text="Latest update" width={inner} />
      <Stop
        id="update"
        commands={[
          {
            id: "project.updates",
            title: "Show all updates",
            keys: ["return"],
            hint: "updates",
            group: project.name,
            when: latest !== undefined,
            run: () => {
              ui.memory.set(`${updatesPage(project.id)}.stop`, latest!.id)
              show("updates")
            },
          },
        ]}
      >
        {latest ? (
          <UpdateView update={latest} width={inner} />
        ) : (
          <Line width={inner} segs={[{ text: "No update yet. Press u to write the first one", fg: theme.faint }]} />
        )}
      </Stop>

      <Heading text="Milestones" aside={String(milestones.length)} width={inner} />
      {milestones.length === 0 && (
        <Aside>
          <Line width={inner} segs={[{ text: "No milestones. Press n to add one", fg: theme.faint }]} />
        </Aside>
      )}
      {milestones.map((milestone) => (
        <MilestoneStop key={milestone.id} milestone={milestone} project={project} pageId={pageId} width={inner} />
      ))}

      <Heading text="Description" width={inner} />
      <Description project={project} width={inner} rows={clamp(height - 6, 4, 20)} />

      {documents.length > 0 && <Heading text="Documents" aside={String(documents.length)} width={inner} />}
      {documents.map((document) => {
        const open = () => ui.go({ name: "document", documentId: document.id })
        return (
          <Stop
            key={document.id}
            id={document.id}
            commands={[
              {
                id: "document.open",
                title: "Open the document",
                keys: ["return"],
                hint: "open",
                group: project.name,
                run: open,
              },
            ]}
          >
            {(on) => (
              <Line
                width={inner}
                onDoubleClick={open}
                segs={[
                  { text: "≡ ", fg: theme.hues[document.hue] },
                  { text: document.title, grow: true, bold: on },
                  { text: `  changed ${formatAge(document.updatedAt, now)} ago`, fg: theme.faint, drop: 1 },
                ]}
              />
            )}
          </Stop>
        )
      })}

      <Heading text="Recent activity" width={inner} />
      <Stop id="activity">
        <ActivityLines project={project} width={inner} />
      </Stop>
    </Page>
  )
}

function Description({ project, width, rows }: { project: Project; width: number; rows: number }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  return (
    <Stop
      id="description"
      commands={[
        {
          id: "project.describe",
          title: "Edit the description",
          keys: ["return"],
          hint: "edit",
          group: project.name,
          when: !open,
          run: () => setOpen(true),
        },
      ]}
    >
      {open ? (
        <MarkdownEditor
          initial={project.description}
          placeholder="Why this project exists, what is in and what is out"
          width={Math.min(width, PROSE_WIDTH)}
          height={rows}
          fileName="project.md"
          onSave={(description) =>
            ui.perform(() => updateProject(ws, project.id, { description: description.trim() })) && setOpen(false)
          }
          onCancel={() => setOpen(false)}
        />
      ) : project.description ? (
        <Markdown text={project.description} width={Math.min(width, PROSE_WIDTH)} />
      ) : (
        <Line width={width} segs={[{ text: "No description. Press enter to write one", fg: theme.faint }]} />
      )}
    </Stop>
  )
}

interface MilestoneStopProps {
  milestone: Milestone
  project: Project
  pageId: string
  width: number
}

function MilestoneStop({ milestone, project, pageId, width }: MilestoneStopProps) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const today = useToday()
  const { progress, done, open } = milestoneTally(ws, milestone)
  const reached = progress.issues > 0 && open === 0
  const late = !reached && projectIsOpen(project) && milestone.targetDate !== null && milestone.targetDate < today
  const group = milestone.name
  const change = (patch: Partial<Omit<Milestone, "id" | "projectId">>) =>
    ui.perform(() => updateMilestone(ws, milestone.id, patch))
  const showIssues = () => {
    ui.memory.set(`project.${project.id}.issues.filter`, {
      ...NO_FILTER,
      rules: [{ field: "milestone", op: "is", values: [milestone.id] }],
    })
    ui.replace({ name: "project", projectId: project.id, tab: "issues" })
  }
  const remove = () => {
    const siblings = projectMilestones(ws, project.id)
    const at = siblings.findIndex((entry) => entry.id === milestone.id)
    ui.memory.set(`${pageId}.stop`, (siblings[at + 1] ?? siblings[at - 1])?.id ?? "description")
    ui.perform(() => deleteMilestone(ws, milestone.id))
  }
  return (
    <Stop
      id={milestone.id}
      commands={[
        { id: "milestone.issues", title: "Show its issues", keys: ["return"], hint: "issues", group, run: showIssues },
        {
          id: "milestone.rename",
          title: "Rename the milestone",
          keys: ["t"],
          hint: "rename",
          group,
          run: () =>
            ui.open(
              <Prompt title="Rename the milestone" initial={milestone.name} onSubmit={(name) => change({ name })} />,
            ),
        },
        {
          id: "milestone.date",
          title: "Set the date of the milestone",
          keys: ["d"],
          hint: "date",
          group,
          run: () =>
            ui.open(
              <Picker
                title={`Date of ${milestone.name}`}
                placeholder="friday, jan 12, 2w, 2027-01-31"
                items={(query) => dateItems(theme, today, query, milestone.targetDate !== null)}
                checked={[milestone.targetDate ?? "none"]}
                onPick={(date) => change({ targetDate: date === "none" ? null : date })}
              />,
            ),
        },
        {
          id: "milestone.up",
          title: "Move the milestone up",
          keys: ["alt+up"],
          group,
          run: () => ui.perform(() => moveMilestone(ws, milestone.id, -1)),
        },
        {
          id: "milestone.down",
          title: "Move the milestone down",
          keys: ["alt+down"],
          group,
          run: () => ui.perform(() => moveMilestone(ws, milestone.id, 1)),
        },
        { id: "milestone.delete", title: "Delete the milestone", keys: ["delete"], group, run: remove },
      ]}
    >
      {(on) => (
        <>
          <Line
            width={width}
            onDoubleClick={showIssues}
            segs={[
              { text: reached ? "◆ " : "◇ ", fg: theme.hues[project.hue] },
              { text: milestone.name, grow: true, bold: on, fg: reached ? theme.soft : theme.text },
              { text: "  " },
              ...progressSegs(theme, progress, 10, theme.hues[project.hue]),
              { text: progress.issues > 0 ? percent(progress) : "", width: 6, align: "right" },
              {
                text: progress.issues > 0 ? `${done} of ${progress.issues}` : "no issues",
                width: 11,
                align: "right",
                fg: theme.soft,
              },
              {
                text: milestone.targetDate ? formatDate(milestone.targetDate, today) : "no date",
                width: 9,
                align: "right",
                fg: late ? theme.danger : milestone.targetDate ? theme.soft : theme.faint,
              },
            ]}
          />
          {milestone.description !== "" && (
            <Line width={width} segs={[{ text: "  " }, { text: milestone.description, grow: true, fg: theme.faint }]} />
          )}
        </>
      )}
    </Stop>
  )
}
