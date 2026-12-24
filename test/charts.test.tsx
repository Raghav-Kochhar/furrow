import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import type { CycleBurnup, ProjectBurnup } from "../src/core/insights.ts"
import { addDays } from "../src/core/util.ts"
import { BarChart } from "../src/tui/charts/bar-chart.tsx"
import { BurnChart, burnPlot } from "../src/tui/charts/burn-chart.tsx"
import { ColumnChart, columnLayout } from "../src/tui/charts/column-chart.tsx"
import { HeatMap, heatLevel } from "../src/tui/charts/heat-map.tsx"
import { Histogram, binDays } from "../src/tui/charts/histogram.tsx"
import {
  Dots,
  Plot,
  barSegs,
  fitLabels,
  formatValue,
  niceScale,
  sparkline,
  spreadRows,
} from "../src/tui/charts/plot.ts"
import { Tile } from "../src/tui/charts/tile.tsx"
import type { Painter } from "../src/tui/kit/canvas.tsx"
import { themeById } from "../src/tui/theme/themes.ts"
import { openApp, type Harness } from "../tools/harness.tsx"

const ink = { color: "#ffffff", rank: 1 }
const drawn = (dots: Dots) => {
  const plot = new Plot(dots.columns, dots.rows, 1)
  plot.overlay(dots)
  return plot.lines()
}

describe("numbers", () => {
  test("values stay short at every size", () => {
    expect([0, 0.5, 2.25, 44, 999, 1234, 3e6, 7.5e12].map(formatValue)).toEqual([
      "0",
      "0.5",
      "2.3",
      "44",
      "999",
      "1.2K",
      "3M",
      "7.5T",
    ])
  })

  test("an axis uses round steps and wastes little room", () => {
    expect(niceScale(44, 9)).toEqual({ top: 45, ticks: [0, 15, 30, 45] })
    expect(niceScale(44, 4)).toEqual({ top: 50, ticks: [0, 50] })
    expect(niceScale(3, 12)).toEqual({ top: 3, ticks: [0, 1, 2, 3] })
    expect(niceScale(0, 6)).toEqual({ top: 1, ticks: [0, 1] })
    for (const max of [1, 7, 99, 101, 1e6 + 1, 3.3e12]) {
      const { top, ticks } = niceScale(max, 12)
      expect(top).toBeGreaterThanOrEqual(max)
      expect(ticks.at(-1)).toBe(top)
    }
  })
})

describe("blocks", () => {
  const text = (value: number, max: number, width: number) =>
    barSegs([{ value, color: "a" }], max, width)
      .map((seg) => seg.text)
      .join("")

  test("a bar is exact to an eighth of a cell", () => {
    expect(text(5, 10, 5)).toBe("██▌")
    expect(text(10, 10, 5)).toBe("█████")
    expect(text(1, 40, 5)).toBe("▏")
    expect(text(0, 10, 5)).toBe("")
    expect(text(1, 1e12, 5)).toBe("▏")
  })

  test("two parts that meet inside a cell share it", () => {
    const parts = [
      { value: 3, color: "a" },
      { value: 0, color: "zero" },
      { value: 5, color: "b" },
    ]
    expect(barSegs(parts, 8, 4)).toEqual([
      { text: "█", fg: "a" },
      { text: "▌", fg: "a", bg: "b" },
      { text: "██", fg: "b" },
    ])
  })

  test("a column fills from the bottom in eighths, and the one in front covers the one behind", () => {
    const plot = new Plot(3, 2, 16)
    plot.column(0, 1, 12, "back")
    plot.column(0, 1, 5, "front")
    plot.column(1, 1, 0.1, "front")
    expect(plot.lines()).toEqual(["▄  ", "▅▁ "])
  })

  test("an area has its line at the bottom or the top of a cell, and keeps what is behind it", () => {
    const plot = new Plot(3, 2, 16)
    plot.column(1, 1, 16, "back")
    plot.wash(0, 8, "line", "area", 1)
    plot.wash(1, 11, "line", "area", 1)
    plot.wash(2, 0, "line", "area", 1)
    expect(plot.lines()).toEqual([" ▂ ", "▆█ "])
    const drawn: unknown[] = []
    plot.paint({ text: (...args: unknown[]) => drawn.push(args) } as unknown as Painter, 0, 0)
    expect(drawn).toContainEqual([1, 0, "▂", "line", { bg: "back" }])
    expect(drawn).toContainEqual([0, 1, "▆", "area", { bg: "line" }])
  })

  test("a sparkline scales to its largest value", () => {
    expect(sparkline([0, 1, 4, 8])).toBe("▁▁▄█")
    expect(sparkline([0, 0])).toBe("▁▁")
  })
})

