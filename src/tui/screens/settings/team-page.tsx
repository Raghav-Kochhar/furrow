import { maintainCycles } from "../../../core/actions/cycles.ts"
import {
  DEFAULT_STATUSES,
  createStatus,
  deleteStatus,
  reorderStatus,
  updateStatus,
  updateTeam,
} from "../../../core/actions/organize.ts"
import { CATEGORY_NAMES, estimateOptions, isLive, teamStatuses } from "../../../core/model.ts"
import {
  STATUS_CATEGORIES,
  type EstimateScale,
  type Status,
  type StatusCategory,
  type Team,
} from "../../../core/schema.ts"
import { plural } from "../../../core/util.ts"
import { useServices, useSize, useTheme, useWorkspace } from "../../context.tsx"
import { useCommands, type Command } from "../../keys.tsx"
import { Prompt } from "../../kit/dialog.tsx"
import { categorySeg, statusSeg } from "../../kit/glyphs.ts"
import { Line, type Segs } from "../../kit/line.tsx"
import { Aside, Page, Stop } from "../../kit/page.tsx"
import { Picker } from "../../kit/picker.tsx"
import { headingSegs } from "../../kit/screen.tsx"
import { HuePicker } from "../../overlays/hue-picker.tsx"
import { rowSegs, switchSegs, type Hints } from "./rows.tsx"

const SCALES: Record<EstimateScale, string> = {
  none: "No estimates",
  linear: "Linear",
  fibonacci: "Fibonacci",
  exponential: "Doubling",
  shirt: "Shirt sizes",
}
const scaleSteps = (scale: EstimateScale) =>
  estimateOptions(scale)
    .map((step) => step.name)
    .join("  ")

const NAME_WIDTH = 14

