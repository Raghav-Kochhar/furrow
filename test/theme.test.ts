// Every theme has to be readable, also for people who cannot tell red from green.

import { describe, expect, test } from "bun:test"
import { contrast } from "../src/tui/theme/color.ts"
import { THEME_IDS, themeById } from "../src/tui/theme/themes.ts"

type Rgb = [number, number, number]

const linear = (hex: string): Rgb => {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  return channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as Rgb
}
const apply = (matrix: number[][], rgb: Rgb) =>
  matrix.map((row) => row.reduce((sum, factor, i) => sum + factor * Math.max(0, rgb[i]!), 0)) as Rgb

/** Position in OKLab, where distance follows how different two colors look. */
function lab(rgb: Rgb): Rgb {
  const cones = apply(
    [
      [0.4122214708, 0.5363325363, 0.0514459929],
      [0.2119034982, 0.6806995451, 0.1073969566],
      [0.0883024619, 0.2817188376, 0.6299787005],
    ],
    rgb,
  ).map(Math.cbrt) as Rgb
  return [
    0.2104542553 * cones[0] + 0.793617785 * cones[1] - 0.0040720468 * cones[2],
    1.9779984951 * cones[0] - 2.428592205 * cones[1] + 0.4505937099 * cones[2],
    0.0259040371 * cones[0] + 0.7827717662 * cones[1] - 0.808675766 * cones[2],
  ]
}

// How the two common kinds of color blindness see a color (Machado, Oliveira and Fernandes, 2009, full severity).
const VISION: Record<string, number[][]> = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
}

const difference = (a: string, b: string, vision: string) => {
  const [p, q] = [a, b].map((hex) => lab(apply(VISION[vision]!, linear(hex)))) as [Rgb, Rgb]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100
}

describe.each(THEME_IDS)("theme %s", (id) => {
  const theme = themeById(id)

  test("text is readable on every surface", () => {
    const surfaces = {
      bg: theme.bg,
      side: theme.side,
      raised: theme.raised,
      cursor: theme.cursor,
      marked: theme.marked,
      hover: theme.hover,
    }
    const inks: [string, string, number][] = [
      ["text", theme.text, 7],
      ["soft", theme.soft, 4.5],
      ["faint", theme.faint, 3],
      ["accent", theme.accent, 4.5],
      ...Object.entries(theme.hues).map(([name, color]): [string, string, number] => [name, color, 4.5]),
    ]
    const weak = inks.flatMap(([ink, color, least]) =>
      Object.entries(surfaces)
        .filter(([, surface]) => contrast(color, surface) < least)
        .map(([name, surface]) => `${ink} on ${name}: ${contrast(color, surface).toFixed(2)}`),
    )
    expect(weak).toEqual([])
    expect(contrast(theme.onAccent, theme.accent)).toBeGreaterThanOrEqual(4.5)
  })

  test("neighboring chart colors stay apart, also for color-blind readers", () => {
    const pairs = theme.series.slice(1).map((color, i) => [theme.series[i]!, color] as const)
    for (const [a, b] of pairs) {
      expect(difference(a, b, "normal")).toBeGreaterThanOrEqual(15)
      expect(Math.min(difference(a, b, "protan"), difference(a, b, "deutan"))).toBeGreaterThanOrEqual(6)
    }
  })

  test("the ramp for amounts rises in even, visible steps", () => {
    const lightness = theme.ramp.map((color) => lab(linear(color))[0])
    const direction = theme.mode === "dark" ? 1 : -1
    const steps = lightness.slice(1).map((value, i) => (value - lightness[i]!) * direction)
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0.05)
    expect(contrast(theme.ramp[0]!, theme.bg)).toBeGreaterThanOrEqual(2)
  })
})
