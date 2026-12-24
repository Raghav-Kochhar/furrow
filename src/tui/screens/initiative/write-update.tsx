import { postUpdate } from "../../../core/actions/projects.ts"
import { healthOf } from "../../../core/model.ts"
import type { Initiative } from "../../../core/schema.ts"
import { UpdateEditor, newUpdateName } from "../../comments/update.tsx"
import { useClose, useServices, useSize } from "../../context.tsx"
import { Dialog } from "../../kit/dialog.tsx"
import { Line } from "../../kit/line.tsx"

/** Writes how an initiative is doing. */
export function WriteUpdate({ initiative }: { initiative: Initiative }) {
  return (
    <Dialog title={`Update on ${initiative.name}`} width={84} height={13}>
      <Editor initiative={initiative} />
    </Dialog>
  )
}

function Editor({ initiative }: { initiative: Initiative }) {
  const { ws, ui } = useServices()
  const close = useClose()
  const { width, height } = useSize()
  return (
    <>
      <Line width={width} segs={[]} />
      <UpdateEditor
        name={newUpdateName(initiative.id)}
        health={healthOf(ws, initiative.id) ?? "on_track"}
        width={width}
        height={Math.max(1, height - 3)}
        onSave={(health, body) => ui.perform(() => postUpdate(ws, "initiative", initiative.id, health, body))}
        onClose={close}
      />
    </>
  )
}