export function TeamPage({ team, onClose }: { team: Team; onClose: () => void }) {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const id = `settings.team.${team.id}`
  const statuses = teamStatuses(ws, team.id)
  const change = (patch: Parameters<typeof updateTeam>[2]) => ui.perform(() => updateTeam(ws, team.id, patch))
  const ask = (title: string, initial: string, onSubmit: (text: string) => boolean) =>
    ui.open(<Prompt title={title} initial={initial} onSubmit={onSubmit} />)

  const addTo = (category: StatusCategory) =>
    ask(`New status of the type ${CATEGORY_NAMES[category]}`, "", (name) => {
      const [, , hue] = DEFAULT_STATUSES.find(([, type]) => type === category)!
      return ui.perform(() => createStatus(ws, team.id, name, category, hue))
    })
  const addStatus = () => {
    // The page keeps its cursor here. Moving it does not draw this component again, so read it when it is needed.
    const stop = ui.memory.get(`${id}.stop`)
    ui.open(
      <Picker
        title="What type is the new status?"
        items={STATUS_CATEGORIES.map((category) => ({
          id: category,
          name: CATEGORY_NAMES[category],
          icon: [categorySeg(theme, category, DEFAULT_STATUSES.find(([, type]) => type === category)![2])],
        }))}
        checked={statuses.filter((status) => status.id === stop).map((status) => status.category)}
        onPick={(category) => addTo(category as StatusCategory)}
      />,
    )
  }
  useCommands(
    [
      { id: "team.close", title: "All teams", keys: ["escape"], group: "Settings", hint: "teams", run: onClose },
      {
        id: "team.add-status",
        title: "New status",
        keys: ["c"],
        group: "Settings",
        hint: "new status",
        run: addStatus,
      },
    ],
    { priority: 1 },
  )

  const toggleCycles = () =>
    ui.perform(() =>
      ws.transact(`Turned cycles ${team.cycles ? "off" : "on"} for ${team.name}`, () => {
        updateTeam(ws, team.id, { cycles: !team.cycles })
        maintainCycles(ws, ws.now())
      }),
    )
  const newest = ws.where("issues", "teamId", team.id).reduce((max, issue) => Math.max(max, issue.number), 0)
  const settings: SettingProps[] = [
    {
      id: "name",
      name: "Name",
      value: [{ text: team.name }],
      hint: "rename",
      title: "Rename the team",
      run: () => ask(`Rename ${team.name}`, team.name, (name) => change({ name })),
    },
    {
      id: "key",
      name: "Key",
      value: [
        { text: team.key },
        {
          text: newest
            ? `   ${team.key}-${newest} and all others change with it`
            : "   The start of the keys of its issues",
          fg: theme.faint,
          grow: true,
        },
      ],
      hint: "change",
      title: "Change the key of the team",
      run: () => ask(`New key for ${team.key}. Existing issues change with it`, team.key, (key) => change({ key })),
    },
    {
      id: "description",
      name: "Description",
      value: [{ text: team.description || "None", fg: team.description ? theme.text : theme.faint, grow: true }],
      hint: "edit",
      title: "Edit the description of the team",
      run: () => ask(`Description of ${team.name}`, team.description, (description) => change({ description })),
    },
    {
      id: "color",
      name: "Color",
      value: [
        { text: "███", fg: theme.hues[team.hue] },
        { text: ` ${team.hue[0]!.toUpperCase()}${team.hue.slice(1)}` },
      ],
      hint: "change",
      title: "Change the color of the team",
      run: () =>
        ui.open(<HuePicker title={`Color of ${team.name}`} current={team.hue} onPick={(hue) => change({ hue })} />),
    },
  ]
  const work: SettingProps[] = [
    {
      id: "estimates",
      name: "Estimates",
      value: [
        { text: SCALES[team.estimates], width: 14 },
        { text: scaleSteps(team.estimates), fg: theme.faint, grow: true },
      ],
      hint: "change",
      title: "Choose how the team estimates",
      run: () =>
        ui.open(
          <Picker
            title={`Estimates of ${team.name}`}
            items={(Object.keys(SCALES) as EstimateScale[]).map((scale) => ({
              id: scale,
              name: SCALES[scale],
              aside: [{ text: scaleSteps(scale), fg: theme.faint }],
            }))}
            checked={[team.estimates]}
            onPick={(scale) => change({ estimates: scale as EstimateScale })}
          />,
        ),
    },
    {
      id: "triage",
      name: "Triage",
      value: [
        ...switchSegs(theme, team.triage),
        { text: "New reports wait to be accepted", fg: theme.faint, grow: true },
      ],
      hint: "switch",
      title: team.triage ? "Turn triage off" : "Turn triage on",
      run: () =>
        ui.perform(() =>
          ws.transact(`Turned triage ${team.triage ? "off" : "on"} for ${team.name}`, () =>
            updateTeam(ws, team.id, { triage: !team.triage }),
          ),
        ),
    },
    {
      id: "cycles",
      name: "Cycles",
      value: [
        ...switchSegs(theme, team.cycles),
        { text: "Work in periods of the same length", fg: theme.faint, grow: true },
      ],
      hint: "switch",
      title: team.cycles ? "Turn cycles off" : "Turn cycles on",
      run: toggleCycles,
    },
    ...(team.cycles
      ? [
          {
            id: "length",
            name: "Cycle length",
            value: [
              { text: plural(team.cycleWeeks, "week"), width: 9 },
              { text: "Planned cycles keep their dates", fg: theme.faint, grow: true },
            ],
            hint: "change",
            title: "Change the length of cycles",
            run: () =>
              ui.open(
                <Picker
                  title={`Cycle length of ${team.name}`}
                  items={[1, 2, 3, 4, 5, 6].map((weeks) => ({ id: String(weeks), name: plural(weeks, "week") }))}
                  checked={[String(team.cycleWeeks)]}
                  onPick={(weeks) => change({ cycleWeeks: Number(weeks) })}
                />,
              ),
          },
        ]
      : []),
  ]
  return (
    <Page id={id} start="name">
      <Aside>
        <Heading name={team.name} note="esc goes back to all teams" />
      </Aside>
      {settings.map((setting) => (
        <Setting key={setting.id} {...setting} />
      ))}
      <Aside>
        <Heading spaced name="How the team works" />
      </Aside>
      {work.map((setting) => (
        <Setting key={setting.id} {...setting} />
      ))}
      <Aside>
        <Heading spaced name="Statuses" note="Automation uses the first one of a type" />
      </Aside>
      {statuses.map((status, i) => (
        <StatusRow key={status.id} status={status} first={statuses[i - 1]?.category !== status.category} />
      ))}
    </Page>
  )
}

