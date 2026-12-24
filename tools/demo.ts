// Records the tour: docs/tour.mp4, and docs/tour.gif for the README.
//
//   bun tools/demo.ts              everything
//   bun tools/demo.ts board agent  only some scenes, to .shots/tour.mp4
//
// The app is the real one with the sample workspace. In the agent scene, a client talks to the real MCP server,
// which writes to the same file as the app.

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { issueKey } from "../src/core/model.ts"
import { Workspace } from "../src/core/workspace.ts"
import { createMcpServer } from "../src/mcp/server.ts"
import { buildSample } from "../src/sample/build.ts"
import { SAMPLE_NOW, openApp, type Harness } from "./harness.tsx"
import { createRecorder, type Recorder } from "./recorder.ts"

const COLS = 132
const ROWS = 37

interface Stage {
  app: Harness
  rec: Recorder
  /** Calls a tool of the MCP server as the agent Bosun. */
  agent: (tool: string, args: Record<string, unknown>) => Promise<void>
}

const SCENES: Record<string, (stage: Stage) => Promise<void>> = {
  async start({ rec }) {
    rec.say("Furrow")
    await rec.wait(1700)
    rec.say("Your work, sorted by what matters")
    await rec.wait(900)
    await rec.press("j j", 240)
    rec.say("Look closer without leaving the list")
    await rec.press("space", 1300)
    await rec.press("j j", 700)
    await rec.press("space", 300)
  },
  async change({ app, rec }) {
    await visit(app, rec, "g a")
    rec.say("Change anything with one key")
    await rec.press("j s", 450)
    await rec.type("prog")
    await rec.press("return", 1000)
    rec.say("Change your mind")
    await rec.press("z", 1100)
    rec.say("Filter by typing what you mean")
    await rec.press("f", 350)
    await rec.type("solver")
    await rec.press("return", 1200)
    await rec.press("shift+f", 500)
  },
  async board({ app, rec }) {
    await visit(app, rec, "g a")
    rec.say("The same list as a board")
    await rec.press("shift+v", 900)
    await rec.press("left j", 300)
    await rec.press("shift+right", 1100)
    await rec.press("z", 700)
    await rec.press("shift+v", 400)
  },
  async issue({ app, rec }) {
    await visit(app, rec, "g m g g")
    rec.say("Everything about an issue on one page")
    await rec.press("j j return", 700)
    await rec.wait(500)
    await rec.press("j j j j j", 420)
    rec.say("Talk about it where it lives")
    await rec.press("n", 600)
    await rec.type("Padding is gone, 1,600 miles now fit in 240 MB. Thanks @yu")
    await rec.press("tab", 300)
    await rec.press("ctrl+s", 1300)
    await rec.press("escape", 400)
  },
  async create({ rec }) {
    rec.say("Write a new one in seconds")
    await rec.press("c", 400)
    await rec.type("Warn before a pack expires at sea")
    await rec.press("alt+p", 350)
    await rec.type("high")
    await rec.press("return", 350)
    await rec.press("alt+l", 350)
    await rec.type("safety")
    await rec.press("return", 500)
    await rec.press("ctrl+s", 1300)
  },
  async inbox({ rec }) {
    rec.say("Go through the news and clear it")
    await rec.press("g i", 900)
    await rec.press("j", 1100)
    await rec.press("e e", 650)
    await rec.wait(300)
  },
  async cycle({ rec }) {
    rec.say("See early whether a cycle is on course")
    await rec.press("g c", 500)
    await rec.wait(1400)
    await rec.press("tab left left left left", 320)
    await rec.wait(500)
    await rec.press("escape", 300)
  },
  async roadmap({ rec }) {
    rec.say("Plan the months ahead")
    await rec.press("g r", 500)
    await rec.wait(1300)
    await rec.press("j j", 400)
    rec.say("Move a project, milestones included")
    await rec.press("shift+right shift+right", 700)
    await rec.press("space", 1400)
    await rec.press("space z z", 350)
  },
  async insights({ rec }) {
    rec.say("Find out how work really flows")
    await rec.press("g s", 500)
    await rec.wait(1900)
    await rec.press("j j j", 650)
    await rec.wait(700)
  },
  async agent({ app, rec, agent }) {
    await visit(app, rec, "g a")
    rec.say("Let an agent help, and watch it work")
    await rec.wait(900)
    const { ws } = app
    const key = (start: string) =>
      issueKey(
        ws,
        ws.all("issues").find((issue) => issue.title.startsWith(start))!,
      )
    await agent("update_issues", { keys: [key("Read forecast packs")], status: "In progress" })
    await rec.wait(1800)
    await agent("update_issues", { keys: [key("Wind against tide")], status: "Done" })
    await rec.wait(1800)
    await agent("create_issue", {
      team: "NAV",
      title: "Solver test fails on the Skerrow passage",
      priority: "urgent",
      status: "Ready",
      labels: ["Bug", "Solver"],
      assignee: "me",
    })
    await rec.wait(2200)
  },
  async themes({ rec }) {
    rec.say("Wear what you like")
    await rec.press("shift+k", 700)
    await rec.press("down down down down down down down", 620)
    await rec.press("escape", 700)
  },
  async end({ app, rec }) {
    rec.say("Everything else is one search away")
    await rec.press("ctrl+k", 700)
    await rec.type("road", 90)
    await rec.wait(1200)
    await rec.press("escape", 300)
    await visit(app, rec, "g m")
    rec.say("Furrow: bun start")
    await rec.wait(1800)
  },
}

