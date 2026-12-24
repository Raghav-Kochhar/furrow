import { createDocument } from "../../core/actions/organize.ts"
import type { Document } from "../../core/schema.ts"
import { useServices } from "../context.tsx"
import { Prompt } from "../kit/dialog.tsx"
import { EDITING } from "../screens/document.tsx"

interface NewDocumentProps {
  /** The project, initiative or team that it belongs to. */
  home?: Partial<Pick<Document, "projectId" | "initiativeId" | "teamId">>
  onCreated?: (documentId: string) => void
}

/** Asks for the title of a new document and opens it for writing. */
export function NewDocument({ home, onCreated }: NewDocumentProps) {
  const { ws, ui } = useServices()
  return (
    <Prompt
      title="New document"
      placeholder="Title"
      onSubmit={(title) => {
        let documentId = ""
        const created = ui.perform(() => {
          documentId = createDocument(ws, { title, ...home }).id
        })
        if (!created) return false
        ui.memory.set(EDITING(documentId), true)
        onCreated?.(documentId)
        ui.go({ name: "document", documentId })
      }}
    />
  )
}
