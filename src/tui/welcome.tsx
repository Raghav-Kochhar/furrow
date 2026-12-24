import { useState } from "react"
import { maintainCycles } from "../core/actions/cycles.ts"
import { createWorkspace, type WorkspaceInput } from "../core/actions/organize.ts"
import { useServices, useSize, useTheme } from "./context.tsx"
import { useCommands } from "./keys.tsx"
import { Canvas } from "./kit/canvas.tsx"
import { Line } from "./kit/line.tsx"
import { useProgress } from "./kit/motion.ts"
import { NewWorkspace } from "./overlays/new-workspace.tsx"
import { WORDMARK_HEIGHT, WORDMARK_WIDTH, drawWordmark } from "./splash.tsx"

const WIDTH = 64

/** The first screen of a new installation: look around with sample data, or start empty. */
export function Welcome() {
  const { ws, ui, quit } = useServices()
  const theme = useTheme()
  const { width, height } = useSize()
  const progress = useProgress(900)
  const [at, setAt] = useState(0)
  const create = (input: WorkspaceInput) =>
    ui.perform(() =>
      ws.transact(
        `Created the workspace ${input.name}`,
        () => {
          createWorkspace(ws, input)
          maintainCycles(ws, ws.now())
        },
        { undoable: false },
      ),
    )
  const choices = [
    {
      name: "Look around",
      text: "A sample team of 12 with 450 issues, projects and charts",
      run: async () => {
        // The sample is a lot of text, so it only loads when someone asks for it.
        const { buildSample } = await import("../sample/build.ts")
        ws.replaceAll("Loaded the sample workspace", buildSample(ws.now()))
      },
    },
    {
      name: "Start my own workspace",
      text: "Four short questions, then your first issue",
      run: () => ui.open(<NewWorkspace onCreate={create} />),
    },
  ]
  useCommands([
    {
      id: "welcome.down",
      title: "Down",
      keys: ["j", "down", "tab"],
      hint: "move",
      hidden: true,
      run: () => setAt((at + 1) % choices.length),
    },
    {
      id: "welcome.up",
      title: "Up",
      keys: ["k", "up", "shift+tab"],
      hidden: true,
      run: () => setAt((at + choices.length - 1) % choices.length),
    },
    {
      id: "welcome.choose",
      title: "Choose",
      keys: ["return"],
      hint: "open",
      hidden: true,
      run: () => choices[at]!.run(),
    },
    { id: "welcome.quit", title: "Quit", keys: ["q", "escape"], hidden: true, run: quit },
  ])
  const inner = Math.min(WIDTH, width - 2)
  const roomy = height >= 22 && width >= WORDMARK_WIDTH + 10
  return (
    <box width={width} height={height} alignItems="center" justifyContent="center" flexDirection="column">
      {roomy && (
        <Canvas
          width={inner}
          height={WORDMARK_HEIGHT + 6}
          draw={(painter) => drawWordmark(painter, theme, Math.floor((inner - WORDMARK_WIDTH) / 2), 0, progress)}
        />
      )}
      <Line
        width={inner}
        segs={[{ text: "Issues, projects and cycles for people who live in the terminal.", fg: theme.soft }]}
      />
      <Line width={inner} segs={[]} />
      {choices.map((choice, i) => (
        <box key={choice.name} flexDirection="column" width={inner} height={3}>
          <Line
            width={inner}
            bg={i === at ? theme.cursor : undefined}
            onHover={(over) => over && setAt(i)}
            onClick={choice.run}
            segs={[
              { text: i === at ? " ▸ " : "   ", fg: theme.accent },
              { text: choice.name, bold: true, grow: true },
            ]}
          />
          <Line
            width={inner}
            bg={i === at ? theme.cursor : undefined}
            onClick={choice.run}
            segs={[{ text: `   ${choice.text}`, fg: theme.soft, grow: true }]}
          />
        </box>
      ))}
      <Line width={inner} segs={[{ text: "Your data stays in one file on this computer.", fg: theme.faint }]} />
    </box>
  )
}