/** Goes somewhere without showing the keys, between scenes. */
async function visit(app: Harness, rec: Recorder, keys: string): Promise<void> {
  await app.press(...keys.split(" "))
  await rec.wait(350)
}

const wanted = process.argv.slice(2)
const unknown = wanted.filter((name) => !SCENES[name])
if (unknown.length > 0) {
  console.error(`There is no scene ${unknown.join(", ")}. Choose from: ${Object.keys(SCENES).join(", ")}`)
  process.exit(1)
}
const names = wanted.length > 0 ? wanted : Object.keys(SCENES)
const out = wanted.length > 0 ? ".shots/tour.mp4" : "docs/tour.mp4"
mkdirSync(wanted.length > 0 ? ".shots" : "docs", { recursive: true })

const folder = mkdtempSync(join(tmpdir(), "furrow-demo-"))
const file = join(folder, "furrow.db")
const ws = new Workspace(file)
ws.replaceAll("Loaded the sample workspace", buildSample(SAMPLE_NOW))
const app = await openApp({ width: COLS, height: ROWS, ws, motion: true, splash: names.includes("start") })

const other = new Workspace(file)
other.now = ws.now
const server = createMcpServer(other)
const client = new Client({ name: "bosun", title: "Bosun", version: "1.0.0" })
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
await Promise.all([server.connect(serverSide), client.connect(clientSide)])
const agent: Stage["agent"] = async (tool, args) => {
  const result = await client.callTool({ name: tool, arguments: args })
  if (result.isError) throw new Error(`${tool} failed: ${JSON.stringify(result.content)}`)
}

const started = performance.now()
const rec = createRecorder(app, { out, cols: COLS, rows: ROWS, size: 18 })
for (const name of names) await SCENES[name]!({ app, rec, agent })
const { seconds, width, height } = await rec.finish()
console.log(
  `${out}: ${seconds.toFixed(1)} s, ${width}x${height}, recorded in ${((performance.now() - started) / 1000).toFixed(0)} s`,
)

await client.close()
await app.close()
other.close()
rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })

if (wanted.length === 0) {
  // A palette made from this recording keeps the file small and the colors right.
  const filter =
    "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle"
  const gif = Bun.spawn(["ffmpeg", "-y", "-loglevel", "error", "-i", out, "-filter_complex", filter, "docs/tour.gif"], {
    stderr: "inherit",
  })
  if ((await gif.exited) !== 0) throw new Error("ffmpeg could not make the GIF")
  console.log(`docs/tour.gif: ${(Bun.file("docs/tour.gif").size / 1e6).toFixed(1)} MB`)
}
process.exit(0)
