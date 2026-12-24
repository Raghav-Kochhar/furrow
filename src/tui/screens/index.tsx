import { useRoute } from "../context.tsx"
import { Empty } from "../kit/screen.tsx"
import { LabelIssues, MyIssues, PersonIssues, SavedView, TeamIssues } from "./issue-lists.tsx"

/** The screen for the current route. */
export function ScreenFor() {
  const route = useRoute()
  switch (route.name) {
    case "mine":
      return <MyIssues route={route} />
    case "issues":
      return <TeamIssues route={route} />
    case "view":
      return <SavedView route={route} />
    case "label":
      return <LabelIssues route={route} />
    case "person":
      return <PersonIssues route={route} />
    default:
      return <Empty title={route.name} text="This screen is not built yet." />
  }
}
