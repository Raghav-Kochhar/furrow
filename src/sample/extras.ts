// The written content of the sample workspace that does not belong to one issue: project descriptions,
// status updates, documents, views, templates and favorites.

import type { Display, FilterRule, Health, Hue, Priority } from "../core/schema.ts"
import type { LabelName, MilestoneRef, PersonHandle, ProjectSlug, TeamKey } from "./world.ts"

export const PROJECT_NOTES: Record<ProjectSlug, string> = {
  "offline-routing": `A skipper 60 miles out has no signal, and that is exactly when the plan stops being right. This project puts the whole planner on the phone: the forecast, the charts and the solver.

## In

- Forecast packs that are chosen and downloaded at the dock
- The same solver on the phone as on our servers, with the same answer
- Replanning from the current position, with the age of the forecast in plain sight

## Out

- Replanning by itself in the background. We need to know what it costs in battery first
- Sharing a plan between two phones. That is **Crew sharing**

## Risks

| Risk | What we do about it |
|---|---|
| Phones with 3 GB of memory close the app on long passages | Drop dead search states, then pack the rest |
| Packs are too big for marina wifi | Resume broken downloads, show the size first |
| Skippers trust an old forecast | Age on every route card |

We are done when 40 boats have replanned at sea without calling us.`,

  "ensemble-forecasts": `Today a route believes one weather model, and shows an arrival time to the minute. Two models that disagree by ten knots look the same to the skipper as two that agree.

**Goal:** one wind field blended from Tern, Skua and Petrel, and a route that says how sure it is.

We work in this order, because each step is useful without the next one:

1. Score every model against buoys, every week
2. Blend them, weighted by how well each did lately
3. Carry the spread through the solver, so an arrival time becomes a range

## Open questions

- How much history do the weights need? Two weeks reacts fast, eight weeks is calmer.
- What do we show when the models disagree completely? A wide band is honest, but nobody can plan with "between noon and midnight".
- Do the gains hold above 25 knots? We have too few samples to say.`,

  "hub-two": `The first hub works well for one summer. Then the button membrane cracks, the charging flap tears and salt gets in. Hub 2 has to last a season on an open deck without anyone looking after it.

| | Hub 1 | Hub 2 |
|---|---|---|
| Salt fog | not tested | 240 hours |
| Battery, normal use | 9 days | 21 days |
| Charging | flap and cable | magnetic pads |
| Factory test | 11 minutes | 4 minutes |

**What stays the same:** the sensors, the mounting holes and the app. Someone who replaces a Hub 1 should need one screwdriver and five minutes.

**Biggest risk:** time. A board change takes four weeks and a mold change takes six. Every open decision about the case has to be closed before we order parts for the first 200 units.`,

  "night-mode": `It takes about 20 minutes to get your night vision back, and one white menu to lose it. Night watch turns the app into something you can use at 3 in the morning, with one hand, in gloves, while holding on.

We build two things. A red palette covers *everything* that can appear on the screen, and a watch screen puts each control under the thumb.

Rules we agreed on:

- [x] No setting to find. It starts at sunset, wherever the boat is
- [x] Rhythm, shape or words next to every color, because red on red says little
- [ ] Every control passes a test with sailing gloves
- [ ] Nothing brighter than the compass light

A separate night chart is not part of this. The same map with other inks has to do.`,

  "crew-sharing": `On most boats one person has the plan, and everyone else asks. Crew sharing puts the same route on every phone on board, and works when none of them has a connection.

## First version

An invite is three words read aloud. The guest types them, sees the name of the boat and follows along. The skipper changes the plan, the others watch.

## Later, maybe

Editing by more than one person, a shared logbook, and family at home.

## What we do not know yet

- How two phones find each other at the dock without a network
- What a guest keeps after leaving the boat. Taking a route away from someone at sea feels wrong
- Whether eight phones syncing at once is a real case or only our worry`,

  "forecast-delivery": `A forecast that arrives three hours late is a worse forecast. When we started, the median boat got a new model run 48 minutes after its release, and boats in the south waited longer.

**Target:** nine out of ten boats have a new run within ten minutes.

How we get there:

- **Regional caches**, so that a boat in the Caribbean does not download from northern Europe. Live in four regions.
- **Delta downloads**, so that a phone fetches only the tiles that changed. The median drops to about a fifth of a full pack.
- **Refusing broken runs.** Fast delivery of a run with holes in it helps nobody.

Not included: new weather models, and a queue of our own. A database table does that job.

The number to watch is the share of boats served within ten minutes, per region and per run.`,

  "polar-learning": `A factory polar describes a new boat with clean sails and a racing crew. The boats we route for are 10 to 20 percent slower, and not evenly slower: tired sails lose most when going upwind.

The hub already records wind, speed and heel once per second. After about thirty days of sailing we should be able to draw the polar that this boat really has.

**Before we start, we need**

- a log export from the hub that keeps every second
- a way to throw out samples recorded under engine
- a view on currents, because a boat in a foul tide looks slow

The first experiment is small: five boats, their logs from last season, and a comparison of planned and real arrival times. If learned polars do not halve the error, we stop there.`,

  "billing-refresh": `A plan belongs to a person today. A couple with one boat pays twice or shares a password, and support spends an hour a day on the result.

We want one plan per boat, used by everyone on board.

> Nobody pays more than before in the first year, and nobody loses access on the day of the move.

**Paused.** Forecast delivery needs the same people. Two things continue meanwhile because they hurt customers now: the double charge when dock wifi drops, and trial extensions that support can grant alone.

When we pick it up again, the first question is who pays when two owners share a boat. The second is how to explain the new price in five sentences.`,

  "tide-gates": `Some harbors and narrows can only be passed for an hour or two around high water. Until this project, a route happily arrived in the middle of the ebb and left the skipper to find out.

A gate is now a timed crossing. The solver can slow down, wait at anchor or go around, and the app explains which of these it chose and why.

**Delivered**

- Gate times for 60 harbors, in two batches
- Waiting as a real option in the route, with a place to do it
- Gates on the chart, colored by whether you can pass now, and the next three openings on the harbor page

**Left out on purpose:** locks and lifting bridges. They follow a timetable and a telephone, not the moon.`,
}

