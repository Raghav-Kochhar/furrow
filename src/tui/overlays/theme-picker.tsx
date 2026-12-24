import { useState } from "react"
import { useServices, useTheme, useUi } from "../context.tsx"
import { Picker } from "../kit/picker.tsx"
import { THEME_IDS, themeById } from "../theme/themes.ts"

/** The whole app wears each theme while the cursor is on it. */
export function ThemePicker() {
  const { ui } = useServices()
  const theme = useTheme()
  const [before] = useState(useUi((state) => state.themeId))
  return (
    <Picker
      title="Theme"
      items={THEME_IDS.map(themeById).map((entry) => ({
        id: entry.id,
        name: entry.name,
        group: entry.mode === "dark" ? "Dark" : "Light",
        icon: [entry.bg, entry.accent, entry.hues.moss, entry.hues.sky, entry.hues.clay].map((color) => ({
          text: "█",
          fg: color,
        })),
        aside: [{ text: entry.note, fg: theme.faint }],
      }))}
      checked={[before]}
      onMove={(id) => ui.previewTheme(id)}
      onPick={(id) => ui.setTheme(id)}
      onCancel={() => ui.previewTheme(before)}
    />
  )
}
