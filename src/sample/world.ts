// The invented company behind the sample workspace. Driftline makes weather routing for small sailing boats:
// a routing engine, phone and tablet apps, a sensor hub that sits on board, and the services behind them.
// Every person, product and event here is fictional.

import type { Health, Hue, InitiativeStatus, Priority, ProjectStatus } from "../core/schema.ts"

export const WORKSPACE_NAME = "Driftline"

export type TeamKey = "NAV" | "APP" | "HUB" | "OPS"

export const TEAMS: { key: TeamKey; name: string; description: string; hue: Hue; repo: string }[] = [
  {
    key: "NAV",
    name: "Navigation",
    description: "Forecast blending and the routing engine",
    hue: "wheat",
    repo: "driftline/navigator",
  },
  {
    key: "APP",
    name: "Apps",
    description: "Phone, tablet and chart plotter apps",
    hue: "teal",
    repo: "driftline/apps",
  },
  {
    key: "HUB",
    name: "Sensor Hub",
    description: "The box on board: wind, depth, heel and position",
    hue: "clay",
    repo: "driftline/hub-firmware",
  },
  {
    key: "OPS",
    name: "Platform",
    description: "Accounts, forecast delivery and the tools we run on",
    hue: "iris",
    repo: "driftline/platform",
  },
]

/** The first person is the user of the workspace. */
export const PEOPLE = [
  { handle: "robin", name: "Robin Vale", title: "Engineering lead", hue: "wheat", teams: ["NAV", "APP"] },
  { handle: "ines", name: "Ines Okafor", title: "Routing engineer", hue: "moss", teams: ["NAV"] },
  { handle: "tomasz", name: "Tomasz Wren", title: "Forecast scientist", hue: "sky", teams: ["NAV"] },
  { handle: "yuna", name: "Yuna Castellan", title: "Routing engineer", hue: "iris", teams: ["NAV", "OPS"] },
  { handle: "mateo", name: "Mateo Lindqvist", title: "Mobile engineer", hue: "teal", teams: ["APP"] },
  { handle: "priya", name: "Priya Sandoval", title: "Mobile engineer", hue: "rose", teams: ["APP"] },
  { handle: "hana", name: "Hana Brightwater", title: "Product designer", hue: "plum", teams: ["APP", "HUB"] },
  { handle: "jonah", name: "Jonah Adeyemi", title: "Firmware engineer", hue: "clay", teams: ["HUB"] },
  { handle: "freya", name: "Freya Montclair", title: "Hardware engineer", hue: "amber", teams: ["HUB"] },
  { handle: "omar", name: "Omar Haddock", title: "Platform engineer", hue: "sky", teams: ["OPS"] },
  { handle: "lucia", name: "Lucia Fenn", title: "Site reliability", hue: "moss", teams: ["OPS"] },
  { handle: "dev", name: "Dev Marlowe", title: "Customer support", hue: "stone", teams: ["APP", "NAV", "HUB", "OPS"] },
] as const satisfies { handle: string; name: string; title: string; hue: Hue; teams: TeamKey[] }[]

/** Agents that also work in the tracker. */
export const AGENTS = [{ handle: "bosun", name: "Bosun", title: "Triage agent", hue: "iris" }] as const

export type PersonHandle = (typeof PEOPLE)[number]["handle"] | (typeof AGENTS)[number]["handle"]

export const LABELS = [
  { name: "Bug", hue: "clay", group: "Type", team: null },
  { name: "Feature", hue: "teal", group: "Type", team: null },
  { name: "Improvement", hue: "sky", group: "Type", team: null },
  { name: "Chore", hue: "stone", group: "Type", team: null },
  { name: "Customer", hue: "rose", group: null, team: null },
  { name: "Performance", hue: "amber", group: null, team: null },
  { name: "Safety", hue: "clay", group: null, team: null },
  { name: "Good first issue", hue: "moss", group: null, team: null },
  { name: "Solver", hue: "wheat", group: null, team: "NAV" },
  { name: "Forecast data", hue: "sky", group: null, team: "NAV" },
  { name: "Offline", hue: "iris", group: null, team: "APP" },
  { name: "Accessibility", hue: "plum", group: null, team: "APP" },
  { name: "Battery", hue: "moss", group: null, team: "HUB" },
  { name: "Enclosure", hue: "amber", group: null, team: "HUB" },
  { name: "Cost", hue: "wheat", group: null, team: "OPS" },
] as const satisfies { name: string; hue: Hue; group: string | null; team: TeamKey | null }[]

export type LabelName = (typeof LABELS)[number]["name"]

interface ProjectSeed {
  slug: string
  name: string
  summary: string
  hue: Hue
  status: ProjectStatus
  priority: Priority
  lead: PersonHandle
  members: PersonHandle[]
  teams: TeamKey[]
  /** Days from today. */
  start: number | null
  target: number | null
  health: Health | null
  milestones: { name: string; target: number | null }[]
}