export const MILESTONE_NOTES: Record<MilestoneRef, string> = {
  "Solver runs on the phone": "The full search runs on the phone and gives the same route as the server.",
  "Forecast packs": "Skippers choose, download and resume packs, and the solver reads them.",
  "Beta with 40 boats": "Forty crews replan at sea for two weeks and tell us what went wrong.",
  "Skill scores per model": "A weekly score for each model, by region and lead time.",
  "Blended wind field": "One field from three models, better than the best single one.",
  "Confidence bands in routes": "Arrival times are ranges, and the app shows where the doubt comes from.",
  "Second board spin": "A board that sleeps under 40 microamps and survives a radio start on a low battery.",
  "Salt fog test": "Six units, 240 hours, no water on any board.",
  "First 200 units": "Parts ordered, fixtures ready, and a factory test of four minutes.",
  "Red palette": "Map, menus and dialogs after dark.",
  "One-handed controls": "Every watch control works with one gloved thumb.",
  "Invite and join": "A guest joins a boat with three spoken words.",
  "Live plan sync": "A change on one phone appears on the others within five seconds.",
  "Regional caches": "Packs served from four regions, each with its own off switch.",
  "Delta downloads": "Phones fetch only the tiles that changed.",
  "One plan per boat": "Plans belong to boats, and everyone has been moved.",
  "Gate data for 60 harbors": "Checked opening times, with a source for each.",
  Released: "Live for everyone, with help pages and a short introduction in the app.",
}

export const INITIATIVE_NOTES: Record<string, string> = {
  "Trust the route offshore": `Close to land, a bad plan costs an hour. Offshore it costs a night. This is the work that makes a route worth trusting when there is no signal and nobody to ask.

Four projects answer four questions:

- **Offline routing** - can I still plan out here?
- **Ensemble forecasts** - how sure is this?
- **Faster forecast delivery** - is this the newest forecast there is?
- **Tide gates** - can I get in when I arrive?

We measure it with one number: the share of passages where the real arrival falls inside the range we promised. Today we promise a minute and hit it 11 percent of the time.`,
  "A boat that knows itself": `A route is a guess about a boat we have never met. With good sensors and a season of logs it stops being one.

The hardware comes first. A polar learned from a hub that drifts, resets or fills with salt water is worse than the one from the brochure. So **Hub 2** leads, and **Learned boat polars** starts when 20 boats have sent a month of clean data.`,
  "Sailing together": `Most of our users are not alone on board, but the app thinks they are. This brings in the rest of the crew: the one on watch at night, the guest who joined this morning and the co-owner who pays half.

It starts in earnest when offline routing has reached the beta boats.`,
}

interface UpdateSeed {
  project?: ProjectSlug
  initiative?: string
  /** Days ago. The author is the project lead or the owner of the initiative. */
  ago: number
  health: Health
  body: string
  reactions?: Record<string, PersonHandle[]>
}

