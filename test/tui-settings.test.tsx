// Drives the settings with key presses against the sample workspace.

import { RGBA } from "@opentui/core"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createWorkspace, deleteLabel } from "../src/core/actions/organize.ts"
import { isLive, issueKey, teamStatuses } from "../src/core/model.ts"
import { TABLE_NAMES } from "../src/core/schema.ts"
import { Workspace } from "../src/core/workspace.ts"
import { GitHubError, type SyncResult, type syncTeam } from "../src/github/sync.ts"
import { SettingsScreen } from "../src/tui/screens/settings/index.tsx"
import type { Route, SettingsSection } from "../src/tui/state.ts"
import { themeById } from "../src/tui/theme/themes.ts"
import { openApp, type Harness, type HarnessOptions } from "../tools/harness.tsx"

let app: Harness
let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "furrow-settings-"))
})
afterEach(async () => {
  await app.close()
  rmSync(folder, { recursive: true, force: true })
})

const settings = (section: SettingsSection) => ({ name: "settings", section }) satisfies Route
const open = async (section: SettingsSection, options: HarnessOptions = {}) => {
  app = await openApp({ start: () => settings(section), ...options })
}
/** The text of the settings row that has the cursor, which is the one on the cursor's color. */
const row = () => {
  const { cursor } = themeById(app.ui.get().themeId)
  for (const { spans } of app.capture().lines) {
    let x = 0
    for (const span of spans) {
      x += span.width
      if (x > 60 && span.bg.equals(RGBA.fromHex(cursor))) return spans.map(({ text }) => text).join("")
    }
  }
  throw new Error(`No cursor on screen:\n${app.frame()}`)
}
const goTo = async (name: string) => {
  await app.press("home")
  for (let i = 0; i < 40 && !row().includes(name); i++) await app.press("j")
  expect(row()).toContain(name)
}
/** Replaces the text of the field that has the keyboard. */
const retype = async (text: string) => {
  await app.press("ctrl+u")
  await app.type(text)
}
const navigation = () => app.ws.all("teams")[0]!
/** Waits for work that no key press can await, such as writing a file. */
const settle = async (done: () => boolean) => {
  for (let i = 0; i < 100 && !done(); i++) await app.run(() => Bun.sleep(10) as unknown as void)
  expect(done()).toBe(true)
}

describe("appearance", () => {
  test("a theme shows while the cursor is on it, and leaving brings the old one back", async () => {
    await open("appearance")
    await app.press("j")
    expect(app.ui.get().themeId).toBe("estuary")
    expect(app.ws.setting("theme", "loam")).toBe("loam")
    await app.press("tab")
    expect(app.ui.route).toEqual(settings("teams"))
    expect(app.ui.get().themeId).toBe("loam")
  })

  test("enter keeps the theme", async () => {
    await open("appearance")
    await app.press("j", "j", "return", "tab")
    expect(app.ui.get().themeId).toBe("juniper")
    expect(app.ws.setting("theme", "")).toBe("juniper")
  })

  test("motion and the sidebar can be switched", async () => {
    await open("appearance")
    await goTo("Motion")
    await app.press("return")
    expect(app.ws.setting("motion", false)).toBe(true)
    await app.press("j", "return")
    expect(app.ui.get().sidebar).toBe(false)
  })
})