describe("Braille lines", () => {
  test("a slope uses single dots", () => {
    const dots = new Dots(2, 1)
    dots.line(
      [
        [0, 3],
        [3, 0],
      ],
      ink,
    )
    expect(drawn(dots)).toEqual(["⡠⠊"])
  })

  test("a steep step stays connected", () => {
    const dots = new Dots(1, 2)
    dots.line(
      [
        [0, 7],
        [1, 0],
      ],
      ink,
    )
    expect(drawn(dots)).toEqual(["⢸", "⡇"])
  })

  test("the more important line wins a shared cell in either order", () => {
    const important = { color: "#00ff00", rank: 2 }
    for (const order of [
      [ink, important],
      [important, ink],
    ]) {
      const dots = new Dots(1, 1)
      for (const which of order) dots.dot(which === important ? 0 : 1, 0, which)
      expect([...dots.entries()].map(({ char, color }) => [char, color])).toEqual([["⠁", "#00ff00"]])
    }
  })

  test("dots outside the grid are ignored", () => {
    const dots = new Dots(1, 1)
    for (const [x, y] of [
      [-1, 0],
      [2, 0],
      [0, 4],
      [0, -1],
    ] as const)
      dots.dot(x, y, ink)
    expect([...dots.entries()]).toEqual([])
  })
})

describe("labels", () => {
  const labels = ["Mon 1", "Tue 2", "Wed 3", "Thu 4"].map((text, i) => ({ x: i * 4, text }))

  test("labels keep an even distance and make way for the pinned one", () => {
    expect(fitLabels(labels, 20).map((label) => label.text)).toEqual(["Mon 1", "Wed 3"])
    expect(fitLabels(labels, 20, { x: 9, text: "today" })).toEqual([
      { x: 0, text: "Mon 1" },
      { x: 9, text: "today" },
    ])
  })

  test("a label at the right end moves inside", () => {
    expect(fitLabels([], 10, { x: 9, text: "today" })).toEqual([{ x: 5, text: "today" }])
  })

  test("labels that want the same row spread out", () => {
    expect(spreadRows([0, 0, 3], 5)).toEqual([0, 1, 3])
    expect(spreadRows([4, 4, 4], 5)).toEqual([2, 3, 4])
  })
})

describe("bins and layout", () => {
  test("a few very long durations share the last bin", () => {
    const usual = Array.from({ length: 40 }, (_, i) => 1 + (i % 4))
    const bins = binDays([...usual, 200], 20)
    expect(bins.open).toBe(true)
    expect(bins.counts.length).toBeLessThanOrEqual(20)
    expect(bins.counts.reduce((a, b) => a + b, 0)).toBe(41)
    expect(bins.counts.at(-1)).toBeGreaterThan(0)
  })

  test("columns that do not fit drop out", () => {
    expect(columnLayout(14, 2, 60)).toEqual({ shown: 14, group: 4, column: 1 })
    expect(columnLayout(14, 2, 30).shown).toBe(10)
  })

  test("any activity is visible in the heat map", () => {
    expect([0, 1, 50, 100].map((count) => heatLevel(count, 100, 5))).toEqual([0, 1, 3, 5])
  })
})