export const UPDATES: UpdateSeed[] = [
  {
    project: "offline-routing",
    ago: 44,
    health: "on_track",
    body: `The solver core compiles for the phone and plans a 120 mile passage in 2 seconds. It does not match the server yet: 7 of the 60 test passages come out different, some by an hour.

Yuna is porting, Ines is hunting the differences. Mateo has started on running it without freezing the screen.`,
    reactions: { "🎉": ["ines", "priya"] },
  },
  {
    project: "offline-routing",
    ago: 25,
    health: "on_track",
    body: `Phone and server now agree on all 60 test passages. The search runs in the background, shows its progress and can be stopped.

Next are the forecast packs. The format is still open, and both the app and the solver wait for it, so that is the decision I want first.`,
    reactions: { "🚀": ["mateo", "yuna", "hana"] },
  },
  {
    project: "offline-routing",
    ago: 13,
    health: "at_risk",
    body: `Two things moved us from on track to at risk.

- **Memory.** Passages over 900 miles need more than a 3 GB phone gives us. The app is closed without a message.
- **Pack format.** The review took a week longer than planned, and the reader cannot start before it.

I moved the beta by three weeks. The scope stays the same.`,
    reactions: { "👍": ["priya"] },
  },
  {
    project: "offline-routing",
    ago: 1,
    health: "at_risk",
    body: `Better, but not safe yet. Dropping dead states took the 1,600 mile passage from 1.2 GB to 340 MB, and the target is 250. Packing the states should cover the rest.

The pack format is in its last review. The picker works on my phone, and broken downloads continue where they stopped.

31 of the 40 beta boats have said yes. If the pack reader is not merged within a week, the beta moves again, and I would rather say so now.`,
    reactions: { "👍": ["ines", "yuna", "mateo"], "👀": ["dev"] },
  },
  {
    project: "ensemble-forecasts",
    ago: 32,
    health: "on_track",
    body: `We have started to keep every model run instead of only the newest one. Without that there is nothing to score.

I picked 41 buoys with clean records. Six more looked good on paper and turned out to report in the wrong unit for part of the year.`,
  },
  {
    project: "ensemble-forecasts",
    ago: 16,
    health: "at_risk",
    body: `Scoring takes longer than I planned. The old runs have holes, and a score over a hole is flattering and wrong. I am rebuilding two weeks of data by hand.

That puts the first milestone a few days late. The blend does not depend on the old runs, so Ines and I start on it in parallel.`,
    reactions: { "👍": ["robin"] },
  },
  {
    project: "ensemble-forecasts",
    ago: 4,
    health: "on_track",
    body: `Scores are published every week now, and the first blend beats every single model. Average error in wind speed at 24 hours:

- best single model: 3.1 knots
- blend, weighted by recent error: **2.4 knots**

I make no claim above 25 knots, where I have 19 samples. Next: the seam where the coastal model ends, which you can still see on the map.`,
    reactions: { "🎉": ["ines", "yuna", "robin"], "🚀": ["mateo"] },
  },
  {
    project: "hub-two",
    ago: 58,
    health: "on_track",
    body: `The second board is back from assembly and starts. Sleep current is 38 microamps against a target of 40, so three weeks of battery looks realistic.

One known fault: the charger is stuck at 100 mA. It is a wrong resistor and can be fixed by hand on these ten boards.`,
    reactions: { "🎉": ["jonah", "hana"] },
  },
  {
    project: "hub-two",
    ago: 31,
    health: "at_risk",
    body: `The board is in good shape, but the case is not. The button membrane cracked after 4,000 presses in the cold, so we are changing to a molded part. The mold takes six weeks.

That uses all the slack we had before the salt fog test. The chamber is booked and cannot move, so we test with hand-cut membranes first.`,
  },
  {
    project: "hub-two",
    ago: 6,
    health: "off_track",
    body: `I am calling this off track. Two problems, and either one alone would have been fine.

1. **Salt fog.** Five of six units show corrosion on the wind connector after 96 hours. We are switching to a stainless shell.
2. **Low battery.** Starting Wi-Fi below 3.5 V resets the hub. Firmware can soften it, but the regulator has to change on the next board.

The first 200 units move by three weeks. I would rather ship late than replace them in spring.`,
    reactions: { "👍": ["jonah", "hana", "robin"], "👀": ["dev"] },
  },
  {
    project: "night-mode",
    ago: 17,
    health: "on_track",
    body: `We start with the palette, not the layout. I looked at our symbols through a red filter, and 23 of them disappear, among them the one for isolated rocks. So this is a redraw and not a color swap.

Priya and Mateo join after the plotter work.`,
    reactions: { "❤️": ["priya"] },
  },
  {
    project: "night-mode",
    ago: 9,
    health: "on_track",
    body: `All 60 map symbols are redrawn, and all of them can be told apart in red on the oldest plotter. The app switches at sunset by itself, using the position of the boat.

What remains for the palette are menus and dialogs. They still open in bright white, which is worse than before because your eyes have adapted.`,
    reactions: { "🎉": ["mateo", "robin"] },
  },
  {
    project: "night-mode",
    ago: 2,
    health: "on_track",
    body: `I took the watch screen out in 20 knots at night. Holding a button to silence the alarm works with gloves. The mirror switch for left-handed use was too easy to hit, so it moves.

Menus and dialogs are in review. I still need two people with sailing gloves for a test. Coffee is on me.`,
    reactions: { "😄": ["jonah", "dev"], "👍": ["priya"] },
  },
  {
    project: "forecast-delivery",
    ago: 27,
    health: "on_track",
    body: `First real measurement: half of all boats wait 48 minutes or longer for a new run. Of that, 9 minutes is our own processing. The rest is distance and retries.

So caches come first and smaller downloads second. I chose four regions from the downloads of last season.`,
  },
  {
    project: "forecast-delivery",
    ago: 12,
    health: "on_track",
    body: `Two caches carry real traffic, and the other two follow this week. A pack in the Caribbean takes 9 seconds, down from 74.

Omar has the first list of changed tiles. On an ordinary day only a quarter of a pack is new, so delta downloads are worth the effort.`,
    reactions: { "🚀": ["omar", "tomasz", "robin"] },
  },
  {
    project: "forecast-delivery",
    ago: 3,
    health: "on_track",
    body: `All four regions are live, and 93% of boats had the noon run within ten minutes. The target was 90.

One exception: night runs reached the south 25 minutes late, because a cost export used the same storage. The export has moved. I want two clean nights before I believe it.

Delta downloads are behind a switch, one region at a time. They finish next week if the fallback to a full pack holds up.`,
    reactions: { "🎉": ["dev", "robin", "omar"], "👍": ["tomasz"] },
  },
  {
    project: "billing-refresh",
    ago: 51,
    health: "on_track",
    body: `I read 140 support conversations about payments with Dev. In 61 of them the real question was "why do we both have to pay for one boat?"

That settles the direction: one plan per boat. We are writing down the rules for the move before touching any code.`,
    reactions: { "👍": ["dev", "lucia"] },
  },
  {
    project: "billing-refresh",
    ago: 27,
    health: "at_risk",
    body: `I am pausing this. Forecast delivery needs me for the next weeks, and doing both means doing both badly.

The target date is still on the page, but I do not expect to meet it unless we restart within a month. Fixes for people who are charged wrongly go on as before. Dev knows what to answer if someone asks about boat plans.`,
    reactions: { "👍": ["robin", "lucia"] },
  },
  {
    project: "tide-gates",
    ago: 82,
    health: "on_track",
    body: `The first 30 harbors are in, each with a source we can point to. The solver treats a gate as a crossing with opening hours and finds sensible routes through it.

It cannot wait yet. If the gate is shut, it sails circles outside, which is funny exactly once.`,
    reactions: { "😄": ["ines", "robin", "dev"] },
  },
  {
    project: "tide-gates",
    ago: 60,
    health: "at_risk",
    body: `Waiting at anchor works. Now the data worries me: 9 of the 30 new harbors publish their times by hand, and two of them disagree with their own notice board.

Tomasz is calling the harbor offices. If that takes more than a week, we release with 51 harbors and add the others later.`,
  },
  {
    project: "tide-gates",
    ago: 34,
    health: "on_track",
    body: `Released to everyone, with all 60 harbors. In the first two days 410 boats planned a route through a gate, and 38 of them were told to wait or to leave later.

The best message so far: "It told me to have lunch first. It was right." Thank you, Tomasz, for 14 phone calls.`,
    reactions: { "🎉": ["ines", "tomasz", "priya", "robin", "hana"], "❤️": ["dev"] },
  },
  {
    initiative: "Trust the route offshore",
    ago: 33,
    health: "on_track",
    body: `Tide gates are out and people use them. The solver runs on a phone and agrees with the server. Forecast delivery and the ensemble work both started on time.

The next six weeks decide this one, because offline routing needs packs, and packs need delivery. I will keep those two teams talking.`,
    reactions: { "👍": ["lucia", "yuna"] },
  },
  {
    initiative: "Trust the route offshore",
    ago: 5,
    health: "at_risk",
    body: `Three of four projects are where they should be. Offline routing is not: memory on older phones and the pack format cost us three weeks, and the beta sits at the end of that chain.

Yuna and I work on nothing else until the solver fits. The good news is the ensemble, which will make the beta worth waiting for.`,
    reactions: { "👍": ["tomasz", "yuna"] },
  },
  {
    initiative: "A boat that knows itself",
    ago: 36,
    health: "at_risk",
    body: `The new board does everything we hoped. The case costs us time, first the button membrane and now the charging port.

Learned polars have not started, and that is fine. Jonah has written down the log format, so the data we collect this winter will still be useful then.`,
  },
  {
    initiative: "A boat that knows itself",
    ago: 5,
    health: "off_track",
    body: `Hub 2 is late, and everything here depends on it. Corrosion in the salt fog test and resets on a low battery push the first 200 units back by three weeks.

I looked for something to cut and found nothing that would not come back as a warranty case. Learned polars can start with logs from the first hub, so Ines does not have to wait for me.`,
    reactions: { "👍": ["ines", "jonah"] },
  },
]

