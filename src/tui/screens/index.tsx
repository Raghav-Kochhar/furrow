import { useRoute, useWorkspace } from "../context.tsx"
import { Empty } from "../kit/screen.tsx"
import { ArchiveScreen } from "./archive.tsx"
import { CycleScreen } from "./cycle.tsx"
import { CyclesScreen } from "./cycles.tsx"
import { DocumentScreen } from "./document.tsx"
import { DocumentsScreen } from "./documents.tsx"
import { InboxScreen } from "./inbox.tsx"
import { InitiativeScreen } from "./initiative.tsx"
import { InitiativesScreen } from "./initiatives.tsx"
import { InsightsScreen } from "./insights.tsx"
import { LabelIssues, MyIssues, PersonIssues, SavedView, TeamIssues } from "./issue-lists.tsx"
import { IssueScreen } from "./issue/index.tsx"
import { ProjectScreen } from "./project.tsx"
import { ProjectsScreen } from "./projects.tsx"
import { RoadmapScreen } from "./roadmap.tsx"
import { SearchScreen } from "./search.tsx"
import { SettingsScreen } from "./settings/index.tsx"
import { TriageScreen } from "./triage.tsx"
import { ViewsScreen } from "./views.tsx"

/** The screen for the current route. The keys give every issue, project and so on a fresh screen. */
export function ScreenFor() {
  const ws = useWorkspace()
  const route = useRoute()
  if ("teamId" in route && route.teamId !== null && !ws.get("teams", route.teamId))
    return <Empty title="This team is gone" text="It was taken back with undo." keys={[["esc", "go back"]]} />
  switch (route.name) {
    case "inbox":
      return <InboxScreen />
    case "mine":
      return <MyIssues route={route} />
    case "search":
      return <SearchScreen />
    case "issues":
      return <TeamIssues route={route} />
    case "triage":
      return <TriageScreen key={route.teamId} teamId={route.teamId} />
    case "cycles":
      return <CyclesScreen key={route.teamId} teamId={route.teamId} />
    case "cycle":
      return <CycleScreen key={route.cycleId} cycleId={route.cycleId} />
    case "projects":
      return <ProjectsScreen key={route.teamId} teamId={route.teamId} />
    case "project":
      return <ProjectScreen key={route.projectId} route={route} />
    case "roadmap":
      return <RoadmapScreen />
    case "initiatives":
      return <InitiativesScreen />
    case "initiative":
      return <InitiativeScreen key={route.initiativeId} initiativeId={route.initiativeId} />
    case "views":
      return <ViewsScreen />
    case "view":
      return <SavedView route={route} />
    case "documents":
      return <DocumentsScreen />
    case "document":
      return <DocumentScreen key={route.documentId} documentId={route.documentId} />
    case "insights":
      return <InsightsScreen />
    case "issue":
      return <IssueScreen key={route.issueId} issueId={route.issueId} />
    case "label":
      return <LabelIssues route={route} />
    case "person":
      return <PersonIssues route={route} />
    case "archive":
      return <ArchiveScreen />
    case "settings":
      return <SettingsScreen route={route} />
  }
}