const START = "2026-12-14"
const cycleData = (done: (number | null)[], scope: number, projected: number | null = null): CycleBurnup => ({
  days: done.map((_, i) => addDays(START, i)),
  scope: done.map((value) => (value === null ? null : scope)),
  started: done.map((value) => (value === null ? null : Math.min(scope, value * 2))),
  done,
  target: done.map((_, i) => (done.length < 2 ? scope : (scope * i) / (done.length - 1))),
  projected,
})
const projectData = (count: number, value: number): ProjectBurnup => {
  const { days, ...rest } = cycleData(
    Array.from({ length: count }, () => value),
    value * 2,
  )
  return { ...rest, weeks: days.map((_, i) => addDays(START, i * 7)) }
}

test("the burn chart draws the areas, the scope and the projection", () => {
  const plot = burnPlot(cycleData([0, 4, null, null], 8, 8), themeById("loam"), 8, 4, 8)
  expect(plot.lines()).toEqual(["⠉⠉⠉   ⠄⠈", "  █⡀⠐⠂  ", " █▆⠄    ", "▂▆⠁     "])
})

const charts: Record<string, (size: { width: number; height: number; table: boolean }) => ReactNode> = {
  "burn of a cycle": (size) => <BurnChart {...size} data={cycleData([0, 3, 9, null, null, null], 21, 18)} />,
  "burn before the start": (size) => <BurnChart {...size} data={cycleData([null, null, null], 0)} />,
  "burn of one day": (size) => <BurnChart {...size} data={cycleData([2], 5)} />,
  "burn with zeros": (size) => <BurnChart {...size} data={cycleData([0, 0, 0, null], 0, 0)} />,
  "burn of a huge project": (size) => <BurnChart {...size} data={projectData(40, 4e11)} />,
  "columns without points": (size) => (
    <ColumnChart {...size} noun="Week" series={[{ name: "Done", color: "#ffffff" }]} points={[]} />
  ),
  "columns with one point": (size) => (
    <ColumnChart
      {...size}
      noun="Week"
      average={0}
      series={[{ name: "Done", color: "#ffffff" }]}
      points={[{ label: "now", title: "This week", values: [0] }]}
    />
  ),
  "many large columns": (size) => (
    <ColumnChart
      {...size}
      noun="Week"
      average={6e8}
      series={[
        { name: "Created", color: "#888888" },
        { name: "Finished", color: "#ffffff" },
      ]}
      points={Array.from({ length: 60 }, (_, i) => ({
        label: `w${i}`,
        title: `Week ${i}`,
        values: [i * 1e7, 9e8],
      }))}
    />
  ),
  "no bars": (size) => <BarChart {...size} noun="Person" series={[{ name: "Open", color: "#ffffff" }]} bars={[]} />,
  "bars from zero to huge": (size) => (
    <BarChart
      {...size}
      noun="Person"
      series={[
        { name: "Done", color: "#ffffff" },
        { name: "Open", color: "#888888" },
      ]}
      bars={[0, 1, 5e12].map((value) => ({
        key: String(value),
        name: `Somebody with a rather long name ${value}`,
        total: value,
        values: [value, 0],
        note: { text: "3 overdue" },
      }))}
    />
  ),
  "no durations": (size) => <Histogram {...size} days={[]} />,
  "one duration of zero": (size) => <Histogram {...size} days={[0]} />,
  "very long durations": (size) => <Histogram {...size} days={[1, 50_000, 90_000]} />,
  "heat map without days": (size) => <HeatMap {...size} days={[]} today={START} />,
  "quiet heat map": (size) => (
    <HeatMap
      {...size}
      today={addDays(START, 3)}
      days={Array.from({ length: 7 }, (_, i) => ({ date: addDays(START, i), count: 0 }))}
    />
  ),
  "busy heat map": (size) => (
    <HeatMap
      {...size}
      today={addDays(START, 363)}
      days={Array.from({ length: 364 }, (_, i) => ({ date: addDays(START, i), count: i * 1e6 }))}
    />
  ),
  tile: ({ width }) => (
    <Tile
      width={width}
      active={false}
      tile={{ label: "Overdue", value: 1e9, change: -2e8, moreIsBetter: false, trend: [0, 1e9] }}
    />
  ),
}