interface DocumentSeed {
  title: string
  hue: Hue
  project?: ProjectSlug
  initiative?: string
  team?: TeamKey
  by: PersonHandle
  editedBy?: PersonHandle
  /** Days ago. */
  created: number
  updated: number
  body: string
}

export const DOCUMENTS: DocumentSeed[] = [
  {
    title: "How the solver scores a route",
    hue: "wheat",
    team: "NAV",
    by: "ines",
    editedBy: "robin",
    created: 96,
    updated: 8,
    body: `The solver looks for the route with the lowest *cost*. Cost is counted in seconds, so every rule has to answer one question: how many seconds is this worth to a skipper?

## The sum

\`\`\`
cost = sailing time
     + tacks * tack_loss
     + sailing time in rough water * discomfort
     + waiting time * 0.6
\`\`\`

| Term | Default | Where it comes from |
|---|---|---|
| \`tack_loss\` | 25 to 90 s | Length and weight of the boat |
| \`discomfort\` | 0.4 | Waves above 70% of the skipper's limit |
| waiting | 0.6 | An hour at anchor is nicer than an hour at sea |

## Limits are not costs

Some things have no price. A leg is thrown away, however fast it is, when

- the depth at the time of arrival is less than draft plus margin
- the waves are above the skipper's limit
- the wind is above the highest wind in the boat's polar, with gusts included

We tried a very high cost for shallow water once. On a long passage the solver found a way to afford it.

## Keeping the plan still

A new route replaces the old one only when it saves more than 1% of the time left, capped at 15 minutes. If the old route has become unsafe, it goes at once.

## Before you change a number

1. Run the 60 test passages.
2. Look at every route that moved by more than ten minutes. *Look* at it, on a chart.
3. Write one sentence here on why the new number is better.`,
  },
  {
    title: "Forecast pack format, version 3",
    hue: "sky",
    project: "offline-routing",
    by: "yuna",
    created: 21,
    updated: 2,
    body: `A pack holds the forecast for one sea area in one file. A phone has to read it with little memory, and check it without a connection.

## Layout

\`\`\`
header    magic "DPK3", version, area, hours, checksum
sources   model name, run time, weight       (one row per model)
index     offset, length, hash               (one row per block)
blocks    16 x 16 cells x 12 hours, compressed one by one
\`\`\`

## Fields

| Field | Stored as | Step |
|---|---|---|
| Wind, east and north | 16-bit integer | 0.1 knots |
| Gust | 16-bit integer | 0.1 knots |
| Wave height | 16-bit integer | 0.05 m |
| Current, east and north | 16-bit integer | 0.05 knots |

The value \`-32768\` means "no data". Never replace it with zero, and never fill it from the hour before.

## Why blocks

The solver moves forward in time through a small area. With blocks it reads about 6% of a week-long pack for a coastal passage. Delta downloads use the same index: if the hash is the same, the phone already has the block.

## Sizes

An area of 600 by 600 miles for seven days is 81 MB as plain numbers and 11 MB as a pack.

## Still open

- [x] List every source model with its run time
- [x] Hash per block
- [ ] Block length: 12 hours for now, because 6 makes packs 9% larger
- [ ] What an old app shows when it meets version 4`,
  },
  {
    title: "Salt fog test plan",
    hue: "clay",
    project: "hub-two",
    by: "freya",
    editedBy: "jonah",
    created: 48,
    updated: 5,
    body: `Six hubs spend 240 hours in a chamber at 35 °C with a 5% salt spray. That is roughly a season on an open deck, without the sunshine.

## Units

| Unit | Difference |
|---|---|
| 1, 2 | As built |
| 3 | As built, spare for the mid-test teardown |
| 4 | Screws at the low end of the torque range |
| 5 | Screws at the high end |
| 6 | Charged through the pads twice a day |

## At every stop

Stops are at 48, 96, 168 and 240 hours. Rinse with fresh water, dry for an hour, then

1. Photograph all sides against the gray card
2. Measure contact resistance on every pin
3. Start the hub and compare wind and depth with the reference
4. Note anything that looks new, even if it works

## Pass

- [ ] All six units start and report at 240 hours
- [ ] No contact above 25 mΩ
- [ ] No salt inside, on any board

One unit that fails means the test fails. We have six units, and "five out of six" would be 33 angry skippers in the first 200.

## If we have to stop

The chamber is booked without a gap after us. Swap single parts at a stop and write down the hour, but do not restart the clock for the other units.`,
  },
  {
    title: "Designing for night eyes",
    hue: "rose",
    project: "night-mode",
    by: "hana",
    created: 19,
    updated: 7,
    body: `Eyes need about 20 minutes to adapt to the dark and one second to lose it again. Everything on this page follows from that.

## Principles

**1. Dark is not enough.** A black screen with white text still ruins night vision. We use red light only, and as little of it as possible.

**2. Color has nothing left to say.** In red, a warning looks like everything else. Use shape, size, words or rhythm.

**3. One thumb.** The other hand holds the boat. Nothing to tap in the top third, targets of 64 points, 12 points between them.

**4. Slow is safe.** Hold to silence an alarm. A wave can tap a button, but it cannot hold one for a second.

**5. No surprises.** If the next screen is bright and we cannot change it, say so first.

## Checking your work

- [ ] Look at it in a dark room, ten minutes after turning off the light
- [ ] Look at it again on the oldest plotter, at the lowest brightness
- [ ] Use it with the thick gloves from the box next to the printer
- [ ] Ask someone who has not seen it what the most important thing on the screen is

> I don't want a pretty screen at three in the morning. I want to know if I can go back to staring at the sea.
>
> A skipper, after a delivery trip`,
  },
  {
    title: "Incident review: six nights without an accounts backup",
    hue: "iris",
    team: "OPS",
    by: "lucia",
    editedBy: "omar",
    created: 94,
    updated: 90,
    body: `**What happened.** The nightly backup skipped the accounts database for six nights and reported success each time.

**Who was affected.** Nobody. If we had lost that database in those six days, 6,200 boats would have had to register again.

## Timeline

| When | What |
|---|---|
| Day 0 | We rename the accounts database during a cleanup |
| Night 0 | The job looks for the old name, prints "not found, skipping" and ends with success |
| Day 6, 10:20 | Omar opens the log for another reason and reads it |
| Day 6, 10:35 | Backup by hand has started |
| Day 6, 11:05 | Backup is complete and checked |

## Why it was possible

- The job treated a missing database as normal. That made sense years ago, when some of them were optional.
- We had an alert for a failed backup, and none for a small one.
- The rename had a checklist. Backups were not on it.

## What we changed

- [x] A missing database fails the job
- [x] The job compares its list with what is on the server, and complains about anything it does not know
- [x] An alert when a backup is 20% smaller than the day before
- [ ] Restore a full backup once per season, by someone who did not write the steps

## What went well

Omar read a log that said "success" to the end. We cannot plan for that, but we can be grateful.`,
  },
  {
    title: "On call: the first ten minutes",
    hue: "moss",
    team: "OPS",
    by: "lucia",
    created: 72,
    updated: 11,
    body: `You were woken up. Breathe, get some water, then start here. You do not have to fix it alone, and you do not have to fix it completely before morning.

## 1. Is anyone at sea affected?

Open the delivery page and look at the age of the newest run per region.

- **Under 7 hours everywhere:** boats have a usable forecast. You have time.
- **Older in one region:** turn off that cache. The app goes to the origin by itself, only slower.
- **Older everywhere:** a model feed has stalled. Go to step 3.

\`\`\`
drift cache status
drift cache off south
\`\`\`

## 2. Tell people

Change the status page within ten minutes, even if all you know is "we are looking at it". Dev reads it first thing and answers from it.

## 3. The usual suspects

| You see | It is probably | Do this |
|---|---|---|
| \`origin busy\` in the cache log | Another job reads the same storage | Stop the export and restart the warm-up |
| No new run for 7 hours | The feed has stalled | Switch to the second source |
| Many failed sign-ins | One broken script | Block that address and check again |

## 4. Before you go back to bed

- [ ] Write three lines in the channel: what, since when, what you did
- [ ] If you were awake for more than an hour, start late tomorrow. That is a rule, not an offer

Call the second person whenever you are unsure. Nobody here has ever been annoyed by that call.`,
  },
  {
    title: "Release notes for the beta crews",
    hue: "teal",
    project: "offline-routing",
    by: "dev",
    editedBy: "robin",
    created: 10,
    updated: 1,
    body: `Thank you for sailing with an unfinished app. Please keep your usual way of navigating next to it.

## New in beta 4

- **Choose your own forecast pack.** Draw the area from your route, pick 3, 5 or 7 days, and see the size before you start.
- **Broken downloads continue.** If the marina wifi drops, the app picks up where it stopped.
- **Stop a search.** Changed your mind? Tap the progress line.

## Fixed

- The app no longer crashes after a download that was cut off.
- Below 20% battery the search pauses and asks first.

## Not working yet

| What | Until then |
|---|---|
| Passages over 900 miles on phones with 3 GB of memory | Split the passage in two |
| Replan in airplane mode does nothing | Only turn off mobile data |
| Expired packs stay on the phone | Delete them under **Packs** |

## What we would love to hear

1. Did the route on the phone make sense where you were?
2. Was the arrival time right? If not, by how much?
3. What did you do when the app and your own judgment disagreed?

Write to Dev with the name of your boat. Bad news is welcome, and screenshots are even better.`,
  },
  {
    title: "What nine sailors told us about planning offshore",
    hue: "plum",
    initiative: "Trust the route offshore",
    by: "hana",
    editedBy: "dev",
    created: 64,
    updated: 57,
    body: `Dev and I talked to nine skippers who each spent at least one night at sea this season. Five sail as a couple, two with changing crew, and two alone.

## What we heard

**They plan twice.** Everyone makes a plan at home and a second one at the dock. The second one happens under pressure, with bad wifi and someone asking about dinner.

**They do not believe the arrival time.** Seven of nine add their own margin, between 10% and "I double it".

> It says 04:12. Who are they kidding? Tell me *before breakfast* and I believe you.

**Without signal they stop planning.** Six keep sailing the old route even when the wind has clearly changed.

> I know it is wrong. But it's the last thing I had that looked official.

**They want a reason.** All nine asked why the app avoids an area. Four had ignored a good route because they did not understand it.

## What surprised us

Nobody asked for more weather data. Three asked for less.

## What we do with it

| Finding | Where it goes |
|---|---|
| No planning without signal | Offline routing |
| Arrival times look too exact | Ensemble forecasts, as a range |
| Avoided areas need a reason | Navigation backlog |
| The dock is a bad place for questions | Pack picker: three choices, no more |

Nine people are not a survey. But when seven out of nine say the same thing without being asked, we should listen.`,
  },
  {
    title: "Decision: a stainless shell for the wind connector",
    hue: "amber",
    project: "hub-two",
    by: "freya",
    created: 4,
    updated: 3,
    body: `**Status:** decided. **Asked:** Jonah, Hana. **Can be changed until:** we order parts for the first 200 units.

## Situation

After 96 hours of salt fog, five of six units have corrosion on the wind connector. The plating wears off at the thread and the zinc below it dissolves. The pins are fine.

## Options

| | Zinc, thicker plating | Glass-filled plastic | Stainless |
|---|---|---|---|
| Cost per unit | +0.55 | -0.40 | +2.10 |
| Corrosion | later, not never | none | none expected |
| Thread fails at | over 6 Nm | 1.9 Nm | over 6 Nm |
| Delivery | 5 weeks | 2 weeks | 3 weeks |

A tired person with pliers reaches 3 Nm. We measured it, with Jonah as the tired person.

## Decision

Stainless. It adds 420 to the first 200 units, which is less than sending out nine replacements.

## What follows

- [x] Two units with stainless shells are in the chamber
- [ ] Check that the shell does not disturb the compass
- [ ] Update the drawing and the parts list
- [ ] Tell the assembly partner about the new tightening torque

## We would think again if

the shell moves the compass by more than one degree, or delivery slips beyond four weeks.`,
  },
]

