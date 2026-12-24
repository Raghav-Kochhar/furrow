import type { Dimension } from "../../core/insights.ts"
import type { Hue, Priority, StatusCategory } from "../../core/schema.ts"
import type { Workspace } from "../../core/workspace.ts"
import { avatarSeg, categorySeg, priorityBar, projectGlyph } from "../kit/glyphs.ts"
import type { Seg } from "../kit/line.tsx"
import type { Theme } from "../theme/themes.ts"

export const DIMENSION_NAMES: Record<Dimension, string> = {
  status: "status",
  category: "status type",
  priority: "priority",
  assignee: "assignee",
  label: "label",
  project: "project",
  team: "team",
  estimate: "estimate",
}

interface Value {
  key: string
  hue: Hue | null
  category: StatusCategory | null
}

/** The symbol of a person, project, label and so on, two cells wide, as the lists show it. */
export function facetIcon(ws: Workspace, theme: Theme, by: Dimension, { key, hue, category }: Value): Seg {
  const project = by === "project" ? ws.get("projects", key) : undefined
  if (by === "assignee") return avatarSeg(theme, ws.get("users", key))
  const icon = project
    ? projectGlyph(theme, project)
    : by === "priority"
      ? priorityBar(theme, Number(key) as Priority)
      : category
        ? categorySeg(theme, category, hue ?? "stone")
        : { text: by === "team" ? "■" : hue ? "•" : "·", fg: hue ? theme.hues[hue] : theme.faint }
  return { ...icon, width: 2 }
}