describe("teams", () => {
  test("a new name and a new key show up everywhere, also on existing issues", async () => {
    await open("teams")
    const issue = app.ws.where("issues", "teamId", navigation().id).find(isLive)!
    await app.press("return", "return")
    await retype("Routing")
    await app.press("return")
    expect(navigation().name).toBe("Routing")
    await app.press("j", "return")
    await retype("app")
    await app.press("return")
    expect(app.frame()).toContain("The key APP is already in use")
    expect(navigation().key).toBe("NAV")
    await retype("rte")
    await app.press("return")
    expect(issueKey(app.ws, issue)).toBe(`RTE-${issue.number}`)
    await app.run(() => app.ui.go({ name: "issues", teamId: navigation().id, tab: "active" }))
    expect(app.frame()).toMatch(/RTE-\d+/)
    expect(app.frame()).not.toMatch(/NAV-\d+/)
  })

  test("c creates a team with statuses and cycles, and undo takes it back", async () => {
    await open("teams")
    await app.press("c")
    await app.type("Design")
    await app.press("ctrl+s")
    const team = app.ws.all("teams").find((entry) => entry.name === "Design")!
    expect(team.key).toBe("DES")
    expect(app.ws.where("cycles", "teamId", team.id).length).toBeGreaterThan(0)
    expect(app.frame()).toContain("How the team works")
    // Taking it back while one of its screens is open.
    await app.run(() => app.ui.go({ name: "triage", teamId: team.id }))
    await app.press("z")
    expect(app.ws.get("teams", team.id)).toBeUndefined()
    expect(app.frame()).toContain("This team is gone")
  })

  test("statuses can be added, moved within their type and deleted, but the last one of a type stays", async () => {
    await open("teams")
    const started = () =>
      teamStatuses(app.ws, navigation().id)
        .filter((status) => status.category === "started")
        .map((status) => status.name)
    await app.press("return")
    await goTo("In review")
    await app.press("c", "return")
    await app.type("Testing")
    await app.press("return")
    expect(started()).toEqual(["In progress", "In review", "Testing"])

    await goTo("Testing")
    await app.press("alt+up")
    expect(started()).toEqual(["In progress", "Testing", "In review"])
    expect(row()).toContain("Testing")
    await app.press("alt+up", "alt+up", "alt+down")
    expect(started()).toEqual(["In progress", "Testing", "In review"])

    await goTo("In progress")
    const moved = app.ws.where("issues", "statusId", teamStatuses(app.ws, navigation().id)[3]!.id)
    await app.press("delete")
    expect(started()).toEqual(["Testing", "In review"])
    expect(moved.length).toBeGreaterThan(0)
    expect(moved.every((issue) => app.ws.get("statuses", app.ws.get("issues", issue.id)!.statusId))).toBe(true)

    await goTo("Ready")
    await app.press("delete")
    expect(app.frame()).toContain("Ready is the only status of its type, so it has to stay")
    expect(teamStatuses(app.ws, navigation().id).some((status) => status.name === "Ready")).toBe(true)
  })
})

describe("labels", () => {
  const label = (name: string) => app.ws.all("labels").find((entry) => entry.name === name)!

  test("a label moves to a new group and shows under its heading", async () => {
    await open("labels")
    await goTo("Customer")
    await app.press("m")
    await app.type("Source")
    await app.press("return")
    expect(label("Customer").group).toBe("Source")
    expect(app.frame()).toContain("Every team, Source")
    expect(row()).toContain("Customer")
    await app.press("m")
    await app.type("no group")
    await app.press("return")
    expect(label("Customer").group).toBeNull()
  })

  test("a new label joins the team and the group at the cursor, and enter opens its issues", async () => {
    await open("labels")
    await goTo("Bug")
    await app.press("c", "return")
    await app.type("Research")
    await app.press("return")
    expect(label("Research")).toMatchObject({ teamId: null, group: "Type" })
    expect(row()).toContain("Research")
    await goTo("Bug")
    await app.press("return")
    expect(app.ui.route).toEqual({ name: "label", labelId: label("Bug").id })
  })

  test("without any label, the section says how to make one", async () => {
    await open("labels")
    for (const { id } of app.ws.all("labels")) await app.run(() => deleteLabel(app.ws, id))
    expect(app.frame()).toContain("No labels yet")
    await app.press("z")
    expect(app.frame()).not.toContain("No labels yet")
  })

  test("undo brings a deleted label back to its issues", async () => {
    await open("labels")
    const { id } = label("Bug")
    const used = app.ws.where("issues", "labelIds", id).length
    await goTo("Bug")
    await app.press("delete")
    expect(app.ws.where("issues", "labelIds", id)).toHaveLength(0)
    await app.press("z")
    expect(app.ws.where("issues", "labelIds", id)).toHaveLength(used)
  })
})

