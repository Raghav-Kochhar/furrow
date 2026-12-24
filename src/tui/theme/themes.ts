import type { Hue } from "../../core/schema.ts"
import { contrast, mix, oklch } from "./color.ts"

export interface Theme {
  id: string
  name: string
  /** One line for the theme picker. */
  note: string
  mode: "dark" | "light"

  /** The main surface. */
  bg: string
  /** Sidebar, header and status bar. */
  side: string
  /** Dialogs and popovers. */
  raised: string
  /** Text fields and wells. */
  well: string
  /** The row under the mouse. */
  hover: string
  /** The row that has the keyboard cursor. */
  cursor: string
  /** Rows picked with x. */
  marked: string
  /** Hairlines between areas. */
  line: string
  /** Borders of dialogs and cards. */
  edge: string

  text: string
  /** Secondary text. */
  soft: string
  /** Hints and inactive text. */
  faint: string

  accent: string
  /** Text on an accent background. */
  onAccent: string

  ok: string
  warn: string
  danger: string

  hues: Record<Hue, string>
  /** Backgrounds for small chips in each hue. */
  tints: Record<Hue, string>
  /** Chart colors for separate series, in a fixed order that stays distinct for color-blind readers. */
  series: string[]
  /** Chart color for amounts, faint to strong. */
  ramp: string[]
}

const HUE_ANGLES: Record<Exclude<Hue, "stone">, number> = {
  clay: 32,
  amber: 58,
  wheat: 88,
  moss: 128,
  teal: 185,
  sky: 236,
  iris: 283,
  plum: 322,
  rose: 2,
}

interface Seed {
  id: string
  name: string
  note: string
  mode: Theme["mode"]
  bg: string
  text: string
  accent: string
  /** Lightness and strength of the ten named hues. */
  hue: [lightness: number, chroma: number]
}

function buildTheme(seed: Seed): Theme {
  const { bg, text, accent, mode } = seed
  const dark = mode === "dark"
  const [L, C] = seed.hue
  const hues = {
    ...Object.fromEntries(Object.entries(HUE_ANGLES).map(([name, angle]) => [name, oklch(L, C, angle)])),
    stone: mix(bg, text, dark ? 0.67 : 0.72),
  } as Record<Hue, string>
  // Chart fills sit in a narrower lightness band than text. The steps alternate so that neighbors stay apart
  // for readers who cannot tell the hues from each other. test/theme.test.ts checks the result.
  const [low, high] = dark ? [0.56, 0.69] : [0.5, 0.61]
  const tints = Object.fromEntries(
    Object.entries(hues).map(([name, color]) => [name, mix(bg, color, dark ? 0.24 : 0.16)]),
  ) as Record<Hue, string>
  const series = [
    oklch(high, 0.13, HUE_ANGLES.amber),
    oklch(low, 0.13, HUE_ANGLES.sky),
    oklch(high, 0.13, HUE_ANGLES.moss),
    oklch(low, 0.15, HUE_ANGLES.plum),
    oklch(high, 0.12, HUE_ANGLES.teal),
    oklch(low, 0.15, HUE_ANGLES.clay),
  ]
  // The weakest step of the ramp still has to stand out from the surface.
  let faintest = accent
  for (let t = 0.99; contrast(mix(bg, accent, t), bg) >= 2.02; t -= 0.01) faintest = mix(bg, accent, t)
  return {
    ...seed,
    side: dark ? mix(bg, "#000000", 0.22) : mix(bg, text, 0.045),
    raised: dark ? mix(bg, text, 0.055) : mix(bg, "#ffffff", 0.6),
    well: dark ? mix(bg, "#000000", 0.3) : mix(bg, text, 0.05),
    hover: mix(bg, text, 0.05),
    cursor: mix(bg, accent, dark ? 0.17 : 0.12),
    marked: mix(bg, accent, dark ? 0.09 : 0.06),
    line: mix(bg, text, dark ? 0.15 : 0.16),
    edge: mix(bg, text, dark ? 0.27 : 0.3),
    soft: mix(bg, text, dark ? 0.72 : 0.76),
    faint: mix(bg, text, dark ? 0.52 : 0.6),
    onAccent: contrast(accent, bg) >= contrast(accent, text) ? bg : text,
    ok: hues.moss,
    warn: hues.amber,
    danger: hues.clay,
    hues,
    tints,
    series,
    ramp: [0, 0.25, 0.5, 0.75, 1].map((t) => mix(faintest, accent, t)),
  }
}

const SEEDS: Seed[] = [
  {
    id: "loam",
    name: "Loam",
    note: "Warm dark soil and wheat",
    mode: "dark",
    bg: "#181411",
    text: "#efe6d8",
    accent: "#e3a741",
    hue: [0.74, 0.115],
  },
  {
    id: "estuary",
    name: "Estuary",
    note: "Deep water and coral",
    mode: "dark",
    bg: "#0e181d",
    text: "#deeaec",
    accent: "#f58f6c",
    hue: [0.75, 0.11],
  },
  {
    id: "juniper",
    name: "Juniper",
    note: "Evergreen and new leaf",
    mode: "dark",
    bg: "#111812",
    text: "#e3ebdf",
    accent: "#b9cf63",
    hue: [0.75, 0.11],
  },
  {
    id: "dusk",
    name: "Dusk",
    note: "Plum sky and apricot",
    mode: "dark",
    bg: "#1b151f",
    text: "#ede4ef",
    accent: "#f0a183",
    hue: [0.76, 0.105],
  },
  {
    id: "graphite",
    name: "Graphite",
    note: "Quiet gray with a cool accent",
    mode: "dark",
    bg: "#171718",
    text: "#e7e7e5",
    accent: "#9cc3d5",
    hue: [0.75, 0.085],
  },
  {
    id: "beacon",
    name: "Beacon",
    note: "High contrast on black",
    mode: "dark",
    bg: "#000000",
    text: "#ffffff",
    accent: "#ffd034",
    hue: [0.82, 0.15],
  },
  {
    id: "parchment",
    name: "Parchment",
    note: "Cream paper and rust",
    mode: "light",
    bg: "#f8f2e6",
    text: "#2b2319",
    accent: "#964215",
    hue: [0.47, 0.12],
  },
  {
    id: "frost",
    name: "Frost",
    note: "Cool daylight and deep teal",
    mode: "light",
    bg: "#f3f7f8",
    text: "#1b272c",
    accent: "#0b666a",
    hue: [0.47, 0.12],
  },
]

const built = new Map<string, Theme>()

/** The ids of all themes, in menu order. The first one is the default. */
export const THEME_IDS = SEEDS.map((seed) => seed.id)

/** A theme by id, or the default theme when the id is unknown. Each theme is computed on first use. */
export function themeById(id: string): Theme {
  const seed = SEEDS.find((entry) => entry.id === id) ?? SEEDS[0]!
  let theme = built.get(seed.id)
  if (!theme) built.set(seed.id, (theme = buildTheme(seed)))
  return theme
}
