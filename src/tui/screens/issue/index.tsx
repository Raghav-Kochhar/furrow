import type { ReactNode } from "react"
import { restoreIssues, updateIssues } from "../../../core/actions/issues.ts"
import { isFavorite } from "../../../core/actions/organize.ts"
import { categoryOf, issueKey } from "../../../core/model.ts"
import type { Issue } from "../../../core/schema.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { newComment } from "../../comments/thread.tsx"
import { SizeProvider, useRoute, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import type { OpenedFrom } from "../../issues/browser.tsx"
import { useIssueCommands } from "../../issues/commands.tsx"
import { useCommands } from "../../keys.tsx"
import { DescriptionStop, PROSE_WIDTH, usePageEditor } from "../../kit/editor.tsx"
import { projectGlyph } from "../../kit/glyphs.ts"
import { Line, type Segs } from "../../kit/line.tsx"
import { Aside, Page } from "../../kit/page.tsx"
import { Empty, Screen } from "../../kit/screen.tsx"
import { CreateIssue } from "../../overlays/create-issue.tsx"
import type { UiStore } from "../../state.ts"
import type { Theme } from "../../theme/themes.ts"
import { useDecisions, type Decision } from "../triage/decisions.tsx"
import { PANEL_WIDTH, PropertyPanel } from "./properties.tsx"
import { Links, Relations, SubIssues } from "./related.tsx"
import { Stream } from "./stream.tsx"
import { Title } from "./title.tsx"

/** Narrower screens show the properties under the title instead of in a panel. */
const PANEL_MIN_WIDTH = 108

/** One issue with everything about it. */
export function IssueScreen({ issueId }: { issueId: string }) {
  const ws = useWorkspace()
  const issue = ws.get("issues", issueId)
  if (!issue) return <Empty title="This issue is gone" text="It was deleted for good." />
  return <IssueContent issue={issue} />
}

function IssueContent({ issue }: { issue: Issue }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const { width } = useSize()
  const pageId = `issue.${issue.id}`
  const page = usePageEditor(pageId)

  useIssueCommands([issue.id])

  // The list only counts for the visit that began there, and not when the same issue is opened from elsewhere.
  const route = useRoute()
  const opened = ui.memory.get("issue.opened-from") as OpenedFrom | undefined
  const siblings = opened?.route === route ? opened.issueIds : []
  const at = siblings.indexOf(issue.id)
  const step = (by: number) => {
    const issueId = siblings[at + by]
    if (!issueId) return
    const next = { name: "issue", issueId } as const
    ui.memory.set("issue.opened-from", { ...opened!, route: next } satisfies OpenedFrom)
    ui.memory.set(`${opened!.list}.cursor`, issueId)
    ui.replace(next)
  }
  const gone = issue.deletedAt !== null || issue.archivedAt !== null
  const waiting = !gone && categoryOf(ws, issue) === "triage"
  const decisions = useDecisions(issue.teamId, waiting ? [issue.id] : [])
  const restore = () => ui.perform(() => restoreIssues(ws, [issue.id]))
  useCommands(
    [
      newComment(page, issue.id),
      {
        id: "issue.next",
        title: "Next issue in the list",
        keys: ["]"],
        hint: "next",
        group: "Issue page",
        when: at >= 0 && at < siblings.length - 1,
        run: () => step(1),
      },
      {
        id: "issue.previous",
        title: "Previous issue in the list",
        keys: ["["],
        group: "Issue page",
        when: at > 0,
        run: () => step(-1),
      },
      {
        id: "issue.create-sub",
        title: "New sub-issue",
        keys: ["shift+s"],
        group: "Issue page",
        run: () =>
          ui.open(
            <CreateIssue
              teamId={issue.teamId}
              defaults={{ parentId: issue.id, projectId: issue.projectId, cycleId: issue.cycleId }}
            />,
          ),
      },
      { id: "issue.restore", title: "Restore", keys: ["u"], group: "Issue page", when: gone, run: restore },
    ],
    { priority: 1 },
  )

  const panel = width >= PANEL_MIN_WIDTH
  return (
    <Screen
      title={trail(ws, ui, theme, issue)}
      meta={
        at >= 0
          ? [
              { text: " [ ", fg: at > 0 ? theme.accent : theme.edge, bold: true, onClick: () => step(-1) },
              { text: `${at + 1} of ${siblings.length}`, fg: theme.soft },
              {
                text: " ] ",
                fg: at < siblings.length - 1 ? theme.accent : theme.edge,
                bold: true,
                onClick: () => step(1),
              },
            ]
          : []
      }
    >
      <Columns panel={panel ? <PropertyPanel issue={issue} /> : null}>
        <Page id={pageId} start="title">
          <Readable>
            {gone && <GoneLine deleted={issue.deletedAt !== null} onRestore={restore} />}
            {waiting && <WaitingLine decisions={decisions} />}
            <Gap />
            <Title issue={issue} properties={!panel} />
            <Gap />
            <DescriptionStop
              page={page}
              name={`issue.${issue.id}.description`}
              saved={issue.description}
              placeholder="What is this about?"
              fileName={`${issueKey(ws, issue)}.md`}
              group="Issue page"
              onSave={(description) => ui.perform(() => updateIssues(ws, [issue.id], { description }))}
            />
            <SubIssues issue={issue} />
            <Relations issue={issue} page={page} />
            <Links issue={issue} page={page} />
            <Stream issue={issue} page={page} />
            <Gap />
          </Readable>
        </Page>
      </Columns>
    </Screen>
  )
}

/** Where the issue belongs, from the team down to its key. */
function trail(ws: Workspace, ui: UiStore, theme: Theme, issue: Issue): Segs {
  const team = ws.get("teams", issue.teamId)!
  const project = ws.get("projects", issue.projectId)
  const parent = ws.get("issues", issue.parentId)
  const arrow = (drop: number) => ({ text: " › ", fg: theme.faint, drop })
  return [
    { text: "■ ", fg: theme.hues[team.hue], drop: 3 },
    {
      text: team.name,
      fg: theme.soft,
      drop: 3,
      onClick: () => ui.go({ name: "issues", teamId: team.id, tab: "active" }),
    },
    arrow(3),
    ...(project
      ? [
          { ...projectGlyph(theme, project), drop: 2 },
          {
            text: ` ${project.name}`,
            fg: theme.soft,
            drop: 2,
            onClick: () => ui.go({ name: "project", projectId: project.id, tab: "overview" }),
          },
          arrow(2),
        ]
      : []),
    ...(parent
      ? [
          {
            text: issueKey(ws, parent),
            fg: theme.soft,
            drop: 1,
            onClick: () => ui.go({ name: "issue", issueId: parent.id }),
          },
          arrow(1),
        ]
      : []),
    { text: issueKey(ws, issue), bold: true },
    isFavorite(ws, issue.id) && { text: "  ★", fg: theme.accent },
  ]
}

/** The page, and the panel next to it when there is room for one. */
function Columns({ panel, children }: { panel: ReactNode; children: ReactNode }) {
  const { width, height } = useSize()
  return (
    <box flexDirection="row" width={width} height={height}>
      <SizeProvider value={{ width: panel ? width - PANEL_WIDTH : width, height }}>{children}</SizeProvider>
      {panel}
    </box>
  )
}

/** Keeps the lines short enough to read. */
function Readable({ children }: { children: ReactNode }) {
  const { width, height } = useSize()
  return <SizeProvider value={{ width: Math.min(width, PROSE_WIDTH), height }}>{children}</SizeProvider>
}

const Gap = () => <Line width={1} segs={[]} />

/** Says that the issue waits in triage, with the keys that decide about it. */
function WaitingLine({ decisions }: { decisions: Decision[] }) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Aside>
      <Gap />
      <Line
        width={width}
        segs={[
          { text: "Waiting in triage", fg: theme.warn },
          ...decisions.flatMap(({ key, name, run }, i): Segs => [
            { text: `   ${key}`, fg: theme.accent, bold: true, onClick: run, drop: i },
            { text: ` ${name.toLowerCase()}`, fg: theme.soft, onClick: run, drop: i },
          ]),
        ]}
      />
    </Aside>
  )
}

function GoneLine({ deleted, onRestore }: { deleted: boolean; onRestore: () => void }) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Aside>
      <Gap />
      <Line
        width={width}
        segs={[
          { text: deleted ? "This issue is in the trash." : "This issue is archived.", fg: theme.warn },
          { text: "   u", fg: theme.accent, bold: true, onClick: onRestore },
          { text: " restore", fg: theme.soft, onClick: onRestore },
        ]}
      />
    </Aside>
  )
}
