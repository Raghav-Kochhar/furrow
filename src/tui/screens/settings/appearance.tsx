import { useEffect, useState } from "react"
import { useServices, useSize, useTheme, useUi, useWorkspace } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import type { Cursor } from "../../kit/cursor.ts"
import { categorySeg, healthSegs, prioritySegs, progressSegs } from "../../kit/glyphs.ts"
import { Line, type Segs } from "../../kit/line.tsx"
import { headingSegs } from "../../kit/screen.tsx"
import { CATEGORY_NAMES, PRIORITIES } from "../../../core/model.ts"
import { HUES } from "../../../core/schema.ts"
import { THEME_IDS, themeById, type Theme } from "../../theme/themes.ts"
import { RowList, roomy, switchSegs, useRows, type Row } from "./rows.tsx"

type Choice = { theme: string } | { toggle: "motion" | "sidebar" }

/** A small piece of the theme itself: its text and colors on its own surface. */
function swatch(theme: Theme): Segs {
  const { bg, hues } = theme
  return [
    { text: " Aa ", fg: theme.text, bg, bold: true },
    ...[theme.accent, hues.moss, hues.sky, hues.plum, hues.clay].map((fg) => ({ text: "■", fg, bg })),
    { text: " ", bg },
  ]
}

export function Appearance() {
  const ws = useWorkspace()
  const { ui } = useServices()
  const theme = useTheme()
  const { height } = useSize()
  const motion = useUi((state) => state.motion)
  const sidebar = useUi((state) => state.sidebar)
  const saved = () => themeById(ws.setting("theme", "")).id
  const chosen = saved()

  const themes = THEME_IDS.map(themeById)
  const themeRows = (mode: Theme["mode"]): Row<Choice>[] =>
    themes
      .filter((entry) => entry.mode === mode)
      .map((entry) => ({
        kind: "item",
        id: entry.id,
        data: { theme: entry.id },
        icon: swatch(entry),
        name: entry.name,
        value: [
          { text: entry.id === chosen ? "✓ " : "  ", fg: theme.accent, bold: true },
          { text: entry.note, fg: theme.soft, grow: true },
        ],
        hints: entry.id === chosen ? [] : [["enter", "keep"]],
      }))
  const list: Row<Choice>[] = [
    { kind: "heading", name: "Dark themes" },
    ...themeRows("dark"),
    { kind: "heading", name: "Light themes" },
    ...themeRows("light"),
    { kind: "heading", name: "Behavior" },
    {
      kind: "item",
      id: "motion",
      data: { toggle: "motion" },
      name: "Motion",
      value: [
        ...switchSegs(theme, motion),
        { text: "Small animations when things change", fg: theme.soft, grow: true },
      ],
      hints: [["enter", "switch"]],
    },
    {
      kind: "item",
      id: "sidebar",
      data: { toggle: "sidebar" },
      name: "Sidebar",
      value: [...switchSegs(theme, sidebar), { text: "The list of places on the left", fg: theme.soft, grow: true }],
      hints: [["enter", "switch"]],
    },
  ]
  const rows = roomy(list, height - SAMPLE_HEIGHT - 1)
  const state = useRows(rows, useState<Cursor>({ id: chosen, order: [] }))
  const choice = state.data
  const shown = choice && "theme" in choice ? choice.theme : chosen
  useEffect(() => ui.previewTheme(shown), [shown])
  // Leaving without choosing brings back the theme that is kept.
  useEffect(() => () => ui.previewTheme(saved()), [])

  const toggleMotion = () => ui.setMotion(!motion)
  const toggleSidebar = () => ui.toggleSidebar()
  const apply = () => {
    if (!choice) return
    if ("toggle" in choice) return choice.toggle === "motion" ? toggleMotion() : toggleSidebar()
    ui.setTheme(choice.theme)
    ui.toast(`The theme is now ${themeById(choice.theme).name}`)
  }
  useCommands(
    [
      {
        id: "appearance.apply",
        title: choice && "theme" in choice ? "Keep this theme" : "Switch on or off",
        keys: ["return"],
        group: "Settings",
        hint: choice && "theme" in choice ? "keep" : "switch",
        run: apply,
      },
      {
        id: "appearance.motion",
        title: motion ? "Turn motion off" : "Turn motion on",
        keys: ["m"],
        group: "Settings",
        hint: "motion",
        run: toggleMotion,
      },
    ],
    { priority: 1 },
  )
  const sampleRows = Math.max(0, Math.min(SAMPLE_HEIGHT + 1, height - rows.length))
  return (
    <>
      <RowList rows={rows} state={state} height={Math.min(rows.length, height)} onOpen={apply} />
      <box flexDirection="column" height={sampleRows} overflow="hidden">
        <Sample />
      </box>
    </>
  )
}

const SAMPLE_HEIGHT = 6

function Sample() {
  const theme = useTheme()
  const { width } = useSize()
  const row = (name: string, segs: Segs): Segs => [{ text: "   " }, { text: name, width: 12, fg: theme.faint }, ...segs]
  const statuses = (
    [
      ["triage", "amber"],
      ["backlog", "stone"],
      ["unstarted", "sky"],
      ["started", "wheat"],
      ["completed", "moss"],
      ["canceled", "stone"],
    ] as const
  ).flatMap(([category, hue]): Segs => [
    { ...categorySeg(theme, category, hue), drop: category === "canceled" ? 1 : 0 },
    { text: ` ${CATEGORY_NAMES[category]}  `, fg: theme.soft, drop: category === "canceled" ? 1 : 0 },
  ])
  const lines: Segs[] = [
    [],
    [{ text: " " }, ...headingSegs(theme, "Sample")],
    row("Text", [
      { text: "Main text  " },
      { text: "Bold  ", bold: true },
      { text: "Secondary  ", fg: theme.soft },
      { text: "Hint  ", fg: theme.faint },
      { text: "Accent  ", fg: theme.accent },
      { text: " Row with the cursor ", bg: theme.cursor, drop: 1 },
    ]),
    row("Statuses", statuses),
    row(
      "Priorities",
      PRIORITIES.flatMap(({ value }) => [...prioritySegs(theme, value), { text: "  " }]),
    ),
    row("Progress", [
      ...progressSegs(theme, { total: 20, started: 4, done: 11, issues: 20 }, 20),
      { text: "  55%  ", fg: theme.soft },
      ...(["on_track", "at_risk", "off_track"] as const).flatMap((health) => [
        ...healthSegs(theme, health),
        { text: "  " },
      ]),
    ]),
    row(
      "Colors",
      HUES.map((hue) => ({ text: " Ab ", fg: theme.hues[hue], bg: theme.tints[hue] })),
    ),
  ]
  return lines.map((segs, i) => <Line key={i} width={width} segs={segs} />)
}
