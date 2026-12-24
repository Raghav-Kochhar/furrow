import type { IssueSeed } from "./types.ts"

export const NAV_ISSUES: IssueSeed[] = [
  // In progress and in review
  {
    title: "Route cuts across the Vennor shoal at low water",
    ref: "shoal-cut",
    status: "progress",
    priority: 1,
    who: "ines",
    by: "dev",
    size: 3,
    labels: ["Bug", "Safety", "Customer"],
    cycle: 0,
    due: 1,
    body: `A customer with 1.9 m draft was routed over the shoal south of Cape Vennor, two hours before low water. They saw it on the chart and went around.

**Steps**

1. Set draft to 1.9 m and the safety margin to 1.0 m
2. Plan Port Elsby to Skerrow Sound, leaving three hours after high water
3. Look at the fourth leg

**Expected:** the route stays outside the 5 m line, because the shoal has only 1.9 m of water when we get there.

**Actual:** the route crosses it. The depth check adds the tide height at *departure*, not at the time the boat reaches the leg.

| | Charted | Tide | Total |
|---|---|---|---|
| At departure | 1.4 m | 2.2 m | 3.6 m |
| On arrival | 1.4 m | 0.5 m | 1.9 m |

We need 2.9 m.`,
    comments: [
      {
        by: "ines",
        text: "Reproduced. The tide lookup is cached per leg, and the cache key has the position but not the time. Whoever asks first wins, and that is always the departure.",
        after: 2,
        reactions: { "👀": ["robin", "yuna"] },
      },
      {
        by: "robin",
        text: "How long has this been live?",
        after: 1,
        replies: [
          {
            by: "ines",
            text: "Since we started caching tides, so about five weeks. Only passages over water shallower than draft + margin + tidal range are affected.",
            after: 1,
          },
          {
            by: "yuna",
            text: "I checked last month's plans: 212 of 48,300 cross a cell like that. Small number, but each one is a boat.",
            after: 3,
            reactions: { "👍": ["robin", "dev"] },
          },
        ],
      },
      {
        by: "ines",
        text: "@robin fix is written: the key now includes the tide hour, and the check uses the lowest water within 30 minutes of arrival. The cache hit rate falls from 94% to 81%, which I can live with. Adding the customer's passage to the regression set before I open the pull request.",
        after: 18,
        reactions: { "🚀": ["dev"] },
      },
      {
        by: "dev",
        text: "Thanks. I'll write to all 212 skippers once it ships, not only the one who complained.",
        after: 2,
        reactions: { "👍": ["ines", "robin", "yuna"] },
      },
    ],
  },
  {
    title: "Settle the file format for offline forecast packs",
    ref: "pack-format",
    status: "review",
    priority: 2,
    who: "yuna",
    by: "robin",
    size: 5,
    labels: ["Feature", "Forecast data"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    due: -1,
    blocks: ["pack-reader"],
    relates: ["pack-days"],
    pr: { number: 518, state: "open", checks: "passing", review: "required" },
    body: `A pack holds everything the solver needs for one sea area: wind, gusts, waves and current. For 600 by 600 miles and seven days that is 81 MB as plain floats, so the layout matters.

### Options

- **One file per hour.** Easy to update, but the solver opens 168 files for a week.
- **One file, hour by hour.** Simple to write. Reading one place over time touches the whole file.
- **One file in blocks** of 16 by 16 cells by 12 hours, with an index at the front. The solver reads only the blocks near the route.

### Proposal

The third one. Values are 16-bit integers with a scale per field, and each block is compressed on its own. Our test area comes to 11 MB, and a cold read of one block takes 0.4 ms on the oldest phone we support.

The header carries a format version, the model run time and a checksum.`,
    comments: [
      {
        by: "tomasz",
        text: "Please keep the *run time of every source model*, not just the newest one. Once we blend, a pack can mix a 6-hour-old coastal run with a fresh global one, and I need to know that when a skipper sends us a strange route.",
        after: 5,
        replies: [
          {
            by: "yuna",
            text: "Good catch. The header now has a list of model name, run time and weight.",
            after: 3,
            reactions: { "👍": ["tomasz"] },
          },
        ],
      },
      {
        by: "omar",
        text: "From the delivery side: if a new run changes 30% of the blocks, can we send only those?",
        after: 20,
        replies: [
          {
            by: "yuna",
            text: "Yes. Blocks are independent and the index has a hash for each one. That was half the reason for choosing blocks.",
            after: 1,
            reactions: { "🎉": ["omar", "lucia"] },
          },
        ],
      },
      {
        by: "yuna",
        text: "@robin ready for you. The part I am least sure of is the 12-hour block length. 6 hours reads faster but the pack grows by 9%.",
        after: 22,
      },
      {
        by: "robin",
        text: "12 is fine. Download size hurts at the dock, half a millisecond hurts nobody. Reading the rest tonight.",
        after: 6,
        reactions: { "👍": ["yuna"] },
      },
    ],
    subs: [
      {
        title: "Compare three compression schemes on real wind grids",
        status: "done",
        priority: 3,
        who: "yuna",
        size: 3,
        labels: ["Chore"],
        project: "offline-routing",
        milestone: "Forecast packs",
        cycle: 0,
        took: 4,
        pr: { number: 509, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Quantize wind to a tenth of a knot",
        status: "review",
        priority: 3,
        who: "ines",
        size: 2,
        labels: ["Improvement", "Forecast data"],
        project: "offline-routing",
        milestone: "Forecast packs",
        cycle: 0,
        pr: { number: 520, state: "open", checks: "passing", review: "approved" },
      },
      {
        title: "Put a checksum and version in the pack header",
        status: "ready",
        priority: 3,
        who: "yuna",
        size: 1,
        labels: ["Feature"],
        project: "offline-routing",
        milestone: "Forecast packs",
        cycle: 0,
      },
    ],
  },
  {
    title: "Solver runs out of memory on ocean passages",
    ref: "solver-memory",
    status: "progress",
    priority: 2,
    who: "robin",
    by: "mateo",
    size: 5,
    labels: ["Bug", "Performance", "Solver"],
    project: "offline-routing",
    milestone: "Beta with 40 boats",
    cycle: 0,
    due: 3,
    blocks: ["replan"],
    body: `On phones with 3 GB of memory the system kills the app when a passage is longer than about 900 miles. The skipper sees the app close, with no message.

Peak memory of the solver alone, 1 hour time step:

| Passage | States kept | Peak |
|---|---|---|
| 120 miles | 0.4 million | 38 MB |
| 450 miles | 2.9 million | 171 MB |
| 900 miles | 8.8 million | 498 MB |
| 1,600 miles | 21 million | 1.2 GB |

We keep every state we ever visited so that we can trace the route back at the end. Most of them can never be part of the answer: they are behind the front and nothing points to them.

**Target:** 1,600 miles under 250 MB, and no more than 10% slower.`,
    comments: [
      {
        by: "mateo",
        text: "The limit before the system steps in is roughly 420 MB on the 3 GB phones, less if the camera was open just before.",
        after: 3,
      },
      {
        by: "robin",
        text: "First cut: drop states that no live state descends from, once every 12 steps. 1,600 miles goes from 1.2 GB to 340 MB, and the routes are identical on all 60 test passages.",
        after: 26,
        reactions: { "🎉": ["mateo", "ines"], "👀": ["yuna"] },
      },
      {
        by: "yuna",
        text: "Nice. The rest is probably padding: a state is 56 bytes and holds about 22 bytes of information. @robin shall I take the packing while you finish the sweep?",
        after: 4,
        replies: [
          {
            by: "robin",
            text: "Yes please. I'd rather have two small changes than one clever one.",
            after: 1,
            reactions: { "👍": ["yuna"] },
          },
        ],
      },
    ],
    subs: [
      {
        title: "Measure peak memory on four older phones",
        status: "done",
        priority: 2,
        who: "robin",
        size: 2,
        labels: ["Chore", "Performance"],
        project: "offline-routing",
        milestone: "Beta with 40 boats",
        cycle: -1,
        took: 2,
      },
      {
        title: "Drop dead branches while the search is running",
        status: "progress",
        priority: 2,
        who: "yuna",
        size: 3,
        labels: ["Improvement", "Solver"],
        project: "offline-routing",
        milestone: "Beta with 40 boats",
        cycle: 0,
        pr: { number: 523, state: "draft", checks: "pending" },
      },
      {
        title: "Pack a search state into 24 bytes",
        status: "ready",
        priority: 3,
        who: "yuna",
        size: 3,
        labels: ["Improvement", "Performance", "Solver"],
        project: "offline-routing",
        milestone: "Beta with 40 boats",
        cycle: 0,
      },
    ],
  },
  {
    title: "Stop the route flipping between two equal tacks",
    ref: "tack-flip",
    status: "review",
    priority: 2,
    who: "robin",
    by: "priya",
    size: 2,
    labels: ["Bug", "Solver", "Customer"],
    cycle: 0,
    due: 0,
    pr: { number: 521, state: "open", checks: "passing", review: "approved" },
    body: `When the destination is dead upwind, starting on port or on starboard costs nearly the same. Each replan picks whichever is a few seconds faster, so the plan on screen mirrors itself every few minutes. One skipper called it "a windscreen wiper".

From the log of a 31 hour beat:

\`\`\`
14:02  first tack port       eta 21:14:10
14:07  first tack starboard  eta 21:13:52
14:12  first tack port       eta 21:13:40
14:17  first tack starboard  eta 21:13:31
\`\`\`

The fix scores the plan we already have against the new forecast, and replaces it only if the new one saves more than 1% of the time left, or if the old one has become unsafe.`,
    comments: [
      {
        by: "ines",
        text: "I'd use a fixed two minutes. A percentage means we ignore a 20 minute gain on a long passage, and people do notice 20 minutes.",
        after: 7,
      },
      {
        by: "tomasz",
        text: "On a 31 hour passage the forecast itself is worth plus or minus an hour. Twenty minutes is noise. I'm for the percentage.",
        after: 2,
      },
      {
        by: "robin",
        text: "Tried both on the 60 test passages:\n\n- fixed 2 minutes: 9 flips\n- 1% of time left: 1 flip\n- 1%, at most 15 minutes: 2 flips\n\nGoing with the last one. It covers Ines's case and still sits below the noise.",
        after: 21,
        reactions: { "👍": ["ines", "tomasz"], "🚀": ["priya"] },
      },
      { by: "ines", text: "Happy with that. Approved.", after: 3 },
    ],
  },
  {
    title: "Blend three weather models into one wind field",
    ref: "blend",
    status: "progress",
    priority: 2,
    who: "tomasz",
    by: "tomasz",
    size: 8,
    labels: ["Feature", "Forecast data"],
    project: "ensemble-forecasts",
    milestone: "Blended wind field",
    cycle: 0,
    blocks: ["single-model"],
    body: `Today a route uses one model, chosen by area. We want one field built from all three:

- **Tern**: global, 9 km, twice a day, ten days ahead
- **Skua**: coastal, 2.5 km, every three hours, two days ahead
- **Petrel**: 20 members at 18 km, once a day, seven days ahead

**How to combine them**

Averaging speed and direction separately breaks when models disagree on direction: a north and a south wind of 15 knots would average to 15 knots from nowhere sensible. Averaging the east and north components instead gives a calm, which is also wrong, and dangerous.

So: average the components for direction, average the speeds for strength, and store the spread next to both. Where the direction spread is over 60 degrees, mark the cell as uncertain and let the solver treat it with care.`,
    comments: [
      {
        by: "ines",
        text: 'What does "with care" mean for the solver? It needs a number.',
        after: 9,
        replies: [
          {
            by: "tomasz",
            text: "Use the 80th percentile of wind speed for safety limits, and the mean for boat speed. Pessimistic about danger, neutral about time.",
            after: 2,
            reactions: { "👍": ["ines", "robin"] },
          },
        ],
      },
      {
        by: "tomasz",
        text: "First week against 41 buoys, average wind speed error at 24 hours:\n\n- best single model: 3.1 knots\n- plain average: 2.8\n- weighted by recent error: 2.4",
        after: 40,
        reactions: { "🎉": ["robin", "yuna", "ines"] },
      },
      {
        by: "robin",
        text: "That is a bigger step than I hoped for. Does it hold in strong wind? That is when people care.",
        after: 3,
      },
      {
        by: "tomasz",
        text: "Above 25 knots I have only 19 samples, so I won't claim anything yet. One more autumn gale would help, sorry to everyone at sea.",
        after: 2,
      },
    ],
    subs: [
      {
        title: "Score each model against buoy readings",
        ref: "buoy-scores",
        status: "done",
        priority: 2,
        who: "tomasz",
        size: 5,
        labels: ["Feature", "Forecast data"],
        project: "ensemble-forecasts",
        milestone: "Skill scores per model",
        cycle: -1,
        took: 8,
        pr: { number: 498, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Weight each model by its recent error",
        status: "progress",
        priority: 2,
        who: "tomasz",
        size: 3,
        labels: ["Feature", "Forecast data"],
        project: "ensemble-forecasts",
        milestone: "Blended wind field",
        cycle: 0,
        blocks: ["eta-spread"],
      },
      {
        title: "Smooth the seam where the coastal model ends",
        status: "ready",
        priority: 3,
        who: "ines",
        size: 3,
        labels: ["Improvement", "Forecast data"],
        project: "ensemble-forecasts",
        milestone: "Blended wind field",
        cycle: 1,
      },
    ],
  },
  {
    title: "Wind against tide raises a chop we ignore",
    ref: "chop",
    status: "review",
    priority: 2,
    who: "ines",
    by: "ines",
    size: 3,
    labels: ["Improvement", "Safety", "Solver"],
    cycle: 0,
    pr: { number: 516, state: "open", checks: "failing", review: "changes" },
    body: `Twenty knots over a 3 knot current is fine when both go the same way and miserable when they meet. We use the wave height from the forecast as it is, and the forecast knows nothing about tidal streams.

Proposed correction, applied only where the current is above 1 knot and runs within 45 degrees of straight against the wind:

\`\`\`
height = forecast_height * (1 + 0.18 * current_knots)
\`\`\`

At 3 knots that makes 1.2 m into about 1.85 m, close to what the pilot books describe for Hollin Narrows. It is a rule of thumb and not physics, so the factor lives in the solver settings and can be tuned.

Boat speed and the wave limit both use the corrected height.`,
    comments: [
      {
        by: "yuna",
        text: "Two passages in the regression set now wait for slack water where they used to push through. One is right. The other waits seven hours to avoid 20 minutes of 1.4 m chop, and that is why the checks fail.",
        after: 6,
        reactions: { "👀": ["ines"] },
      },
      {
        by: "ines",
        text: "That boat has its wave limit at 1.3 m, so the solver is only doing as it was told.",
        after: 2,
      },
      {
        by: "yuna",
        text: "True, but the limit was set when we showed lower numbers. We'd be changing what the setting means without telling anyone.",
        after: 1,
        reactions: { "👍": ["dev", "robin"] },
      },
      {
        by: "ines",
        text: "Fair. I'll apply it to boat speed now and show a warning for the limit, without blocking the leg. The hard limit can follow once the app explains it.",
        after: 16,
        reactions: { "👍": ["yuna"] },
      },
    ],
  },
  {
    title: "Replan from the current position without signal",
    ref: "replan",
    status: "progress",
    priority: 2,
    who: "robin",
    by: "robin",
    size: 5,
    labels: ["Feature", "Solver"],
    project: "offline-routing",
    milestone: "Beta with 40 boats",
    cycle: 0,
    body: `The whole point of the project in one feature: 60 miles out, no signal, the wind does something else, and the skipper presses "Replan".

- [x] Start the search from a moving position and not from a harbor
- [x] Use the newest pack on the phone, even if it is a day old
- [ ] Say how old the forecast is, next to the arrival time
- [ ] Refuse to plan beyond the end of the pack, and say so
- [ ] Keep the old route until the new one is complete
- [ ] Finish in 20 seconds for 200 miles on the slowest beta phone

Out of scope: replanning by itself in the background. We need to know what that costs in battery first.`,
    comments: [
      {
        by: "priya",
        text: "For the app I need progress in some form, even a rough one. Twenty seconds without movement on screen feels broken.",
        after: 8,
      },
      {
        by: "robin",
        text: 'The search moves forward in time, so "planned as far as 14:00 tomorrow" is honest and free. Would that do?',
        after: 2,
        reactions: { "🎉": ["priya", "hana"] },
      },
      { by: "priya", text: "Better than a percentage. Yes.", after: 1 },
    ],
  },
  {
    title: "Refine the search grid only near land",
    ref: "coast-grid",
    status: "progress",
    priority: 3,
    who: "yuna",
    by: "ines",
    size: 5,
    labels: ["Improvement", "Performance", "Solver"],
    cycle: 0,
    relates: ["shoal-cut"],
    body: `Cells are half a mile wide everywhere. That is too coarse between islands and a waste in open water, where nothing changes for 20 miles.

Plan: three cell sizes, chosen by distance to the nearest coast or hazard.

| Distance to land | Cell size |
|---|---|
| under 3 miles | 0.1 miles |
| 3 to 15 miles | 0.5 miles |
| over 15 miles | 2 miles |

On the Skerrow Sound passage a prototype visits 61% fewer cells and finds a route that is 11 minutes faster, because it can now use the inside channel.

Open point: a boat that crosses from a large cell to a small one must not skip the hazard check at the edge.`,
    comments: [
      {
        by: "ines",
        text: "For the edge: test the segment, not the cell. The land test already takes a line, so it costs one extra call per crossing.",
        after: 12,
        reactions: { "👍": ["yuna"] },
      },
      {
        by: "yuna",
        text: "Done, and it caught two real cases on the first run. 3% slower, still 2.2 times faster overall.",
        after: 19,
        reactions: { "🚀": ["ines", "robin"] },
      },
    ],
  },
  {
    title: "Reject forecast runs with missing time steps",
    status: "review",
    priority: 2,
    who: "tomasz",
    by: "lucia",
    size: 2,
    labels: ["Bug", "Forecast data"],
    project: "forecast-delivery",
    milestone: "Delta downloads",
    cycle: 0,
    pr: { number: 522, state: "open", checks: "pending", review: "required" },
    body: `Last Tuesday a coastal run arrived with four hours missing. We accepted it, filled the hole by drawing a straight line from hour 17 to hour 22, and a front passed through exactly there. Routes for six hours were planned on wind that never existed.

\`\`\`
ingest  skua run=06  steps expected=49 found=45
ingest  skua run=06  missing hours 18,19,20,21
ingest  skua run=06  status=accepted
\`\`\`

A run with missing steps should be rejected, the previous run should stay live, and somebody should be told. Holes after hour 36 are a separate question: the previous run doesn't reach that far either.`,
  },

  // Ready
  {
    title: "Read forecast packs in the phone solver",
    ref: "pack-reader",
    status: "ready",
    priority: 2,
    who: "robin",
    by: "yuna",
    size: 3,
    labels: ["Feature", "Solver"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    due: 6,
    blocks: ["replan"],
  },
  {
    title: "Decide how many days a forecast pack covers",
    ref: "pack-days",
    status: "ready",
    priority: 3,
    who: "robin",
    by: "mateo",
    size: 1,
    labels: ["Forecast data"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 1,
    due: 9,
    body: `The app has to offer something by default, and we have three opinions and no decision.

- **Three days** is 5 MB, covers four out of five planned passages, and the forecast is good the whole way.
- **Seven days** is 11 MB and covers nearly everything. The last two days are close to guesswork.
- **Let the skipper choose.** Honest, but it is one more question at the dock, asked before they know why it matters.

What do we do when a passage is longer than the pack? Stopping the route at the edge is safe but looks like a bug.`,
    comments: [
      {
        by: "mateo",
        text: "Marina wifi on a Friday evening manages about 1 MB per second if you are lucky. 11 MB is fine. I'd go for seven.",
        after: 4,
      },
      {
        by: "tomasz",
        text: "My worry is not the size, it is that day seven looks exactly as sure as day one on the screen.",
        after: 5,
        reactions: { "👍": ["ines", "hana"] },
      },
      {
        by: "hana",
        text: "Then the screen should show it: solid line for three days, dotted after that. @robin if you pick seven days I can have a sketch by Thursday.",
        after: 3,
        reactions: { "🎉": ["tomasz"] },
      },
    ],
  },
  {
    title: "Warn when a route relies on a single model",
    ref: "single-model",
    status: "ready",
    priority: 2,
    who: "tomasz",
    size: 2,
    labels: ["Feature", "Safety", "Forecast data"],
    project: "ensemble-forecasts",
    milestone: "Confidence bands in routes",
    cycle: 1,
  },
  {
    title: "Return the safety margin used on each leg",
    status: "ready",
    priority: 3,
    who: "ines",
    by: "hana",
    size: 2,
    labels: ["Feature", "Safety"],
    cycle: 1,
  },
  {
    title: "Skip headings the polar can never sail",
    status: "ready",
    priority: 4,
    who: "ines",
    by: "yuna",
    size: 1,
    labels: ["Improvement", "Solver", "Good first issue"],
    cycle: 1,
  },
  {
    title: "Run the 60 test passages every night",
    ref: "nightly",
    status: "ready",
    priority: 3,
    who: "yuna",
    by: "robin",
    size: 2,
    labels: ["Chore"],
    cycle: 1,
    relates: ["chop"],
  },

  // Triage
  {
    title: "Passage across the date line goes the long way round",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug", "Customer"],
    age: 1,
    body: `From a customer planning 140 miles between two islands on either side of the 180 degree line. The app offers a route of 21,460 miles, 129 days at sea, with a cheerful green tick.

**To repeat it**

1. Start at 179.2 east
2. Finish at 178.4 west
3. Plan with any boat

She expected the short way, of course. She took it well and asked whether we include a cook. She leaves in three weeks, so there is some time, but not a lot.`,
    comments: [
      {
        by: "bosun",
        text: "I could repeat this. Routes that stay on one side of the line are correct, and routes that cross it fail in both directions. The likely cause is the search box: it takes the smallest and largest longitude, which covers nearly the whole globe here.\n\nSuggested: Bug, high priority. 11 active customers have a home port within 300 miles of the line.",
        after: 1,
        reactions: { "👍": ["dev", "ines"] },
      },
      {
        by: "dev",
        text: "I told her we're on it, and that provisions for 129 days are not needed.",
        after: 2,
        reactions: { "🎉": ["robin", "yuna"] },
      },
    ],
  },
  {
    title: "Catamaran polar gives 34 knots in a gale",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug"],
    age: 2,
    body: `A skipper with a 12 m cruising catamaran got a plan with an average of 27 knots, and 34 on one leg. His boat does 14 on a brave day.

His polar file stops at 30 knots of wind and the forecast had 41. It seems we continue the curve upwards from the last two columns:

\`\`\`
wind   20    25    30    41
speed  9.8  12.1  16.0  24.6 .. 34.1
\`\`\`

I would expect the boat to slow down up there, or the route to avoid it. File attached to the support ticket.`,
    comments: [
      {
        by: "bosun",
        text: "The solver extends a polar past its last wind speed in a straight line. 1,140 of 6,200 saved boats have a polar that ends at 30 knots or lower, so other skippers can meet this in strong wind.\n\nPossible owner: @ines, who last changed polar lookup.",
        after: 1,
        reactions: { "👀": ["ines"] },
      },
      {
        by: "ines",
        text: "Holding the last column is a two-line change. Whether we should plan *any* route in 41 knots is the better question. @robin one for Monday's triage?",
        after: 5,
      },
    ],
  },
  {
    title: "Route passes a lifting bridge that was closed",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Customer"],
    age: 4,
  },
  {
    title: "Can a route avoid beam seas for seasick crew?",
    status: "triage",
    priority: 0,
    by: "dev",
    age: 6,
  },

  // Backlog
  {
    title: "Learn a polar from thirty days of sailing logs",
    ref: "learn-polar",
    status: "backlog",
    priority: 3,
    by: "ines",
    size: 8,
    labels: ["Feature"],
    project: "polar-learning",
    relates: ["light-wind"],
    body: `Factory polars describe a new boat with clean sails and a racing crew. Real boats are 10 to 20% slower, and not evenly: old sails lose most when going upwind.

The hub already logs wind, heel and speed once a second. Thirty days of normal sailing is around 60 hours of useful data.

**Sketch**

1. Keep only steady stretches: two minutes with the same heading and sails
2. Sort them by wind angle and wind speed
3. Take the 75th percentile in each bin, not the best
4. Fill empty bins from the factory polar, scaled to match the neighbors

What we do *not* know: how to tell a slow boat from a skipper who isn't in a hurry.`,
    subs: [
      {
        title: "Drop log samples recorded under engine",
        status: "backlog",
        priority: 3,
        by: "jonah",
        size: 2,
        labels: ["Feature"],
        project: "polar-learning",
      },
      {
        title: "Tell reefed sails from full sails in a log",
        status: "backlog",
        priority: 4,
        by: "ines",
        size: 5,
        project: "polar-learning",
      },
    ],
  },
  {
    title: "Carry a spread of arrival times through the solver",
    ref: "eta-spread",
    status: "backlog",
    priority: 2,
    who: "ines",
    by: "tomasz",
    size: 8,
    labels: ["Feature", "Solver"],
    project: "ensemble-forecasts",
    milestone: "Confidence bands in routes",
  },
  {
    title: "Let skippers set a maximum wave height by angle",
    status: "backlog",
    priority: 3,
    by: "dev",
    size: 3,
    labels: ["Feature", "Customer"],
  },
  {
    title: "Keep routes out of traffic separation lanes",
    status: "backlog",
    priority: 2,
    by: "yuna",
    size: 5,
    labels: ["Feature", "Safety"],
  },
  {
    title: "Suggest the best departure in the next three days",
    status: "backlog",
    priority: 3,
    by: "robin",
    size: 5,
    labels: ["Feature", "Customer", "Solver"],
  },
  {
    title: "Should the solver ever plan to heave to?",
    status: "backlog",
    priority: 4,
    by: "ines",
    labels: ["Safety", "Solver"],
    body: `Stopping the boat and waiting for a front to pass is good seamanship, and the solver can't express it. It can wait in a harbor or at an anchorage, but never at sea, so it runs 80 miles out of its way instead.

Technically it is easy: one more move that costs an hour and drifts a mile and a half downwind.

I am less sure that we should *recommend* it. A crew that follows the plan without the experience could be worse off than with the detour. Would we show it only to those who switch it on?`,
  },
  {
    title: "Account for leeway on shallow-draft boats",
    status: "backlog",
    priority: 4,
    by: "ines",
    size: 3,
    labels: ["Improvement", "Solver"],
  },
  {
    title: "Add current data for river estuaries",
    status: "backlog",
    priority: 0,
    by: "tomasz",
    labels: ["Improvement", "Forecast data"],
  },
  {
    title: "Explain why a route avoids an area",
    status: "backlog",
    priority: 3,
    by: "hana",
    size: 5,
    labels: ["Feature"],
  },

  // Canceled and duplicate
  {
    title: "Run the solver on the phone's graphics chip",
    status: "canceled",
    priority: 4,
    who: "yuna",
    by: "yuna",
    size: 8,
    labels: ["Performance", "Solver"],
    project: "offline-routing",
    cycle: -2,
    body: `Every cell in the front is expanded in the same way, which is what a graphics chip is good at. If it works, a 200 mile replan could drop from 20 seconds to 2.

Before deciding, try a small version: expansion only, one fixed polar, no land test. Measure speed, battery drain and temperature on two phones, and compare the routes with those from the normal solver.`,
    comments: [
      {
        by: "yuna",
        text: "Tried it for two days. Expansion is 7 times faster, but the land test has to go back to the processor after every step, and the copying eats most of that. Overall 1.3 times faster, for 40% more battery.",
        after: 48,
        reactions: { "👀": ["ines", "robin"] },
      },
      {
        by: "robin",
        text: "Then it is not worth a second solver to maintain. Closing this one. Thanks for keeping the experiment so short.",
        after: 3,
        reactions: { "👍": ["yuna"] },
      },
    ],
  },
  {
    title: "Interpolate polars with smooth curves",
    status: "canceled",
    priority: 4,
    who: "ines",
    size: 2,
    labels: ["Improvement"],
    cycle: -4,
  },
  {
    title: "Buy detailed coastline data for the whole planet",
    status: "canceled",
    priority: 3,
    by: "robin",
    labels: ["Chore"],
  },
  {
    title: "Boat sails over a sandbank south of the cape",
    status: "duplicate",
    priority: 0,
    by: "dev",
    labels: ["Bug", "Customer"],
    duplicateOf: "shoal-cut",
  },

  // Finished, newest cycle first
  {
    title: "Publish a weekly skill score for each model",
    status: "done",
    priority: 3,
    who: "tomasz",
    size: 2,
    labels: ["Feature", "Forecast data"],
    project: "ensemble-forecasts",
    milestone: "Skill scores per model",
    cycle: 0,
    took: 3,
    pr: { number: 513, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Cut forecast grids into regional tiles",
    status: "done",
    priority: 2,
    who: "tomasz",
    by: "omar",
    size: 3,
    labels: ["Improvement", "Forecast data"],
    project: "forecast-delivery",
    milestone: "Delta downloads",
    cycle: 0,
    took: 5,
    pr: { number: 507, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Fuel range is ignored when motoring through calms",
    status: "done",
    priority: 2,
    who: "ines",
    by: "dev",
    size: 3,
    labels: ["Bug", "Customer"],
    cycle: 0,
    took: 4,
    pr: { number: 511, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Let the skipper stop a running search",
    status: "done",
    priority: 3,
    who: "robin",
    by: "priya",
    size: 2,
    labels: ["Feature", "Solver"],
    project: "offline-routing",
    milestone: "Solver runs on the phone",
    cycle: -1,
    took: 2,
    pr: { number: 502, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Refresh wreck and rock positions from monthly notices",
    status: "done",
    priority: 3,
    who: "ines",
    size: 2,
    labels: ["Chore", "Safety"],
    cycle: -1,
    took: 3,
    pr: { number: 495, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Pause the search when the battery is under 20 percent",
    status: "done",
    priority: 3,
    who: "yuna",
    by: "mateo",
    size: 2,
    labels: ["Improvement"],
    project: "offline-routing",
    milestone: "Solver runs on the phone",
    cycle: -2,
    took: 3,
    pr: { number: 484, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Archive every model run for later scoring",
    status: "done",
    priority: 2,
    who: "tomasz",
    size: 3,
    labels: ["Feature", "Forecast data"],
    project: "ensemble-forecasts",
    milestone: "Skill scores per model",
    cycle: -2,
    took: 5,
    blocks: ["buoy-scores"],
    pr: { number: 479, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Channels narrower than one cell were treated as land",
    status: "done",
    priority: 2,
    who: "ines",
    by: "dev",
    size: 3,
    labels: ["Bug", "Solver"],
    cycle: -2,
    took: 6,
    relates: ["coast-grid"],
  },
  {
    title: "Limit solver threads so the phone stays cool",
    status: "done",
    priority: 3,
    who: "robin",
    size: 1,
    labels: ["Performance", "Improvement"],
    project: "offline-routing",
    milestone: "Solver runs on the phone",
    cycle: -2,
    took: 2,
  },
  {
    title: "Port the solver core to the phone",
    ref: "phone-solver",
    status: "done",
    priority: 2,
    who: "yuna",
    by: "robin",
    size: 8,
    labels: ["Feature", "Solver"],
    project: "offline-routing",
    milestone: "Solver runs on the phone",
    cycle: -3,
    took: 12,
    pr: { number: 463, state: "merged", checks: "passing", review: "approved" },
    body: `Build the same solver code for the server and for both phone systems, from one source. No second implementation: two solvers would drift apart, and we'd never know which one to trust.

What has to change:

- [x] Replace the memory-mapped forecast files with a small reader interface
- [x] Take the clock and the thread count from outside
- [x] Remove the last three calls that expect a network
- [x] Build and run the 60 test passages on a phone in the rack

Done when all 60 passages give the same route as the server and the 200 mile one finishes within 30 seconds. Final result: 24 seconds on the slowest phone.`,
  },
  {
    title: "Phone and server disagree on the same passage",
    status: "done",
    priority: 2,
    who: "ines",
    by: "yuna",
    size: 3,
    labels: ["Bug", "Solver"],
    project: "offline-routing",
    milestone: "Solver runs on the phone",
    cycle: -3,
    took: 5,
    relates: ["phone-solver"],
    pr: { number: 468, state: "merged", checks: "passing", review: "approved" },
    body: `Same boat, same forecast, same start. The server says 26 h 10 min and the phone says 26 h 31 min, and the routes go on different sides of the bank.

It happens on 3 of the 60 test passages, always the same three. All of them have two routes with almost equal times, so a tiny difference early on is enough to tip the result.

The first step where the two runs differ:

\`\`\`
step 41  cell 8812  server 5.7300 kn  phone 5.7299 kn
\`\`\`

I don't mind which answer we give, but it must be the same one.`,
    comments: [
      {
        by: "ines",
        text: "Found it. The phone build merges a multiply and an add into one instruction, which rounds once instead of twice. The last digit changes, and with a near tie that is enough.",
        after: 30,
        reactions: { "👀": ["robin", "tomasz"] },
      },
      { by: "tomasz", text: "So neither is wrong. I'd still not compare floats to break a tie.", after: 2 },
      {
        by: "ines",
        text: "Agreed. Times are now rounded to a tenth of a second before we compare them, and ties go to the lower cell number. All 60 match on both.",
        after: 20,
        reactions: { "🎉": ["yuna", "robin", "tomasz"] },
      },
    ],
  },
  {
    title: "Charge each tack by boat length and weight",
    status: "done",
    priority: 3,
    who: "ines",
    size: 3,
    labels: ["Improvement", "Solver"],
    cycle: -3,
    took: 4,
  },
  {
    title: "Remove the old rectangular grid code",
    status: "done",
    priority: 4,
    who: "robin",
    size: 2,
    labels: ["Chore", "Solver"],
    cycle: -3,
    took: 2,
  },
  {
    title: "Read boat polars from a plain text table",
    status: "done",
    priority: 3,
    who: "robin",
    by: "dev",
    size: 2,
    labels: ["Feature", "Customer"],
    cycle: -4,
    took: 3,
  },
  {
    title: "Light wind speeds are far too optimistic",
    ref: "light-wind",
    status: "done",
    priority: 2,
    who: "ines",
    size: 3,
    labels: ["Bug"],
    cycle: -4,
    took: 5,
  },
  {
    title: "Load wave height and period alongside wind",
    status: "done",
    priority: 2,
    who: "tomasz",
    size: 5,
    labels: ["Feature", "Forecast data"],
    cycle: -4,
    took: 8,
  },
  {
    title: "Write down how we choose the search time step",
    status: "done",
    priority: 4,
    who: "yuna",
    size: 1,
    labels: ["Chore"],
    cycle: -4,
    took: 1,
    link: { title: "Note: time step and accuracy", url: "https://docs.example.com/navigator/time-step" },
  },
  {
    title: "Time arrivals to pass through tide gates",
    status: "done",
    priority: 2,
    who: "yuna",
    by: "robin",
    size: 8,
    labels: ["Feature", "Solver"],
    project: "tide-gates",
    milestone: "Released",
    cycle: -5,
    took: 12,
    comments: [
      {
        by: "yuna",
        text: 'Full run over all 60 gates: 58 agree with the printed tables to within ten minutes. The other two sit behind a dam, and the river decides there. I marked them as "ask locally".',
        after: 60,
        reactions: { "🎉": ["robin", "ines", "dev"] },
      },
      {
        by: "ines",
        text: "Took it through Hollin Narrows myself on Saturday. Arrived nine minutes before slack, with a cup of tea in hand.",
        after: 50,
        reactions: { "🚀": ["yuna", "robin"] },
      },
    ],
    subs: [
      {
        title: "Allow waiting at anchor before a gate opens",
        status: "done",
        priority: 2,
        who: "ines",
        size: 3,
        labels: ["Feature", "Solver"],
        project: "tide-gates",
        milestone: "Released",
        cycle: -6,
        took: 5,
      },
      {
        title: "Handle gates that open only at spring tides",
        status: "done",
        priority: 3,
        who: "yuna",
        size: 3,
        labels: ["Feature"],
        project: "tide-gates",
        milestone: "Released",
        cycle: -5,
        took: 4,
      },
      {
        title: "Include slack water times in the route result",
        status: "done",
        priority: 3,
        who: "robin",
        by: "priya",
        size: 2,
        labels: ["Feature"],
        project: "tide-gates",
        milestone: "Released",
        cycle: -5,
        took: 2,
      },
    ],
  },
  {
    title: "Hollin Narrows opens an hour late in summer",
    status: "done",
    priority: 2,
    who: "yuna",
    by: "dev",
    size: 1,
    labels: ["Bug", "Customer"],
    project: "tide-gates",
    milestone: "Released",
    cycle: -5,
    took: 1,
  },
  {
    title: "Add gate times for the second 30 harbors",
    status: "done",
    priority: 3,
    who: "tomasz",
    size: 3,
    labels: ["Chore"],
    project: "tide-gates",
    milestone: "Gate data for 60 harbors",
    cycle: -6,
    took: 6,
  },
  {
    title: "Solver never uses the last forecast hour",
    status: "done",
    priority: 3,
    who: "ines",
    size: 1,
    labels: ["Bug", "Solver", "Good first issue"],
    cycle: -6,
    took: 1,
  },
  {
    title: "Speed up the land test with a coastline index",
    status: "done",
    priority: 2,
    who: "yuna",
    size: 5,
    labels: ["Improvement", "Performance"],
    cycle: -6,
    took: 9,
  },
  {
    title: "Model a tide gate as a timed crossing",
    status: "done",
    priority: 2,
    who: "yuna",
    size: 5,
    labels: ["Feature", "Solver"],
    project: "tide-gates",
    cycle: -7,
    took: 8,
  },
  {
    title: "Collect gate times for the first 30 harbors",
    status: "done",
    priority: 3,
    who: "tomasz",
    size: 3,
    labels: ["Chore"],
    project: "tide-gates",
    milestone: "Gate data for 60 harbors",
    cycle: -7,
    took: 6,
  },
  {
    title: "Current pushes the boat the wrong way",
    status: "done",
    priority: 1,
    who: "ines",
    by: "dev",
    size: 2,
    labels: ["Bug", "Safety"],
    cycle: -7,
    took: 1,
  },
  {
    title: "Keep hazard tiles in memory between runs",
    status: "done",
    priority: 4,
    who: "robin",
    size: 2,
    labels: ["Improvement", "Performance"],
    cycle: -7,
    took: 3,
  },
]
