import { openApp } from "./tools/harness.tsx"
import { rasterize } from "./tools/raster.ts"
import type { Route } from "./src/tui/state.ts"
const [set, theme = "loam", size = "150x42"] = process.argv.slice(2)
const [width, height] = size.split("x").map(Number)
const app = await openApp({ width, height, theme })
const { ws, ui } = app
const team = ws.all("teams")[0]!.id
const issue = ws.all("issues").find((i) => i.title.startsWith("Solver runs out"))!
const project = ws.all("projects").find((p) => p.name === "Offline routing")!
const cycle = ws.all("cycles").find((c) => c.teamId === team && c.number === 19)!
const all: Record<string, [Route, string[]][]> = {
  a: [[{ name: "issue", issueId: issue.id }, []], [{ name: "inbox" }, []], [{ name: "triage", teamId: team }, []], [{ name: "cycle", cycleId: cycle.id }, []]],
  b: [[{ name: "project", projectId: project.id, tab: "overview" }, []], [{ name: "projects", teamId: null }, []], [{ name: "roadmap" }, []], [{ name: "initiatives" }, []]],
  c: [[{ name: "insights" }, []], [{ name: "cycles", teamId: team }, []], [{ name: "views" }, ["space"]], [{ name: "documents" }, ["space"]]],
  d: [[{ name: "document", documentId: ws.all("documents")[0]!.id }, []], [{ name: "settings", section: "appearance" }, []], [{ name: "settings", section: "teams" }, []], [{ name: "initiative", initiativeId: ws.all("initiatives")[0]!.id }, []]],
}
for (const [route, keys] of all[set!]!) {
  await app.run(() => ui.go(route)); for (const k of keys) await app.press(k)
  await app.advance(200, 100)
  await Bun.write(`.shots/${route.name}${"section" in route ? "-" + route.section : ""}.png`, rasterize(app.capture(), { size: 14, padding: 6 }).toBuffer("image/png"))
}
await app.close()