export const PROJECTS = [
  {
    slug: "offline-routing",
    name: "Offline routing",
    summary: "Plan and replan a passage with no signal",
    hue: "wheat",
    status: "active",
    priority: 1,
    lead: "robin",
    members: ["ines", "mateo", "priya", "yuna"],
    teams: ["NAV", "APP"],
    start: -52,
    target: 24,
    health: "at_risk",
    milestones: [
      { name: "Solver runs on the phone", target: -18 },
      { name: "Forecast packs", target: 6 },
      { name: "Beta with 40 boats", target: 24 },
    ],
  },
  {
    slug: "ensemble-forecasts",
    name: "Ensemble forecasts",
    summary: "Blend several weather models and show how sure we are",
    hue: "sky",
    status: "active",
    priority: 2,
    lead: "tomasz",
    members: ["ines", "yuna"],
    teams: ["NAV"],
    start: -38,
    target: 45,
    health: "on_track",
    milestones: [
      { name: "Skill scores per model", target: -8 },
      { name: "Blended wind field", target: 14 },
      { name: "Confidence bands in routes", target: 45 },
    ],
  },
  {
    slug: "hub-two",
    name: "Hub 2 hardware",
    summary: "A sensor hub that survives a season on deck",
    hue: "clay",
    status: "active",
    priority: 2,
    lead: "freya",
    members: ["jonah", "hana"],
    teams: ["HUB"],
    start: -80,
    target: 60,
    health: "off_track",
    milestones: [
      { name: "Second board spin", target: -10 },
      { name: "Salt fog test", target: 12 },
      { name: "First 200 units", target: 60 },
    ],
  },
  {
    slug: "night-mode",
    name: "Night watch",
    summary: "A red, dim, one-handed interface for sailing after dark",
    hue: "rose",
    status: "active",
    priority: 3,
    lead: "hana",
    members: ["priya", "mateo"],
    teams: ["APP"],
    start: -20,
    target: 18,
    health: "on_track",
    milestones: [
      { name: "Red palette", target: -4 },
      { name: "One-handed controls", target: 18 },
    ],
  },
  {
    slug: "crew-sharing",
    name: "Crew sharing",
    summary: "Everyone on board sees the same plan",
    hue: "teal",
    status: "planned",
    priority: 3,
    lead: "mateo",
    members: ["omar", "hana"],
    teams: ["APP", "OPS"],
    start: 20,
    target: 80,
    health: null,
    milestones: [
      { name: "Invite and join", target: 45 },
      { name: "Live plan sync", target: 80 },
    ],
  },
  {
    slug: "forecast-delivery",
    name: "Faster forecast delivery",
    summary: "New model runs reach every boat within ten minutes",
    hue: "iris",
    status: "active",
    priority: 2,
    lead: "lucia",
    members: ["omar", "tomasz"],
    teams: ["OPS", "NAV"],
    start: -30,
    target: 9,
    health: "on_track",
    milestones: [
      { name: "Regional caches", target: -6 },
      { name: "Delta downloads", target: 9 },
    ],
  },
  {
    slug: "polar-learning",
    name: "Learned boat polars",
    summary: "Work out how fast your boat really sails from its own log",
    hue: "moss",
    status: "backlog",
    priority: 4,
    lead: "ines",
    members: ["tomasz", "jonah"],
    teams: ["NAV", "HUB"],
    start: null,
    target: null,
    health: null,
    milestones: [],
  },
  {
    slug: "billing-refresh",
    name: "Simpler subscriptions",
    summary: "One plan per boat, and a checkout that works at the dock",
    hue: "amber",
    status: "paused",
    priority: 4,
    lead: "omar",
    members: ["dev"],
    teams: ["OPS"],
    start: -60,
    target: 40,
    health: "at_risk",
    milestones: [{ name: "One plan per boat", target: 40 }],
  },
  {
    slug: "tide-gates",
    name: "Tide gates",
    summary: "Routes that arrive when the tide lets you through",
    hue: "teal",
    status: "completed",
    priority: 2,
    lead: "yuna",
    members: ["ines", "priya"],
    teams: ["NAV", "APP"],
    start: -110,
    target: -34,
    health: "on_track",
    milestones: [
      { name: "Gate data for 60 harbors", target: -70 },
      { name: "Released", target: -34 },
    ],
  },
] as const satisfies ProjectSeed[]

export type ProjectSlug = (typeof PROJECTS)[number]["slug"]
export type MilestoneRef = (typeof PROJECTS)[number]["milestones"][number]["name"]

export const INITIATIVES: {
  name: string
  summary: string
  hue: Hue
  status: InitiativeStatus
  owner: PersonHandle
  /** Days from today. */
  target: number | null
  health: Health | null
  projects: ProjectSlug[]
}[] = [
  {
    name: "Trust the route offshore",
    summary: "A plan you can rely on when nobody can help you",
    hue: "wheat",
    status: "active",
    owner: "robin",
    target: 70,
    health: "at_risk",
    projects: ["offline-routing", "ensemble-forecasts", "tide-gates", "forecast-delivery"],
  },
  {
    name: "A boat that knows itself",
    summary: "Real data from on board makes every route better",
    hue: "clay",
    status: "active",
    owner: "freya",
    target: 150,
    health: "off_track",
    projects: ["hub-two", "polar-learning"],
  },
  {
    name: "Sailing together",
    summary: "Driftline works for the whole crew, day and night",
    hue: "teal",
    status: "planned",
    owner: "hana",
    target: 120,
    health: null,
    projects: ["night-mode", "crew-sharing", "billing-refresh"],
  },
]