describe("on screen", () => {
  let app: Harness
  beforeAll(async () => {
    app = await openApp({ width: 140, height: 40 })
  })
  afterAll(() => app.close())

  /** Shows a chart alone on an empty screen, away from the edges. */
  const show = async (chart: ReactNode) => {
    await app.run(() => {
      for (const overlay of app.ui.get().overlays) app.ui.close(overlay.id)
    })
    await app.run(() =>
      app.ui.open(
        <box width={140} height={40} backgroundColor="#000000" paddingLeft={4} paddingTop={3}>
          {chart}
        </box>,
      ),
    )
    return app.frame().split("\n")
  }
  const sizes = [
    [20, 5],
    [40, 8],
    [76, 12],
    [120, 20],
  ] as const

  for (const [name, chart] of Object.entries(charts)) {
    test(`${name} stays inside its area`, async () => {
      for (const table of [false, true])
        for (const [width, height] of sizes) {
          const lines = await show(chart({ width, height, table }))
          const outside = lines.map((line, y) =>
            y >= 3 && y < 3 + height ? line.slice(0, 4) + line.slice(4 + width) : line,
          )
          expect([width, height, table, outside.join("").trim()]).toEqual([width, height, table, ""])
          expect(lines.join("").trim()).not.toBe("")
          expect(lines.join("")).not.toMatch(/NaN|Infinity|undefined/)
        }
    })
  }

  test("the marker and the table show the same numbers", async () => {
    const data = cycleData([1, 3, 9, 11, null, null], 23, 20)
    await show(<BurnChart width={100} height={12} focused data={data} />)
    expect(app.frame()).toContain("Projected")
    await app.press("left")
    expect(app.frame()).toMatch(/Thu Dec 17 +■ Done 11 +─ Scope 23 +■ Started 22 +┄ Target 13\.8/)
    await app.press("left")
    expect(app.frame()).toMatch(/Wed Dec 16 +■ Done 9 +─ Scope 23/)
    for (let i = 0; i < 9; i++) await app.press("right")
    expect(app.frame()).toMatch(/Sat Dec 19 +┄ Target 23 +·· Projected 20/)

    await show(<BurnChart width={100} height={12} table data={data} />)
    expect(app.frame()).toMatch(/Day +Done +Scope +Started +Target/)
    expect(app.frame()).toMatch(/Thu Dec 17 +11 +23 +22 +13\.8/)
    expect(app.frame()).toMatch(/Sat Dec 19 +· +· +· +23/)
  })

  test("the mouse reads values, and leaving hides them", async () => {
    const points = ["a", "b", "c"].map((label, i) => ({ label, title: `Point ${label}`, values: [i + 5] }))
    await show(
      <ColumnChart width={40} height={10} noun="X" series={[{ name: "Done", color: "#ffffff" }]} points={points} />,
    )
    await app.run(() => void app.mouse.moveTo(22, 8))
    expect(app.frame()).toContain("Point b")
    expect(app.frame()).toContain("Done 6")
    await app.run(() => void app.mouse.moveTo(100, 30))
    expect(app.frame()).not.toContain("Point b")
  })

  test("the bars, the columns, the durations and the calendar have the same numbers in their tables", async () => {
    await show(
      <BarChart
        width={70}
        height={8}
        table
        noun="Team"
        series={[
          { name: "Done", color: "#ffffff" },
          { name: "Open", color: "#888888" },
        ]}
        bars={[{ key: "a", name: "Harbor", total: 12, values: [5, 7] }]}
      />,
    )
    expect(app.frame()).toMatch(/Harbor +12 +5 +7/)
    await show(<Histogram width={70} height={8} table days={[0.2, 1.5, 1.7, 2.1]} />)
    expect(app.frame()).toMatch(/1\.5 to 2 days +2 +50%/)
    const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(START, i), count: i * 11 }))
    await show(<HeatMap width={70} height={9} table days={days} today={addDays(START, 3)} />)
    expect(app.frame()).toMatch(/Thu Dec 17 +33/)
    expect(app.frame()).not.toContain("Fri Dec 18")
  })
})
