import type { IssueSeed } from "./types.ts"

const inProgress: IssueSeed[] = [
  {
    title: "Let sailors choose which forecast packs to download",
    ref: "pack-picker",
    status: "progress",
    priority: 2,
    who: "robin",
    by: "robin",
    size: 5,
    labels: ["Feature", "Offline"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    due: 4,
    relates: ["pack-format"],
    blocks: ["beta-checklist"],
    link: { title: "Pack picker sketches", url: "https://example.com/design/pack-picker" },
    body: `Today the app downloads one fixed area around the boat. That is too small for a crossing and too big for a weekend on marina wifi.

The picker asks for three things and nothing else:

1. **Area** - drawn from the planned route, with a margin you can drag
2. **Days** - 3, 5 or 7
3. **Detail** - coastal or offshore

Sizes measured with last week's test packs:

| Area | Days | Detail | Size |
|---|---|---|---|
| Day sail | 3 | Coastal | 6 MB |
| Channel crossing | 5 | Coastal | 31 MB |
| Ocean leg | 7 | Offshore | 44 MB |

**Done when** a person who has never seen the screen can get the right pack for a two-day passage in under 30 seconds, and the app says plainly when a pack does not cover the route.`,
    comments: [
      {
        by: "hana",
        after: 5,
        text: 'Tried the sketch on four people at the sailing club. Three of them did not know what "detail" meant. Everybody understood the area.',
        replies: [
          {
            by: "robin",
            after: 1,
            text: "Then we choose it for them: coastal if the route stays within 30 miles of land, offshore if not. It can still be changed under **More**.",
            reactions: { "👍": ["hana", "mateo"] },
          },
        ],
      },
      {
        by: "mateo",
        after: 9,
        text: "@robin the margin handle is fighting with the map pan gesture. I would rather have two buttons, wider and narrower. Easier with wet fingers too.",
      },
      {
        by: "robin",
        after: 3,
        text: "Agreed, buttons. Dragging is gone from my branch.",
        reactions: { "🎉": ["mateo"] },
      },
      {
        by: "dev",
        after: 14,
        text: "Two customers wrote in this morning asking for exactly this before a crossing. I can line them up as testers when there is a build.",
        reactions: { "👀": ["robin", "hana"] },
      },
    ],
    subs: [
      {
        title: "Show the download size before anyone taps start",
        status: "done",
        priority: 2,
        who: "mateo",
        size: 2,
        labels: ["Improvement", "Offline"],
        project: "offline-routing",
        milestone: "Forecast packs",
        cycle: 0,
        took: 2,
        pr: { number: 898, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Warn when a pack will expire mid-passage",
        ref: "pack-expiry",
        status: "progress",
        priority: 2,
        who: "priya",
        size: 3,
        labels: ["Feature", "Offline", "Safety"],
        project: "offline-routing",
        milestone: "Forecast packs",
        cycle: 0,
        blocks: ["pack-cleanup"],
      },
      {
        title: "Remember the last area for each boat",
        status: "ready",
        priority: 4,
        who: "mateo",
        size: 1,
        labels: ["Improvement"],
        project: "offline-routing",
        milestone: "Forecast packs",
        cycle: 1,
      },
    ],
  },
  {
    title: "Anchor alarm stays silent when the phone is in focus mode",
    ref: "focus-alarm",
    status: "progress",
    priority: 1,
    who: "priya",
    by: "dev",
    size: 3,
    labels: ["Bug", "Safety", "Customer"],
    cycle: 0,
    due: 1,
    blocks: ["lock-screen-arm"],
    body: `A customer dragged 80 metres overnight. The app noticed at 02:14 and posted a notification, but the phone was in focus mode and made no sound.

**Steps**

1. Turn on focus mode, or any schedule that silences the phone
2. Set an anchor alarm with a 40 m circle
3. Walk out of the circle with the screen locked

**Expected:** the alarm sounds at full volume, whatever the phone settings are.
**Actual:** the notification arrives without sound.

\`\`\`
02:14:07 anchor   distance=43.8 limit=40.0 state=DRAGGING
02:14:07 notify   id=anchor-drag channel=general
02:14:07 notify   suppressed by system: focus
02:14:37 anchor   distance=51.2 limit=40.0 state=DRAGGING
\`\`\`

We post to the general channel. It has to be the alarm channel, and we have to ask for that permission when the alarm is armed, not when it fires.`,
    comments: [
      {
        by: "dev",
        after: 1,
        text: "The boat is fine, they woke up from the motion. They are kind about it, but they are right to be upset. I promised an answer this week.",
      },
      {
        by: "priya",
        after: 4,
        text: "Reproduced on both test phones. The alarm channel gets through focus mode. If someone refuses the permission, I think we should refuse to arm the alarm.",
        replies: [
          {
            by: "hana",
            after: 1,
            text: "Refusing leaves them with nothing at all. Arm it, but show a red bar that says *This alarm cannot make a sound*.",
          },
          {
            by: "priya",
            after: 1,
            text: "Yes, better. Red bar, with a button that opens the right settings page.",
            reactions: { "👍": ["hana", "robin", "dev"] },
          },
        ],
      },
      {
        by: "robin",
        after: 16,
        text: "Please add a test sound to the arming screen as well. Nobody should learn at 2 am whether it works.",
        reactions: { "👍": ["priya"] },
      },
    ],
  },
  {
    title: "Overlapping routes are impossible to tell apart",
    ref: "route-overlap",
    status: "progress",
    priority: 2,
    who: "robin",
    by: "hana",
    size: 3,
    labels: ["Improvement", "Accessibility"],
    cycle: 0,
    due: 0,
    body: `When two routes share their first 20 miles, the comparison map draws one on top of the other. You see a single line and wonder where the second route went.

Options:

- **A. Offset the lines** by a few pixels where they run together. Clear, but wrong at high zoom, where a few pixels is a real distance.
- **B. Stripe the shared part** in both colors. Honest about position, but four routes turn into a candy cane.
- **C. Draw the shared part once in a neutral color** and split into colors where the routes part.

I prefer C. It also answers the question people really ask: *where do I have to decide?*

Whatever we choose, color cannot be the only difference. Each route needs its letter on the line too.`,
    comments: [
      {
        by: "mateo",
        after: 3,
        text: "A is the least work, maybe a day. C needs the shared legs from the solver, or we have to detect them ourselves.",
      },
      {
        by: "robin",
        after: 2,
        text: "Detecting them is fine. The legs come from the same grid, so the points match exactly. I have it working for two routes.",
      },
      {
        by: "mateo",
        after: 5,
        text: "Then I withdraw A. It would have lied to people about where the rocks are.",
        reactions: { "👍": ["robin", "hana"] },
      },
      {
        by: "hana",
        after: 18,
        text: "Decision: C, with a small diamond where the routes split. @robin the letters should repeat every 300 pixels or so, otherwise they scroll out of view.",
        reactions: { "🚀": ["robin"] },
      },
    ],
  },
  {
    title: "Cut cold start on the plotter to under two seconds",
    ref: "cold-start",
    status: "progress",
    priority: 2,
    who: "mateo",
    by: "robin",
    size: 8,
    labels: ["Improvement", "Performance"],
    cycle: 0,
    body: `The oldest plotter we support takes 5.8 seconds from tap to a usable chart. On deck, in a hurry, that feels broken.

Median of 20 starts, before we changed anything:

| Phase | Time |
|---|---|
| Runtime and bundle | 1.6 s |
| Settings | 0.9 s |
| Fonts and icons | 0.7 s |
| First map tiles | 2.6 s |

Target: a chart with the boat on it in 2.0 s. Tiles may keep arriving after that.

The build machine should run this measurement every night, so we notice when it creeps back up.`,
    comments: [
      {
        by: "mateo",
        after: 20,
        text: "Settings are done: 0.9 s down to 0.08 s. We are at 4.9 s in total.",
        reactions: { "🎉": ["robin", "priya"] },
      },
      {
        by: "priya",
        after: 6,
        text: "Do we need the splash screen at all? It stays for a fixed 600 ms, even when the chart is ready.",
        replies: [
          { by: "mateo", after: 1, text: "I had no idea it was fixed. Removing it." },
          { by: "hana", after: 2, text: "No objection from design. I never liked it.", reactions: { "👍": ["mateo"] } },
        ],
      },
      {
        by: "mateo",
        after: 8,
        text: "4.3 s without the splash. The tiles branch measures 2.3 s on my desk. The last 0.3 s will be the hard part.",
      },
    ],
    subs: [
      {
        title: "Load map tiles after the first frame",
        ref: "late-tiles",
        status: "review",
        priority: 2,
        who: "mateo",
        size: 3,
        labels: ["Improvement", "Performance"],
        cycle: 0,
        pr: { number: 911, state: "open", checks: "passing", review: "required" },
        body: `The first frame waits for all twelve visible tiles. With this change we draw the coastline outline and the boat first, then fade tiles in as they arrive.

- Outline comes from the 400 KB coast file that is already in memory
- Tiles nearest the boat load first
- No fade when reduced motion is on

Please look closely at the case with **no** tiles on disk. The outline must not look like a finished chart, so there is a "Loading depths" note until the last tile is in.`,
      },
      {
        title: "Read settings once instead of eleven times",
        status: "done",
        priority: 3,
        who: "mateo",
        size: 2,
        labels: ["Improvement", "Performance"],
        cycle: 0,
        took: 2,
        pr: { number: 901, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Drop the bundled font we no longer draw with",
        status: "ready",
        priority: 3,
        who: "priya",
        size: 1,
        labels: ["Chore", "Good first issue"],
        cycle: 0,
      },
      {
        title: "Trace a full start on the oldest supported plotter",
        status: "done",
        priority: 3,
        who: "mateo",
        size: 2,
        labels: ["Chore", "Performance"],
        cycle: -1,
        took: 3,
      },
    ],
  },
  {
    title: "Put every watch control within reach of one thumb",
    ref: "watch-layout",
    status: "progress",
    priority: 3,
    who: "hana",
    by: "hana",
    size: 5,
    labels: ["Feature", "Accessibility"],
    project: "night-mode",
    milestone: "One-handed controls",
    cycle: 0,
    link: { title: "Thumb zone study", url: "https://example.org/studies/thumb-zones" },
    body: `On watch you hold on to the boat with one hand. The other hand holds the phone, so the thumb does all the work.

Rules for the watch screen:

- [x] Nothing tappable in the top third
- [x] Targets of at least 64 points, with 12 between them
- [ ] A left-handed mirror, switched from the screen itself
- [ ] Hold for one second to silence an alarm, so that spray cannot do it
- [ ] Tested by three people wearing sailing gloves

Course, wind and time to the next change stay on top. You read them, you do not touch them.`,
    comments: [
      {
        by: "priya",
        after: 7,
        text: "Took the prototype out in 20 knots. Hold-to-silence works well with gloves. The mirror switch was too easy to hit by accident.",
      },
      {
        by: "hana",
        after: 4,
        text: "Good to know. The switch moves behind the gear, and I will make the hold ring thicker so you can see it fill.",
        reactions: { "👍": ["priya"] },
      },
    ],
    subs: [
      {
        title: "Tick under the thumb for each degree of heading",
        status: "ready",
        priority: 4,
        who: "mateo",
        size: 2,
        labels: ["Feature"],
        project: "night-mode",
        milestone: "One-handed controls",
        cycle: 1,
      },
      {
        title: "Keep the display awake while the watch screen is open",
        status: "ready",
        priority: 3,
        who: "priya",
        size: 1,
        labels: ["Improvement", "Good first issue"],
        project: "night-mode",
        milestone: "One-handed controls",
        cycle: 1,
      },
    ],
  },
  {
    title: "Map stutters when zooming out on a long passage",
    ref: "map-stutter",
    status: "progress",
    priority: 2,
    who: "priya",
    by: "mateo",
    size: 3,
    labels: ["Bug", "Performance"],
    cycle: 0,
    relates: ["route-overlap", "late-tiles"],
    body: `Zooming out on a route with 200 legs drops the tablet to 14 frames per second. With 40 legs it is smooth.

The profile shows that we rebuild every leg label on every frame, including those outside the view:

\`\`\`
frame 71.4 ms
  layoutLabels   52.8 ms   (412 labels, 38 visible)
  drawLegs        9.1 ms
  drawTiles       6.3 ms
  other           3.2 ms
\`\`\`

Plan: lay out only the visible labels, and keep the result until the zoom level changes by a full step. That should bring a frame under 16 ms.`,
  },
]

const inReview: IssueSeed[] = [
  {
    title: "Replan does nothing in airplane mode",
    ref: "replan-offline",
    status: "review",
    priority: 1,
    who: "mateo",
    by: "dev",
    size: 3,
    labels: ["Bug", "Offline", "Customer"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    due: -1,
    blocks: ["beta-checklist"],
    pr: { number: 914, state: "open", checks: "pending", review: "approved" },
    body: `The solver runs on the phone now, but the **Replan** button still checks for a connection first. Without one it returns early and says nothing.

**Steps**

1. Download a pack that covers the route
2. Turn on airplane mode
3. Move a waypoint and tap Replan

**Expected:** a new route from the downloaded forecast, marked with its age.
**Actual:** the button dims for a moment, then nothing changes.

The connection check goes away. If no pack covers the route, we say which part is missing instead of failing quietly.`,
    comments: [
      {
        by: "priya",
        after: 6,
        text: "Tested on a phone with the SIM taken out. A 140 mile route replans in 3.1 s. The message for a missing pack is clear.",
        reactions: { "🎉": ["mateo", "robin"] },
      },
      {
        by: "robin",
        after: 2,
        text: "Approved. One thing for later: the button should say what it is about to use, for example *Replan with this morning's forecast*.",
      },
      {
        by: "mateo",
        after: 1,
        text: "@robin nice idea, but I would keep it out of this fix. The checks are running again after a rebase, then it can go in.",
        reactions: { "👍": ["robin"] },
      },
    ],
  },
  {
    title: "Screen reader skips the departure time slider",
    ref: "slider-reader",
    status: "review",
    priority: 2,
    who: "robin",
    by: "dev",
    size: 2,
    labels: ["Bug", "Accessibility", "Customer"],
    cycle: 0,
    due: 2,
    pr: { number: 909, state: "open", checks: "passing", review: "changes" },
    body: `A blind sailor who plans for her crew cannot change the departure time. The slider is drawn on the map canvas, so the screen reader never finds it.

It becomes a real control with a spoken value, "Saturday, 06:30, wind 14 knots from the west", and it moves in steps of 30 minutes.

She has offered to test the build.`,
    comments: [
      {
        by: "hana",
        after: 8,
        text: "Requested a change: the wind should come *before* the time. While you move the slider you already know the time is changing, and the wind is what you are listening for.",
      },
      {
        by: "robin",
        after: 3,
        text: "Makes sense when dragging. On first focus I would still say the time first, otherwise you don't know where you are.",
        replies: [
          {
            by: "hana",
            after: 1,
            text: "Right. Time first on focus, wind first on change.",
            reactions: { "👍": ["robin"] },
          },
        ],
      },
      {
        by: "dev",
        after: 12,
        text: "@robin our tester is free tomorrow afternoon if the build is ready by then.",
      },
    ],
  },
  {
    title: "Dim menus and dialogs at night, not only the map",
    ref: "night-dim",
    status: "review",
    priority: 3,
    who: "priya",
    by: "hana",
    size: 3,
    labels: ["Bug"],
    project: "night-mode",
    milestone: "Red palette",
    cycle: 0,
    relates: ["watch-layout"],
    pr: { number: 907, state: "open", checks: "failing", review: "required" },
    body: `The map turns red after sunset, but opening the menu throws a white sheet in your face. It takes about 20 minutes to get your night vision back.

Everything that can appear on top of the watch screen has to use the red palette:

- [x] Menus
- [x] Dialogs
- [x] The keyboard toolbar
- [ ] The system share sheet, which we cannot color. Hide the share button at night?`,
    comments: [
      {
        by: "priya",
        after: 10,
        text: "The failing check is the image comparison. 46 screens changed, as intended, but three of them are *daytime* screens. Looking into those.",
      },
      {
        by: "hana",
        after: 2,
        text: "For the share sheet: hide the button at night. Nobody shares a plan at 3 am.",
        replies: [
          {
            by: "dev",
            after: 1,
            text: "Some do, to tell family at home they are still fine. Could it stay, with a warning that the next screen is bright?",
          },
          {
            by: "hana",
            after: 1,
            text: "Fair, I had not thought of that. Keep it, with the warning.",
            reactions: { "👍": ["dev", "priya"] },
          },
        ],
      },
      {
        by: "priya",
        after: 5,
        text: "Found it: the daytime dialogs picked up the new border color. Fix is coming today.",
      },
    ],
  },
  {
    title: "Resume a broken pack download where it stopped",
    ref: "pack-resume",
    status: "review",
    priority: 2,
    who: "mateo",
    by: "robin",
    size: 3,
    labels: ["Improvement", "Offline"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    relates: ["pack-picker"],
    pr: { number: 912, state: "open", checks: "passing", review: "required" },
    body: `Marina wifi drops every few minutes. Until now a dropped download started again from zero, so a 44 MB pack might never finish.

The app now asks for the missing part only, and checks the whole file once it is complete.

Test on a connection that I cut every 30 seconds:

| Pack | Before | After |
|---|---|---|
| 6 MB | 1 min 10 s | 40 s |
| 31 MB | gave up | 3 min 25 s |
| 44 MB | gave up | 4 min 50 s |

If the forecast on the server changed in the meantime, the partial file is thrown away and we start over with the new one.`,
  },
]

const ready: IssueSeed[] = [
  {
    title: "Show how old the forecast is on every route card",
    ref: "forecast-age",
    status: "ready",
    priority: 2,
    who: "robin",
    by: "tomasz",
    size: 2,
    labels: ["Improvement", "Safety"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    due: 6,
    relates: ["replan-offline"],
    body: `A route from a two-day-old forecast looks exactly like one from this morning. Offline, that is the most dangerous thing on the screen.

Proposal:

- Under 12 hours: "Forecast from 06:00", in the normal text color
- 12 to 36 hours: the same line in amber, plus the age
- Over 36 hours: "Old forecast, 41 h", and the arrival time loses its minutes

**Open question:** should the limits depend on the weather? In a settled high, 36 hours is fine. With a front coming, 12 is already a lot. I suggest that we ship fixed limits first and learn from the beta.`,
  },
  {
    title: "Decide when expired packs get deleted",
    ref: "pack-cleanup",
    status: "ready",
    priority: 3,
    who: "robin",
    by: "mateo",
    size: 1,
    labels: ["Improvement", "Offline"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 1,
  },
  {
    title: "Red text is too faint on older plotter screens",
    status: "ready",
    priority: 3,
    who: "hana",
    by: "mateo",
    size: 2,
    labels: ["Bug", "Accessibility"],
    project: "night-mode",
    milestone: "Red palette",
    cycle: 0,
    relates: ["night-dim"],
  },
  {
    title: "Arm the anchor alarm from the lock screen",
    ref: "lock-screen-arm",
    status: "ready",
    priority: 3,
    who: "priya",
    size: 3,
    labels: ["Feature", "Safety"],
    cycle: 1,
  },
  {
    title: "Write the welcome checklist for the 40 beta boats",
    ref: "beta-checklist",
    status: "ready",
    priority: 3,
    who: "dev",
    by: "robin",
    size: 2,
    labels: ["Chore", "Customer"],
    project: "offline-routing",
    milestone: "Beta with 40 boats",
    cycle: 1,
    comments: [
      {
        by: "dev",
        after: 4,
        text: "31 boats have said yes so far. Six of them sail with a plotter only and no tablet. @robin do we want them in the first group?",
      },
      {
        by: "robin",
        after: 6,
        text: "Yes, but no more than three. I want to see phones work first.",
        reactions: { "👍": ["dev"] },
      },
    ],
  },
]

const backlog: IssueSeed[] = [
  {
    title: "Invite crew with a code you can read aloud",
    ref: "crew-invite",
    status: "backlog",
    priority: 3,
    by: "mateo",
    size: 5,
    labels: ["Feature"],
    project: "crew-sharing",
    milestone: "Invite and join",
    blocks: ["plan-history"],
    body: `Crew members join at the dock, often without signal and with five people talking. Links and email are the wrong tool for that.

Idea: the skipper's phone shows three short words, such as \`heron copper seven\`. You type them, you see the boat name, you are in.

To settle before we start:

- How do two phones find each other when neither has a connection?
- Does a guest need an account? I hope not.
- Do guests see the logbook, or only the current plan?`,
    subs: [
      {
        title: "Design a join screen for wet hands",
        status: "backlog",
        priority: 3,
        who: "hana",
        size: 2,
        labels: ["Feature"],
        project: "crew-sharing",
        milestone: "Invite and join",
      },
      {
        title: "Expire invite codes after one day",
        status: "backlog",
        priority: 3,
        size: 1,
        labels: ["Feature"],
        project: "crew-sharing",
        milestone: "Invite and join",
      },
      {
        title: "Let the skipper remove someone from the boat",
        status: "backlog",
        priority: 4,
        size: 2,
        labels: ["Feature"],
        project: "crew-sharing",
        milestone: "Invite and join",
      },
    ],
  },
  {
    title: "What should crew see when the skipper loses signal?",
    status: "backlog",
    priority: 3,
    who: "hana",
    by: "hana",
    project: "crew-sharing",
    milestone: "Live plan sync",
    relates: ["crew-invite"],
  },
  {
    title: "Show who changed the plan and when",
    ref: "plan-history",
    status: "backlog",
    priority: 4,
    size: 3,
    labels: ["Feature"],
    project: "crew-sharing",
    milestone: "Live plan sync",
  },
  {
    title: "Export a passage plan as a one-page printout",
    status: "backlog",
    priority: 4,
    by: "dev",
    size: 3,
    labels: ["Feature", "Customer"],
    comments: [
      {
        by: "dev",
        after: 3,
        text: "Fifth request this season. Most of them want a paper copy to leave with someone ashore, so it needs the crew names and the expected arrival.",
      },
      {
        by: "hana",
        after: 22,
        text: "Then it is a different document from what I had in mind. Less chart, more *who to call and when*.",
        reactions: { "👍": ["dev"] },
      },
    ],
  },
  {
    title: "Use the planning screen sideways on small phones",
    status: "backlog",
    priority: 4,
    size: 3,
    labels: ["Improvement"],
  },
  {
    title: "Choose wind units separately from distance units",
    status: "backlog",
    priority: 0,
    by: "dev",
    size: 1,
    labels: ["Improvement", "Customer", "Good first issue"],
  },
  {
    title: "Mirror the plotter route on a tablet below deck",
    status: "backlog",
    priority: 3,
    size: 5,
    labels: ["Feature"],
  },
  {
    title: "Import waypoints from a file sent by a friend",
    status: "backlog",
    priority: 0,
    size: 3,
    labels: ["Feature"],
  },
]

const triage: IssueSeed[] = [
  {
    title: "Depth contours vanish after rotating the tablet",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug", "Customer"],
    age: 1,
    body: `From a customer with a 10-inch tablet mounted at the chart table:

> Every time I turn it to pass it to my wife, the depth lines are gone. They come back when I zoom.

- App version 5.2.0
- Happens in both directions
- The route and the boat stay visible

I could repeat it on our older tablet in 3 of 10 tries, but never on the new one.`,
    comments: [
      {
        by: "bosun",
        after: 1,
        text: "Three other reports in the last 30 days describe the same thing, all on tablets with 3 GB of memory. The first one arrived two days after 5.2.0 came out. Suggested: **Bug**, priority high.",
        reactions: { "👍": ["dev"] },
      },
      {
        by: "mateo",
        after: 5,
        text: "5.2.0 is when we started to free tile memory on rotation. I bet the contour layer never asks for its tiles again.",
      },
    ],
  },
  {
    title: "Arrival time is an hour off after crossing a time zone",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug"],
    age: 2,
    comments: [
      {
        by: "bosun",
        after: 1,
        text: "The route card uses the time zone of the phone, and the passage summary uses that of the destination harbor. Both are correct on their own, and neither says which zone it means. Nearest owner: @robin, who last changed the summary.",
        reactions: { "👀": ["robin"] },
      },
      {
        by: "robin",
        after: 7,
        text: "Destination time everywhere, with the zone written next to it. Happy to take it next cycle.",
      },
    ],
  },
  {
    title: "Could the plotter read the next course change aloud?",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Feature", "Customer"],
    age: 3,
  },
  {
    title: "Location permission is requested twice on first launch",
    status: "triage",
    priority: 0,
    by: "priya",
    age: 0,
  },
]

const closedWithoutWork: IssueSeed[] = [
  {
    title: "No sound when we dragged anchor last night",
    status: "duplicate",
    priority: 2,
    by: "dev",
    labels: ["Bug", "Customer"],
    duplicateOf: "focus-alarm",
    age: 4,
  },
  {
    title: "Add a 3D view of the wind field",
    status: "canceled",
    priority: 4,
    by: "tomasz",
    size: 8,
    labels: ["Feature"],
    comments: [
      {
        by: "tomasz",
        after: 4,
        text: "I built a rough one over the weekend. It looks wonderful, and I could not answer a single sailing question with it.",
        reactions: { "👀": ["mateo", "hana"] },
      },
      {
        by: "robin",
        after: 20,
        text: "That is the most honest demo we have had. Closing this. The flat map with arrows stays.",
        reactions: { "👍": ["tomasz", "hana"] },
      },
    ],
  },
  {
    title: "Pick any color for the route line",
    status: "canceled",
    priority: 4,
    size: 2,
    labels: ["Feature"],
  },
  {
    title: "Rewrite the tile cache in native code",
    status: "canceled",
    priority: 3,
    who: "mateo",
    size: 8,
    labels: ["Chore", "Performance"],
    relates: ["cold-start"],
  },
]

const done: IssueSeed[] = [
  // This cycle. Two more are sub-issues above.
  {
    title: "App crashes when opening a half-downloaded pack",
    ref: "half-pack-crash",
    status: "done",
    priority: 1,
    who: "priya",
    by: "robin",
    size: 2,
    labels: ["Bug", "Offline"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: 0,
    took: 2,
    relates: ["pack-resume"],
    pr: { number: 903, state: "merged", checks: "passing", review: "approved" },
    body: `If the app is closed during a download, the next start finds a file that ends in the middle and crashes while reading it. Reinstalling was the only way out.

\`\`\`
PackError: expected 2048 grid rows, found 1311
    at readGrid (packs/reader.ts:88)
    at openPack (packs/store.ts:41)
    at startApp (main.ts:23)
\`\`\`

Downloads now go to a temporary name and get their real name after the size and checksum match. A damaged pack is set aside with a message, and it never stops the app from starting.`,
  },
  {
    title: "Switch to the red palette at sunset",
    status: "done",
    priority: 3,
    who: "robin",
    by: "hana",
    size: 3,
    labels: ["Feature"],
    project: "night-mode",
    milestone: "Red palette",
    cycle: 0,
    took: 3,
    pr: { number: 895, state: "merged", checks: "passing", review: "approved" },
    comments: [
      {
        by: "hana",
        after: 9,
        text: "Sunset itself is too early, it is still bright outside. Could we use the end of civil twilight?",
      },
      {
        by: "robin",
        after: 2,
        text: "Changed. The sun is 6 degrees below the horizon when we switch, and the fade takes two minutes.",
        reactions: { "🎉": ["hana"] },
      },
      {
        by: "priya",
        after: 15,
        text: "Sat in the cockpit and watched it happen. I only noticed when it was finished, which is perfect.",
        reactions: { "🚀": ["hana", "robin"] },
      },
    ],
  },
  // One cycle ago. One more is a sub-issue above.
  {
    title: "Redraw 60 map symbols for the red palette",
    status: "done",
    priority: 3,
    who: "hana",
    size: 5,
    labels: ["Chore"],
    project: "night-mode",
    milestone: "Red palette",
    cycle: -1,
    took: 7,
    pr: { number: 883, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Large text pushes the passage summary off screen",
    status: "done",
    priority: 2,
    who: "priya",
    by: "dev",
    size: 3,
    labels: ["Bug", "Accessibility"],
    cycle: -1,
    took: 4,
    pr: { number: 879, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "List downloaded packs and the space they take",
    status: "done",
    priority: 3,
    who: "robin",
    size: 3,
    labels: ["Feature", "Offline"],
    project: "offline-routing",
    milestone: "Forecast packs",
    cycle: -1,
    took: 4,
    pr: { number: 886, state: "merged", checks: "passing", review: "approved" },
  },
  // Two cycles ago.
  {
    title: "Run the route solver without freezing the screen",
    ref: "solver-thread",
    status: "done",
    priority: 2,
    who: "robin",
    by: "ines",
    size: 8,
    labels: ["Feature", "Performance", "Offline"],
    project: "offline-routing",
    milestone: "Solver runs on the phone",
    cycle: -2,
    took: 11,
    relates: ["replan-offline"],
    pr: { number: 858, state: "merged", checks: "passing", review: "approved" },
    body: `The solver now runs on the phone, but on the same thread that draws the map. A 300 mile route froze the app for 9 seconds.

It moves to a worker. The map sends the plan and gets back a progress number and, at the end, the route.

Measured on a mid-range phone, 300 miles, 5 days of forecast:

| | Before | After |
|---|---|---|
| Solve time | 9.0 s | 9.4 s |
| Longest frozen frame | 9.0 s | 24 ms |

Copying the forecast to the worker costs the extra 0.4 s. That is a good trade.`,
    subs: [
      {
        title: "Show solver progress as distance covered",
        status: "done",
        priority: 3,
        who: "mateo",
        size: 2,
        labels: ["Feature"],
        project: "offline-routing",
        milestone: "Solver runs on the phone",
        cycle: -2,
        took: 3,
        pr: { number: 861, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Stop a running solve when the plan changes",
        status: "done",
        priority: 2,
        who: "robin",
        size: 2,
        labels: ["Improvement"],
        project: "offline-routing",
        milestone: "Solver runs on the phone",
        cycle: -2,
        took: 2,
        pr: { number: 864, state: "merged", checks: "passing", review: "approved" },
      },
    ],
  },
  {
    title: "Wind arrows point backwards near the date line",
    status: "done",
    priority: 3,
    who: "priya",
    size: 2,
    labels: ["Bug"],
    cycle: -2,
    took: 2,
  },
  // Three cycles ago.
  {
    title: "Compare up to four routes side by side",
    status: "done",
    priority: 2,
    who: "mateo",
    by: "hana",
    size: 8,
    labels: ["Feature"],
    cycle: -3,
    took: 12,
    relates: ["route-overlap"],
  },
  {
    title: "Keep chart tiles on the phone for a whole coast",
    status: "done",
    priority: 2,
    who: "priya",
    size: 5,
    labels: ["Feature", "Offline"],
    project: "offline-routing",
    cycle: -3,
    took: 7,
  },
  {
    title: "Introduce tide gates with one dismissible card",
    status: "done",
    priority: 3,
    who: "hana",
    size: 2,
    labels: ["Feature"],
    project: "tide-gates",
    milestone: "Released",
    cycle: -3,
    took: 2,
  },
  {
    title: "Answer the ten most common tide gate questions",
    status: "done",
    priority: 4,
    who: "dev",
    size: 1,
    labels: ["Chore", "Customer"],
    project: "tide-gates",
    milestone: "Released",
    cycle: -3,
    took: 2,
  },
  // Four cycles ago.
  {
    title: "Explain why a route waits outside a harbor",
    status: "done",
    priority: 2,
    who: "robin",
    by: "yuna",
    size: 3,
    labels: ["Feature"],
    project: "tide-gates",
    milestone: "Released",
    cycle: -4,
    took: 4,
  },
  {
    title: "Color each gate by whether you can pass now",
    status: "done",
    priority: 3,
    who: "priya",
    size: 3,
    labels: ["Feature", "Accessibility"],
    project: "tide-gates",
    milestone: "Released",
    cycle: -4,
    took: 5,
  },
  {
    title: "Crash reports do not say which plotter it was",
    status: "done",
    priority: 3,
    who: "mateo",
    size: 1,
    labels: ["Bug", "Good first issue"],
    cycle: -4,
    took: 1,
  },
  {
    title: "Wind barbs pile up at low zoom",
    status: "done",
    priority: 3,
    who: "mateo",
    size: 2,
    labels: ["Bug"],
    cycle: -4,
    took: 3,
  },
  // Five cycles ago.
  {
    title: "Gate markers sit 200 metres off in two harbors",
    status: "done",
    priority: 2,
    who: "priya",
    by: "yuna",
    size: 2,
    labels: ["Bug", "Safety"],
    project: "tide-gates",
    milestone: "Gate data for 60 harbors",
    cycle: -5,
    took: 2,
  },
  {
    title: "Drag a waypoint without scrolling the map",
    status: "done",
    priority: 2,
    who: "mateo",
    size: 3,
    labels: ["Improvement"],
    cycle: -5,
    took: 5,
  },
  {
    title: "Stop redrawing the map while the app is in the background",
    status: "done",
    priority: 2,
    who: "robin",
    by: "dev",
    size: 3,
    labels: ["Bug", "Performance"],
    cycle: -5,
    took: 3,
  },
  {
    title: "Say wind directions as words in the screen reader",
    status: "done",
    priority: 3,
    who: "hana",
    size: 2,
    labels: ["Improvement", "Accessibility"],
    cycle: -5,
    took: 3,
  },
  // Six cycles ago.
  {
    title: "List the next three openings on the harbor page",
    status: "done",
    priority: 3,
    who: "priya",
    size: 3,
    labels: ["Feature"],
    project: "tide-gates",
    milestone: "Gate data for 60 harbors",
    cycle: -6,
    took: 4,
  },
  {
    title: "Undo an accidental waypoint delete",
    status: "done",
    priority: 2,
    who: "robin",
    size: 2,
    labels: ["Feature", "Customer"],
    cycle: -6,
    took: 2,
  },
  {
    title: "Planning screen forgets the crew's watch hours",
    status: "done",
    priority: 3,
    who: "mateo",
    size: 1,
    labels: ["Bug"],
    cycle: -6,
    took: 1,
  },
  {
    title: "Share one map component between phone, tablet and plotter",
    status: "done",
    priority: 3,
    who: "mateo",
    by: "robin",
    size: 8,
    labels: ["Chore"],
    cycle: -6,
    took: 10,
  },
  // Seven cycles ago.
  {
    title: "Draw tide gates on the chart",
    status: "done",
    priority: 2,
    who: "priya",
    by: "yuna",
    size: 5,
    labels: ["Feature"],
    project: "tide-gates",
    milestone: "Gate data for 60 harbors",
    cycle: -7,
    took: 8,
  },
  {
    title: "Set up a shelf of real plotters for testing",
    status: "done",
    priority: 3,
    who: "mateo",
    size: 3,
    labels: ["Chore"],
    cycle: -7,
    took: 5,
  },
  {
    title: "Long harbor names hide the arrival time",
    status: "done",
    priority: 4,
    who: "dev",
    size: 1,
    labels: ["Bug", "Good first issue"],
    cycle: -7,
    took: 1,
  },
  {
    title: "Replace the five setup steps with two questions",
    status: "done",
    priority: 3,
    who: "hana",
    size: 3,
    labels: ["Improvement"],
    cycle: -7,
    took: 4,
  },
]

export const APP_ISSUES: IssueSeed[] = [
  ...inProgress,
  ...inReview,
  ...ready,
  ...backlog,
  ...triage,
  ...closedWithoutWork,
  ...done,
]
