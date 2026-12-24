import { Empty } from "../../kit/screen.tsx"
import type { Route } from "../../state.ts"

export function SettingsScreen(_: { route: Extract<Route, { name: "settings" }> }) {
  return <Empty title="Settings" text="This screen is not built yet." />
}
