import { deleteInitiative, updateInitiative } from "../../../core/actions/projects.ts"
import type { Initiative } from "../../../core/schema.ts"
import { useServices } from "../../context.tsx"
import { useCommands } from "../../keys.tsx"
import { Confirm } from "../../kit/dialog.tsx"
import { EditInitiative, InitiativeStatusPicker, OwnerPicker, ProjectsPicker } from "../../overlays/edit-initiative.tsx"
import { DatePicker } from "../roadmap/dates.tsx"
import { WriteUpdate } from "./write-update.tsx"

/** Everything that can be done with one initiative, in the list and on its own page. */
export function useInitiativeCommands(initiative: Initiative | undefined, onDeleted?: () => void): void {
  const { ws, ui } = useServices()
  const act = (id: string, title: string, key: string, run: (target: Initiative) => void, hint?: string) => ({
    id: `initiative.${id}`,
    title,
    keys: [key],
    hint,
    group: "Initiative",
    when: initiative !== undefined,
    run: () => run(initiative!),
  })
  const patch = (target: Initiative, change: Parameters<typeof updateInitiative>[2]) =>
    ui.perform(() => updateInitiative(ws, target.id, change))
  useCommands(
    [
      act("update", "Write an update", "u", (target) => ui.open(<WriteUpdate initiative={target} />), "update"),
      act(
        "projects",
        "Add projects",
        "n",
        (target) =>
          ui.open(
            <ProjectsPicker
              title={`Add projects to ${target.name}`}
              adding
              initial={target.projectIds}
              onChange={(projectIds) => patch(target, { projectIds })}
            />,
          ),
        "add",
      ),
      act(
        "status",
        "Change the status",
        "s",
        (target) =>
          ui.open(
            <InitiativeStatusPicker
              title={`Status of ${target.name}`}
              initiative={target}
              onPick={(status) => patch(target, { status })}
            />,
          ),
        "status",
      ),
      act("owner", "Change the owner", "a", (target) =>
        ui.open(
          <OwnerPicker
            title={`Owner of ${target.name}`}
            ownerId={target.ownerId}
            onPick={(ownerId) => patch(target, { ownerId })}
          />,
        ),
      ),
      act("target", "Set the target date", "d", (target) =>
        ui.open(
          <DatePicker
            title={`Target date of ${target.name}`}
            value={target.targetDate}
            onPick={(targetDate) => patch(target, { targetDate })}
          />,
        ),
      ),
      act("edit", "Edit the initiative", "e", (target) => ui.open(<EditInitiative initiative={target} />)),
      act("delete", "Delete the initiative", "delete", (target) =>
        ui.open(
          <Confirm
            title={`Delete ${target.name}?`}
            text="Its updates go with it. Its projects and their issues stay."
            action="Delete"
            onConfirm={() => {
              if (ui.perform(() => deleteInitiative(ws, target.id))) onDeleted?.()
            }}
          />,
        ),
      ),
    ],
    { priority: 1 },
  )
}
