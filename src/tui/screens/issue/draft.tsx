import { useRenderer } from "@opentui/react"
import { useLayoutEffect, useRef } from "react"
import { useServices } from "../../context.tsx"
import { MarkdownEditor } from "../../kit/editor.tsx"

/** Where the unsaved text of an editor waits until the user comes back to it. */
export const draftKey = (editor: string) => `issue.draft.${editor}`

interface DraftEditorProps {
  /** Names the text in memory. */
  id: string
  /** The text as it is stored now. */
  saved?: string
  placeholder: string
  width: number
  height: number
  fileName: string
  /** Returns false to keep editing, for example after an error. */
  onSave: (text: string) => boolean
  onClose: () => void
}

/** A Markdown editor that remembers unsaved text, however the user leaves it. */
export function DraftEditor({ id, saved = "", onSave, onClose, ...rest }: DraftEditorProps) {
  const { ui } = useServices()
  const renderer = useRenderer()
  const done = useRef(false)
  const keep = (text: string | undefined) => {
    if (text?.trim() && text !== saved) ui.memory.set(draftKey(id), text)
    else ui.memory.delete(draftKey(id))
  }
  // A click in the sidebar takes the screen away without a word to the editor.
  useLayoutEffect(
    () => () => {
      if (!done.current) keep(renderer.currentFocusedEditor?.plainText)
    },
    [],
  )
  return (
    <MarkdownEditor
      {...rest}
      initial={(ui.memory.get(draftKey(id)) as string | undefined) ?? saved}
      onSave={(text) => {
        if (!onSave(text)) return false
        ui.memory.delete(draftKey(id))
        done.current = true
        onClose()
        return true
      }}
      onCancel={(text) => {
        keep(text)
        done.current = true
        onClose()
      }}
    />
  )
}
