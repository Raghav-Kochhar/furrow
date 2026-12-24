import { Empty } from "../kit/screen.tsx"
import type { Route } from "../state.ts"

export function ProjectScreen(_: { route: Extract<Route, { name: "project" }> }) {
  return <Empty title="Project" text="This screen is not built yet." />
}
