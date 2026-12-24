import { useState } from "react"
import { editUpdate, postUpdate } from "../../../core/actions/projects.ts"
import { HEALTH, healthOf } from "../../../core/model.ts"
import type { Health, Initiative, Update } from "../../../core/schema.ts"
import { useClose, useServices, useSize, useTheme } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Dialog } from "../../kit/dialog.tsx"
import { MarkdownEditor } from "../../kit/editor.tsx"
import { healthSegs } from "../../kit/glyphs.ts"
import { Line, type Seg } from "../../kit/line.tsx"

const ROWS = 9

/** Writes how an initiative is doing, or changes an update that is already there. Unsaved text is kept. */
export function WriteUpdate({ initiative, update }: { initiative: Initiative; update?: Update }) {
  const { ws, ui } = useServices()
  const close = useClose()
  const draftKey = `initiative.${update?.id ?? initiative.id}.draft`
  const [health, setHealth] = useState<Health>(update?.health ?? healthOf(ws, initiative.id) ?? "on_track")
  const step = (by: number) => {
    const at = HEALTH.findIndex((entry) => entry.value === health)
    setHealth(HEALTH[(at + by + HEALTH.length) % HEALTH.length]!.value)
  }
  const save = (text: string) => {
    const saved = ui.perform(() =>
      update ? editUpdate(ws, update.id, health, text) : postUpdate(ws, "initiative", initiative.id, health, text),
    )
    if (!saved) return
    ui.memory.delete(draftKey)
    close()
  }
  useCommands(
    [
      { id: "update.health", title: "Next health", keys: ["tab"], hidden: true, run: () => step(1) },
      { id: "update.health-back", title: "Previous health", keys: ["shift+tab"], hidden: true, run: () => step(-1) },
    ],
    { typing: true },
  )
  return (
    <Dialog
      title={update ? `Edit the update on ${initiative.name}` : `Update on ${initiative.name}`}
      width={84}
      height={ROWS + 3}
      hints={[["tab", "change the health"]]}
    >
      <UpdateForm
        health={health}
        onHealth={setHealth}
        initial={(ui.memory.get(draftKey) as string | undefined) ?? update?.body ?? ""}
        onSave={save}
        onCancel={(text) => {
          ui.memory.set(draftKey, text)
          close()
        }}
      />
    </Dialog>
  )
}

interface UpdateFormProps {
  health: Health
  onHealth: (health: Health) => void
  initial: string
  onSave: (text: string) => void
  onCancel: (text: string) => void
}

function UpdateForm({ health, onHealth, initial, onSave, onCancel }: UpdateFormProps) {
  const theme = useTheme()
  const { width, height } = useSize()
  return (
    <>
      <Line
        width={width}
        segs={HEALTH.flatMap(({ value }): Seg[] => {
          const on = value === health
          const surface = on ? { bg: theme.cursor, bold: true } : {}
          const click = { onClick: () => onHealth(value) }
          const [mark, name] = healthSegs(theme, value) as [Seg, Seg]
          return [
            { text: " ", ...surface, ...click },
            { ...mark, ...surface, ...click },
            { ...name, text: `${name.text} `, fg: on ? theme.text : theme.faint, ...surface, ...click },
            { text: "  " },
          ]
        })}
      />
      <Line width={width} segs={[]} />
      <MarkdownEditor
        initial={initial}
        placeholder="What changed, what is next, and what is in the way"
        width={width}
        height={Math.max(1, height - 3)}
        fileName="update.md"
        onSave={onSave}
        onCancel={onCancel}
      />
    </>
  )
}