interface ViewSeed {
  name: string
  description: string
  hue: Hue
  team?: TeamKey
  by: PersonHandle
  /** Labels are given by name and projects by slug. */
  rules: FilterRule[]
  display: Partial<Display>
}

const OPEN: FilterRule = { field: "category", op: "not", values: ["completed", "canceled"] }

export const VIEWS: ViewSeed[] = [
  {
    name: "Navigation this cycle",
    description: "The current cycle of the routing team as a board, for the morning call",
    hue: "wheat",
    team: "NAV",
    by: "robin",
    rules: [{ field: "cycle", op: "is", values: ["current"] }],
    display: {
      layout: "board",
      groupBy: "status",
      completed: "all",
      props: ["id", "priority", "labels", "estimate", "due", "links", "assignee"],
    },
  },
  {
    name: "Act on this first",
    description: "Urgent and high priority work in every team, by the person who has it",
    hue: "clay",
    by: "robin",
    rules: [OPEN, { field: "priority", op: "is", values: ["1", "2"] }],
    display: { groupBy: "assignee", subGroupBy: "priority", orderBy: "due" },
  },
  {
    name: "Stuck",
    description: "Everything that waits for another issue to finish",
    hue: "amber",
    by: "robin",
    rules: [OPEN, { field: "relation", op: "is", values: ["blocked"] }],
    display: { groupBy: "project", orderBy: "priority" },
  },
  {
    name: "Due in the next seven days",
    description: "Late work and everything that is due within a week",
    hue: "rose",
    by: "lucia",
    rules: [OPEN, { field: "due", op: "before", values: ["+8d"] }],
    display: { groupBy: "team", orderBy: "due" },
  },
  {
    name: "Bugs that customers reported",
    description: "What Dev hears about, from the first report to the fix",
    hue: "plum",
    by: "dev",
    rules: [
      { field: "label", op: "is", values: ["Bug"] },
      { field: "label", op: "is", values: ["Customer"] },
    ],
    display: { groupBy: "status", orderBy: "updated", completed: "month" },
  },
  {
    name: "Needs an estimate",
    description: "Accepted work that nobody has sized yet",
    hue: "stone",
    by: "yuna",
    rules: [
      { field: "category", op: "is", values: ["backlog", "unstarted", "started"] },
      { field: "estimate", op: "is", values: ["none"] },
    ],
    display: { groupBy: "team", orderBy: "created" },
  },
  {
    name: "Finished this week",
    description: "What to be happy about on Friday, by person",
    hue: "moss",
    by: "hana",
    rules: [{ field: "category", op: "is", values: ["completed"] }],
    display: { groupBy: "assignee", orderBy: "updated", completed: "week" },
  },
  {
    name: "Road to the offline beta",
    description: "Open work on offline routing: a column per milestone, a lane per person",
    hue: "teal",
    by: "robin",
    rules: [OPEN, { field: "project", op: "is", values: ["offline-routing"] }],
    display: {
      layout: "board",
      groupBy: "milestone",
      subGroupBy: "assignee",
      props: ["id", "status", "priority", "estimate", "due", "links"],
    },
  },
]