describe("people", () => {
  const person = (handle: string) => app.ws.all("users").find((user) => user.handle === handle)!

  test("a person can be deactivated and reactivated, but not the one who uses the workspace", async () => {
    await open("people")
    await goTo("Hana Brightwater")
    await app.press("a")
    expect(person("hana").active).toBe(false)
    expect(row()).toContain("Deactivated")
    await app.press("a")
    expect(person("hana").active).toBe(true)
    await goTo("Robin Vale")
    await app.press("a")
    expect(app.ws.me.active).toBe(true)
    expect(app.frame()).toContain("you have to stay active")
  })

  test("a new person needs a handle of their own", async () => {
    await open("people")
    await app.press("c")
    await app.type("Hana Reed")
    await app.press("ctrl+s")
    expect(app.frame()).toContain("The handle hana is already in use")
    await app.press("tab")
    await app.type("hreed")
    await app.press("ctrl+s")
    expect(person("hreed").name).toBe("Hana Reed")
  })
})

test("a template written in the form exists in the workspace, and undo brings a deleted one back", async () => {
  await open("templates")
  const saved = () => app.ws.all("templates").find((template) => template.name === "Small chore")
  await app.press("c")
  await app.type("Small chore")
  await app.press("tab", "tab")
  await app.type("Tidy up ")
  await app.press("tab", "return")
  await app.type("low")
  await app.press("return", "tab", "return")
  await app.type("chore")
  await app.press("return", "tab", "tab", "return")
  await app.type("What is in the way?")
  await app.press("ctrl+s")
  expect(app.ui.get().overlays).toHaveLength(0)
  const chore = app.ws.all("labels").find((label) => label.name === "Chore")!
  expect(saved()).toMatchObject({
    teamId: navigation().id,
    fields: { title: "Tidy up ", priority: 4, labelIds: [chore.id], description: "What is in the way?" },
  })
  await goTo("Small chore")
  await app.press("delete")
  expect(saved()).toBeUndefined()
  await app.press("z")
  expect(saved()).toBeDefined()
})

test("the text of a template survives closing the form, until ctrl+x drops it", async () => {
  await open("templates")
  const before = app.ws.get("templates", app.ws.where("templates", "teamId", navigation().id)[0]!.id)!
  await goTo(before.name)
  await app.press("return", "shift+tab", "return")
  await app.type("Half a thought. ")
  await app.press("escape", "escape")
  await app.press("return")
  expect(app.frame()).toContain("Half a thought.")
  expect(app.frame()).toContain("Not saved yet")
  await app.press("ctrl+x")
  expect(app.frame()).not.toContain("Half a thought.")
  await app.press("ctrl+s")
  expect(app.ws.get("templates", before.id)!.fields).toEqual(before.fields)
})

describe("github", () => {
  /** Opens the section with a sync that ends when the test says so. It covers the screen of the app. */
  const openWithSync = async () => {
    await open("github")
    const pending = Promise.withResolvers<SyncResult>()
    const teams: string[] = []
    const sync: typeof syncTeam = (_ws, teamId) => {
      teams.push(teamId)
      return pending.promise
    }
    await app.run(() => app.ui.open(<SettingsScreen route={settings("github")} sync={sync} />))
    return { pending, teams }
  }

  test("y syncs once, shows that it is busy, and says what it found", async () => {
    const { pending, teams } = await openWithSync()
    expect(teams).toHaveLength(0)
    await app.press("y", "y")
    expect(teams).toEqual([navigation().id])
    expect(app.frame()).toContain("reading")
    await app.run(() => pending.resolve({ repo: navigation().repo!, checked: 12, linked: 2, changed: 1 }))
    expect(app.frame()).toContain("Read 12 pull requests, added 2 new links and refreshed 1 link.")
    expect(app.frame()).toContain("✓ just now")
    expect(app.frame()).not.toContain("reading")
  })

  test("a problem shows as it is, until the repository changes", async () => {
    const { pending } = await openWithSync()
    await app.press("y")
    await app.run(() => pending.reject(new GitHubError("GitHub cannot be reached. Try again")))
    expect(app.frame()).toContain("GitHub cannot be reached. Try again")
    expect(app.frame()).toContain("failed just now")
    await app.press("return")
    await retype("somewhere/else")
    await app.press("return")
    expect(navigation().repo).toBe("somewhere/else")
    expect(app.frame()).not.toContain("failed just now")
  })

  test("m switches whether pull requests move issues", async () => {
    await open("github")
    await app.press("m")
    expect(navigation().repoAutomation).toBe(false)
  })
})

