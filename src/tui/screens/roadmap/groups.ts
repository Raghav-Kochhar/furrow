import { PROJECT_STATUSES, initiativeProjects, liveProjects } from "../../../core/model.ts"
import type { Hue, Project } from "../../../core/schema.ts"
import type { Workspace } from "../../../core/workspace.ts"
import { avatarSeg, initiativeGlyph, projectGlyph } from "../../kit/glyphs.ts"
import type { Seg } from "../../kit/line.tsx"
import type { Theme } from "../../theme/themes.ts"

export const GROUPINGS = ["initiative", "status", "team", "lead"] as const
export type Grouping = (typeof GROUPINGS)[number]

export interface ProjectGroup {
  id: string
  name: string
  icon: Seg
  hue: Hue
  /** The target date of an initiative. */
  target: string | null
  projects: Project[]
}

/** Every live project once, in the first group that it belongs to. Empty groups are left out. */
export function groupProjects(ws: Workspace, theme: Theme, by: Grouping): ProjectGroup[] {
  const groups: ProjectGroup[] = []
  let rest = liveProjects(ws).toSorted((a, b) => a.sortOrder - b.sortOrder)
  const take = (group: Omit<ProjectGroup, "projects">, belongs: (project: Project) => boolean) => {
    const projects = rest.filter(belongs)
    if (projects.length > 0) groups.push({ ...group, projects })
    rest = rest.filter((project) => !belongs(project))
  }
  if (by === "initiative") {
    for (const initiative of ws.all("initiatives").toSorted((a, b) => a.position - b.position)) {
      const own = new Set(initiativeProjects(ws, initiative))
      const { id, name, hue, targetDate } = initiative
      take({ id, name, icon: initiativeGlyph(theme, initiative), hue, target: targetDate }, (entry) => own.has(entry))
    }
  } else if (by === "status") {
    for (const { value, name, hue } of PROJECT_STATUSES) {
      const icon = projectGlyph(theme, { status: value, hue })
      take({ id: value, name, icon, hue, target: null }, (project) => project.status === value)
    }
  } else if (by === "team") {
    for (const { id, name, hue } of ws.all("teams").toSorted((a, b) => a.position - b.position)) {
      take({ id, name, icon: { text: "■", fg: theme.hues[hue] }, hue, target: null }, (project) =>
        project.teamIds.includes(id),
      )
    }
  } else {
    for (const user of ws.all("users").toSorted((a, b) => a.name.localeCompare(b.name))) {
      const group = { id: user.id, name: user.name, icon: avatarSeg(theme, user), hue: user.hue }
      take({ ...group, target: null }, (project) => project.leadId === user.id)
    }
  }
  const name = { initiative: "No initiative", status: "", team: "No team", lead: "No lead" }[by]
  take({ id: "none", name, icon: { text: "·", fg: theme.faint }, hue: "stone", target: null }, () => true)
  return groups
}
