import { useKeymap } from "@opentui/keymap/react"
import { cycleName, cyclePhase, issueKey, liveProjects, statusOf } from "../../core/model.ts"
import { search } from "../../core/search.ts"
import { fuzzy } from "../../core/util.ts"
import { useServices, useTheme, useToday } from "../context.tsx"
import type { ListedCommand } from "../keys.tsx"
import { initiativeGlyph, projectGlyph, statusSeg } from "../kit/glyphs.ts"
import { Picker, type PickerItem } from "../kit/picker.tsx"
import { SECTIONS } from "../screens/settings/index.tsx"
import type { Route } from "../state.ts"

/** Every command that applies right now, and every place and issue by name. */
export function Palette({ commands }: { commands: ListedCommand[] }) {
  const { ws, ui } = useServices()
  const keymap = useKeymap()
  const theme = useTheme()
  const today = useToday()
  const targets = new Map<string, () => void>()

  const commandItem = (command: ListedCommand): PickerItem => {
    targets.set(command.id, () => keymap.runCommand(command.id))
    return {
      id: command.id,
      name: command.title,
      group: command.group,
      aside: [{ text: command.keys[0] ?? "", fg: theme.faint }],
    }
  }
  const placeItem = (id: string, name: string, kind: string, icon: PickerItem["icon"], route: Route): PickerItem => {
    targets.set(id, () => ui.go(route))
    return { id, name, icon, aside: [{ text: kind, fg: theme.faint }] }
  }
  const places = (): PickerItem[] => [
    ...liveProjects(ws).map((project) =>
      placeItem(project.id, project.name, "project", [projectGlyph(theme, project)], {
        name: "project",
        projectId: project.id,
        tab: "overview",
      }),
    ),
    ...ws.all("views").map((view) =>
      placeItem(view.id, view.name, "view", [{ text: "◇", fg: theme.hues[view.hue] }], {
        name: "view",
        viewId: view.id,
      }),
    ),
    ...ws.all("initiatives").map((entry) =>
      placeItem(entry.id, entry.name, "initiative", [initiativeGlyph(theme, entry)], {
        name: "initiative",
        initiativeId: entry.id,
      }),
    ),
    ...ws
      .all("documents")
      .filter((document) => document.archivedAt === null)
      .map((document) =>
        placeItem(document.id, document.title, "document", [{ text: "≡", fg: theme.hues[document.hue] }], {
          name: "document",
          documentId: document.id,
        }),
      ),
    ...ws.all("labels").map((label) =>
      placeItem(label.id, label.name, "label", [{ text: "•", fg: theme.hues[label.hue] }], {
        name: "label",
        labelId: label.id,
      }),
    ),
    ...ws.all("users").map((user) =>
      placeItem(user.id, user.name, "person", [{ text: "●", fg: theme.hues[user.hue] }], {
        name: "person",
        userId: user.id,
      }),
    ),
    ...ws
      .all("cycles")
      .filter((cycle) => cyclePhase(cycle, today) !== "past")
      .map((cycle) => {
        const team = ws.get("teams", cycle.teamId)!
        return placeItem(
          cycle.id,
          `${team.name} ${cycleName(cycle)}`,
          "cycle",
          [{ text: "◔", fg: theme.hues[team.hue] }],
          { name: "cycle", cycleId: cycle.id },
        )
      }),
    ...SECTIONS.map(({ id, name, keywords }) => ({
      ...placeItem(`settings:${id}`, name, "settings", [{ text: "≋", fg: theme.faint }], {
        name: "settings",
        section: id,
      }),
      keywords,
    })),
  ]
  const find = (query: string): PickerItem[] => {
    const text = query.trim()
    if (!text) return commands.map(commandItem)
    const rank = (items: PickerItem[], bonus: number) =>
      items.flatMap((item) => {
        const hit = fuzzy(text, item.name)
        if (hit) return [{ item, score: hit.score + bonus }]
        const known = item.keywords?.toLowerCase().includes(text.toLowerCase())
        return known ? [{ item, score: 100 }] : []
      })
    const issues = search(ws, text, 8).flatMap((hit): PickerItem[] => {
      const issue = hit.kind === "issue" ? ws.get("issues", hit.id) : undefined
      if (!issue) return []
      return [
        placeItem(issue.id, issue.title, issueKey(ws, issue), [statusSeg(ws, theme, statusOf(ws, issue))], {
          name: "issue",
          issueId: issue.id,
        }),
      ]
    })
    // An issue key such as nav-12 is always meant as that issue.
    if (/^[a-z][a-z0-9]*-\d+$/i.test(text)) return issues
    const ranked = [...rank(commands.map(commandItem), 30), ...rank(places(), 0).filter(({ score }) => score > 20)]
    return [...ranked.toSorted((a, b) => b.score - a.score).map(({ item }) => item), ...issues]
  }
  return (
    <Picker
      title="Commands"
      placeholder="Type a command, a name or an issue"
      width={72}
      maxRows={16}
      items={find}
      onPick={(id) => targets.get(id)?.()}
    />
  )
}