describe("data", () => {
  test("an export holds every row", async () => {
    await open("data")
    const file = join(folder, "backup.json")
    await goTo("Export")
    await app.press("return")
    await retype(file)
    await app.press("return")
    await settle(() => app.frame().includes("Exported"))
    const { tables } = await Bun.file(file).json()
    for (const table of TABLE_NAMES) expect(tables[table]).toHaveLength(app.ws.all(table).length)
  })

  test("a workspace in a file shows where it is", async () => {
    const file = join(folder, "w.db")
    await open("data", { ws: seeded(file) })
    expect(app.frame()).toContain("w.db")
    expect(app.frame()).toMatch(/Size +[\d.]+ [KM]B/)
  })

  test("starting empty asks first, keeps everything after a mistake, and then opens the new workspace", async () => {
    await open("data", { theme: "frost" })
    const before = app.ws.all("issues").length
    await goTo("Empty")
    await app.press("return")
    expect(app.frame()).toContain("Export it first")
    await app.press("escape")
    expect(app.ws.all("issues")).toHaveLength(before)

    await app.press("return", "return")
    await app.type("Orchard")
    await app.press("tab")
    await retype("Ana Reyes")
    await app.press("tab")
    await app.type("Trees")
    await app.press("tab")
    await app.type("1x")
    await app.press("ctrl+s")
    expect(app.frame()).toContain("A team key is 1 to 7 letters and digits")
    expect(app.ws.all("issues")).toHaveLength(before)

    await retype("")
    await app.press("ctrl+s")
    expect(app.ws.all("issues")).toHaveLength(0)
    expect(app.ws.all("teams").map((team) => team.key)).toEqual(["TRE"])
    expect(app.ws.me.name).toBe("Ana Reyes")
    expect(app.ws.setting("theme", "")).toBe("frost")
    expect(app.frame()).toContain("Orchard")
    // No screen of the old workspace is left to go back to.
    expect(app.ui.get().stack).toEqual([settings("data")])
    await app.press("g", "a")
    expect(app.frame()).toContain("Trees")
  })

  test("a workspace made on the first screen has its first cycle at once", async () => {
    app = await openApp({ ws: new Workspace(":memory:") })
    await app.press("j", "return")
    for (const answer of ["Acme", "Bo Li", "Web"]) {
      await app.type(answer)
      await app.press("return")
    }
    await app.press("return")
    expect(app.frame()).toContain("Created the workspace Acme")
    await app.press("g", "c")
    expect(app.frame()).toContain("Cycle 1")
  })

  test("the sample workspace can be loaded over an empty one", async () => {
    await open("data", { ws: seeded(":memory:") })
    await goTo("Sample")
    await app.press("return", "return")
    expect(app.ws.all("issues").length).toBeGreaterThan(100)
    expect(navigation().key).toBe("NAV")
  })
})

function seeded(path: string): Workspace {
  const ws = new Workspace(path)
  createWorkspace(ws, { name: "Orchard", userName: "Ana", teamName: "Trees", teamKey: "TRE" })
  return ws
}

test("every section fits a small terminal, and tab walks through them", async () => {
  await open("appearance", { width: 80, height: 24 })
  const seen: Record<string, string> = {
    appearance: "Beacon",
    teams: "Sensor Hub",
    labels: "Good first issue",
    people: "Yuna Castellan",
    templates: "Hardware failure",
    github: "driftline/hub-firmware",
    data: "Start over",
  }
  for (const [section, text] of Object.entries(seen)) {
    expect(app.ui.route).toEqual(settings(section as SettingsSection))
    expect(app.frame()).toContain(text)
    await app.press("tab")
  }
  await app.press("shift+tab")
  expect(app.ui.route).toEqual(settings("data"))
})