interface FieldsSeed {
  title: string
  body: string
  priority: Priority
  labels: LabelName[]
  project?: ProjectSlug
  size?: 1 | 2 | 3 | 5 | 8
}

export const TEMPLATES: { team: TeamKey; name: string; description: string; fields: FieldsSeed }[] = [
  {
    team: "APP",
    name: "Bug report",
    description: "Something in an app does not do what it should",
    fields: {
      title: "",
      priority: 3,
      labels: ["Bug"],
      body: `What goes wrong, in one sentence, from the point of view of the sailor.

## Steps

1. Where do you start?
2. What do you do?
3. What do you see?

## Expected

What should have happened instead?

## Where it happens

- App version:
- Phone, tablet or plotter:
- With or without a connection:

## How bad is it?

Could this mislead somebody at sea? If so, add the Safety label and set the priority to urgent.`,
    },
  },
  {
    team: "HUB",
    name: "Hardware failure",
    description: "A hub came back or failed on the bench",
    fields: {
      title: "Hub failed: ",
      priority: 2,
      labels: ["Bug"],
      project: "hub-two",
      body: `## Unit

- Serial number:
- Board revision and firmware:
- Months in use, and where it was mounted:

## What it does

Light pattern, what the app shows, and when it started.

## Before you open it

- [ ] Photos of all six sides
- [ ] Battery voltage
- [ ] Log copied, if it still starts

## What you found inside

Water, salt, cracks, loose parts. A photo is better than a description.

## One unit or all of them?

Is there a reason to think that others will fail in the same way?`,
    },
  },
  {
    team: "NAV",
    name: "Experiment",
    description: "A question to answer with data before building anything",
    fields: {
      title: "Find out whether ",
      priority: 3,
      labels: ["Solver"],
      size: 3,
      body: `## Question

One question that can be answered with yes, no or a number.

## Why now

Which decision waits for the answer?

## Method

Which passages, boats or runs do you use, and what do you compare them with?

## It worked if

Write the number down *before* you start.

## Time limit

Stop after this many days, even without an answer:

## Result

Fill this in at the end, also when the answer is no.`,
    },
  },
  {
    team: "OPS",
    name: "Customer request",
    description: "Something a customer asked for, in their own words",
    fields: {
      title: "",
      priority: 0,
      labels: ["Customer"],
      body: `> Paste what the customer wrote. Leave out names and email addresses.

## Who is asking

Kind of boat, where they sail, and how long they have been with us.

## What they are trying to do

The problem behind the request, which is often a different one.

## What they do today

Is there a way around it? How annoying is it?

## Who else

How many others have asked, and did we promise anybody an answer?`,
    },
  },
]

export const DRAFT: { team: TeamKey; fields: FieldsSeed } = {
  team: "NAV",
  fields: {
    title: "Tell the skipper when a new forecast changes the plan",
    priority: 3,
    labels: ["Feature"],
    size: 3,
    body: `After a new run we compare the old plan with the new forecast anyway. If arrival moves by more than an hour, or a leg goes over the wave limit, the app should say so.

To decide:

- What counts as a change worth a message?
- `,
  },
}

export const FAVORITES: { kind: "project" | "view" | "document" | "cycle"; name: string }[] = [
  { kind: "project", name: "offline-routing" },
  { kind: "project", name: "ensemble-forecasts" },
  { kind: "view", name: "Act on this first" },
  { kind: "document", name: "How the solver scores a route" },
  // The current cycle of this team.
  { kind: "cycle", name: "NAV" },
]
