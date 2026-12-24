import { syncTeam } from "../../../github/sync.ts"
import { SizeProvider, useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Line } from "../../kit/line.tsx"
import { Screen } from "../../kit/screen.tsx"
import type { Route, SettingsSection } from "../../state.ts"
import { Appearance } from "./appearance.tsx"
import { DataSettings } from "./data.tsx"
import { GitHubSettings } from "./github.tsx"
import { LabelSettings } from "./labels.tsx"
import { PeopleSettings } from "./people.tsx"
import { TeamSettings } from "./teams.tsx"
import { TemplateSettings } from "./templates.tsx"

/** The keywords find a section in the command palette by what can be done there. */
export const SECTIONS: { id: SettingsSection; name: string; keywords: string }[] = [
  { id: "appearance", name: "Appearance", keywords: "motion, sidebar" },
  { id: "teams", name: "Teams", keywords: "new team, status, estimates, cycle length" },
  { id: "labels", name: "Labels", keywords: "new label" },
  { id: "people", name: "People", keywords: "new person, add a person" },
  { id: "templates", name: "Templates", keywords: "new template" },
  { id: "github", name: "GitHub", keywords: "repository, pull requests" },
  { id: "data", name: "Data", keywords: "export, backup, sample workspace, empty workspace" },
]

/** Below this width the sections are the tabs of the screen. */
const COLUMN_MIN_WIDTH = 90
const COLUMN_WIDTH = 19

interface SettingsProps {
  route: Extract<Route, { name: "settings" }>
  /** Reads pull requests from GitHub. Tests supply their own. */
  sync?: typeof syncTeam
}

export function SettingsScreen({ route, sync = syncTeam }: SettingsProps) {
  const { ui } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const { section } = route
  const wide = width >= COLUMN_MIN_WIDTH
  const open = (id: string) => ui.replace({ name: "settings", section: id as SettingsSection })
  const step = (by: number) => {
    const index = SECTIONS.findIndex((entry) => entry.id === section)
    open(SECTIONS[(index + by + SECTIONS.length) % SECTIONS.length]!.id)
  }
  useCommands([
    {
      id: "settings.next",
      title: "Next section",
      keys: ["tab"],
      group: "Settings",
      hint: "section",
      when: wide,
      run: () => step(1),
    },
    {
      id: "settings.previous",
      title: "Previous section",
      keys: ["shift+tab"],
      group: "Settings",
      when: wide,
      run: () => step(-1),
    },
  ])
  const size = { width: wide ? width - COLUMN_WIDTH : width, height: height - 1 }
  return (
    <Screen title={[{ text: "Settings", bold: true }]} tabs={wide ? [] : SECTIONS} tab={section} onTab={open}>
      <box flexDirection="row" width={width} height={size.height}>
        {wide && <Column section={section} onOpen={open} height={size.height} />}
        <SizeProvider value={size}>
          <box
            width={size.width}
            height={size.height}
            flexDirection="column"
            overflow="hidden"
            backgroundColor={theme.bg}
          >
            {section === "appearance" && <Appearance />}
            {section === "teams" && <TeamSettings />}
            {section === "labels" && <LabelSettings />}
            {section === "people" && <PeopleSettings />}
            {section === "templates" && <TemplateSettings />}
            {section === "github" && <GitHubSettings sync={sync} />}
            {section === "data" && <DataSettings />}
          </box>
        </SizeProvider>
      </box>
    </Screen>
  )
}

function Column(props: { section: SettingsSection; onOpen: (id: string) => void; height: number }) {
  const ws = useWorkspace()
  const theme = useTheme()
  const inner = COLUMN_WIDTH - 1
  const counts: Partial<Record<SettingsSection, number>> = {
    teams: ws.all("teams").length,
    labels: ws.all("labels").length,
    people: ws.all("users").length,
    templates: ws.all("templates").length,
  }
  return (
    <box
      width={COLUMN_WIDTH}
      height={props.height}
      flexDirection="column"
      flexShrink={0}
      border={["right"]}
      borderColor={theme.line}
    >
      {SECTIONS.map(({ id, name }) => {
        const on = id === props.section
        return (
          <Line
            key={id}
            width={inner}
            bg={on ? theme.cursor : undefined}
            onClick={() => props.onOpen(id)}
            segs={[
              { text: on ? "▌" : " ", fg: theme.accent },
              { text: ` ${name}`, bold: on, fg: on ? theme.text : theme.soft, grow: true },
              { text: `${counts[id] ?? ""} `, fg: theme.faint },
            ]}
          />
        )
      })}
    </box>
  )
}