function Heading({ name, note, spaced }: { name: string; note?: string; spaced?: boolean }) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <>
      {spaced && <Line width={width} segs={[]} />}
      <Line width={width} segs={headingSegs(theme, name, note)} />
    </>
  )
}

interface SettingProps {
  id: string
  name: string
  value: Segs
  /** The word for enter in the row and the status bar. */
  hint: string
  title: string
  run: () => void
}

function Setting({ id, name, value, hint, title, run }: SettingProps) {
  return (
    <SettingStop
      id={id}
      name={name}
      value={value}
      hints={[["enter", hint]]}
      commands={[{ id: "setting.change", title, keys: ["return"], group: "Settings", hint, run }]}
    />
  )
}

function StatusRow({ status, first }: { status: Status; first: boolean }) {
  const { ws, ui } = useServices()
  const theme = useTheme()
  const issues = ws.where("issues", "statusId", status.id).filter(isLive).length
  const command = (id: string, title: string, keys: string[], run: () => void, hint?: string): Command => ({
    id: `status.${id}`,
    title,
    keys,
    group: "Statuses",
    hint,
    run,
  })
  const rename = () =>
    ui.open(
      <Prompt
        title={`Rename ${status.name}`}
        initial={status.name}
        onSubmit={(name) => ui.perform(() => updateStatus(ws, status.id, { name }))}
      />,
    )
  const recolor = () =>
    ui.open(
      <HuePicker
        title={`Color of ${status.name}`}
        current={status.hue}
        onPick={(hue) => ui.perform(() => updateStatus(ws, status.id, { hue }))}
      />,
    )
  const move = (by: 1 | -1) => ui.perform(() => reorderStatus(ws, status.id, by))
  return (
    <SettingStop
      id={status.id}
      name={first ? CATEGORY_NAMES[status.category] : ""}
      quiet
      value={[
        statusSeg(ws, theme, status),
        { text: ` ${status.name}`, width: 24 },
        { text: issues ? plural(issues, "issue") : "no issues", fg: theme.faint },
      ]}
      hints={[
        ["enter", "rename"],
        ["o", "color"],
        ["alt+↑↓", "move"],
        ["del", "delete"],
      ]}
      commands={[
        command("rename", "Rename the status", ["return", "r"], rename, "rename"),
        command("color", "Change the color of the status", ["o"], recolor, "color"),
        command("up", "Move the status up", ["alt+up"], () => move(-1)),
        command("down", "Move the status down", ["alt+down"], () => move(1)),
        command(
          "delete",
          "Delete the status",
          ["delete"],
          () => ui.perform(() => deleteStatus(ws, status.id)),
          "delete",
        ),
      ]}
    />
  )
}

interface SettingStopProps {
  id: string
  name: string
  value: Segs
  hints: Hints
  quiet?: boolean
  commands: Command[]
}

function SettingStop({ id, name, value, hints, quiet, commands }: SettingStopProps) {
  const theme = useTheme()
  const { width } = useSize()
  return (
    <Stop id={id} commands={commands}>
      {(on) => (
        <Line
          width={width}
          bg={on ? theme.cursor : undefined}
          onDoubleClick={commands[0]!.run}
          segs={rowSegs(theme, { name, value, hints, quiet }, on, NAME_WIDTH)}
        />
      )}
    </Stop>
  )
}
