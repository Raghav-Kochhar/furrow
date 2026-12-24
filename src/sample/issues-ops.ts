import type { IssueSeed } from "./types.ts"

export const OPS_ISSUES: IssueSeed[] = [
  // In progress
  {
    title: "Night runs arrive 25 minutes late in the south",
    ref: "ops-late-south",
    status: "progress",
    priority: 1,
    who: "lucia",
    by: "dev",
    size: 3,
    labels: ["Bug", "Customer"],
    project: "forecast-delivery",
    cycle: 0,
    due: 1,
    relates: ["pack-cdn"],
    body: `Boats that read from the southern cache get the 18:00 run about 25 minutes after everyone else. The other three regions are inside our ten minute target. Four skippers have written in since the weekend.

**What I see in the log**

\`\`\`
22:41:07 south  warm start   run=18z packs=212
22:41:09 south  pack 1/212   ok 1.8s
22:49:52 south  pack 64/212  retry 1 (origin busy)
22:58:30 south  pack 131/212 retry 3 (origin busy)
23:06:14 south  warm done    25m07s
\`\`\`

**Expected:** done by 22:51 at the latest, as in the north.

The day runs are fine, so I suspect something else is hitting the origin at that hour. Until this is fixed, the southern cache keeps serving the previous run, and the app shows its true age.`,
    comments: [
      {
        by: "lucia",
        after: 2,
        text: "Found the neighbor. The nightly cost export starts at 22:40 and reads the same bucket as the origin. It takes most of the read quota for half an hour.",
        reactions: { "👀": ["omar", "dev"] },
        replies: [
          {
            by: "omar",
            after: 1,
            text: "That export is mine. I can move it to 04:00, nobody reads it before breakfast.",
          },
          { by: "lucia", after: 1, text: "Please do. I still want the south to stop depending on luck, though." },
        ],
      },
      {
        by: "dev",
        after: 5,
        text: "@robin one of the four is leaving for a nine day passage on Saturday. Can I tell her it will be fixed by then?",
      },
      {
        by: "robin",
        after: 1,
        text: "Tell her the export has moved, and that the app always shows how old the forecast is. Promise the rest when @lucia has seen two clean nights.",
        reactions: { "👍": ["dev", "lucia"] },
      },
      {
        by: "lucia",
        after: 14,
        text: "First night with the export moved: 8m40s. One more night, then I add a read limit per job and close this.",
        reactions: { "🎉": ["dev", "omar"] },
      },
    ],
  },
  {
    title: "Send only the tiles that changed since the last run",
    ref: "ops-delta",
    status: "progress",
    priority: 2,
    who: "omar",
    by: "lucia",
    size: 8,
    labels: ["Feature", "Performance"],
    project: "forecast-delivery",
    milestone: "Delta downloads",
    due: 6,
    pr: { number: 604, state: "draft", checks: "pending" },
    body: `A boat that already holds the last run downloads the whole pack again, although most tiles barely move. On a weak link that is the difference between a fresh forecast and none.

### Options

1. **Byte patches** between two packs. Smallest download, but the phone needs the exact old file.
2. **Changed tiles only**, listed in a manifest. Slightly larger, and any phone can check each tile by itself.

I am going with option 2. A tile counts as changed when any value in it moves by more than 0.3 knots or 5 degrees.

| Run | Full pack | Changed tiles | Share |
|---|---|---|---|
| 00z | 18.4 MB | 5.1 MB | 28% |
| 06z | 18.6 MB | 3.9 MB | 21% |
| 12z | 18.3 MB | 6.4 MB | 35% |
| 18z | 18.5 MB | 4.2 MB | 23% |

Errors must not add up: each tile is compared with what the phone holds, never with the run before.`,
    comments: [
      {
        by: "yuna",
        after: 6,
        text: "I don't like 5 degrees as a flat number. In 4 knots of wind the direction swings 40 degrees and nobody cares. In 25 knots, 5 degrees changes the route.",
        replies: [
          {
            by: "omar",
            after: 2,
            text: "Fair. Compare the wind as a vector instead? Then light air stops mattering by itself.",
          },
          {
            by: "yuna",
            after: 1,
            text: "Yes. One threshold, 0.5 knots on the vector difference.",
            reactions: { "👍": ["omar"] },
          },
        ],
      },
      {
        by: "omar",
        after: 20,
        text: "Reran the week with the vector rule. The median drops from 25% of a full pack to 19%, and no route in the comparison set moved by more than two minutes.",
        reactions: { "🚀": ["yuna", "lucia", "tomasz"] },
      },
      {
        by: "lucia",
        after: 3,
        text: "Good. Please put it behind a switch per region, so that I can turn it off for one cache without a release.",
      },
    ],
    subs: [
      {
        title: "Measure tile changes over a week of real runs",
        ref: "ops-delta-sizes",
        status: "done",
        priority: 2,
        who: "yuna",
        size: 2,
        labels: ["Chore"],
        project: "forecast-delivery",
        milestone: "Delta downloads",
        cycle: 0,
        age: 9,
        took: 3,
        blocks: ["ops-delta-fallback"],
      },
      {
        title: "Sign the tile list so a phone can trust it",
        ref: "ops-signed-list",
        status: "done",
        priority: 2,
        who: "omar",
        size: 2,
        labels: ["Feature", "Safety"],
        project: "forecast-delivery",
        milestone: "Delta downloads",
        cycle: 0,
        took: 2,
        pr: { number: 597, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Fall back to a full pack when the base is missing",
        ref: "ops-delta-fallback",
        status: "ready",
        priority: 3,
        who: "omar",
        size: 3,
        labels: ["Feature"],
        project: "forecast-delivery",
        milestone: "Delta downloads",
        cycle: 1,
      },
    ],
  },
  {
    title: "Which alerts are allowed to wake someone up?",
    ref: "ops-alert-rules",
    status: "progress",
    priority: 2,
    who: "lucia",
    by: "lucia",
    size: 3,
    labels: ["Improvement"],
    cycle: 0,
    blocks: ["ops-second-page"],
    body: `We had 31 pages in the last four weeks. I went through all of them.

| Alert | Pages | Needed a person at night |
|---|---|---|
| Disk above 80% | 14 | 0 |
| Model feed stalled | 6 | 5 |
| Sign-in errors | 5 | 2 |
| Slow billing calls | 4 | 0 |
| Cache out of date | 2 | 2 |

So 22 of 31 could have waited for the morning.

**Proposed rule:** an alert may page only if a skipper at sea would notice within the hour, and if the person woken up can do something about it. Everything else goes to the morning list.

Open question: what do we do with sign-in errors? Two were real and three were a single broken script.`,
    comments: [
      {
        by: "omar",
        after: 3,
        text: "I disagree about disk. The one time it matters, the database stops and everything goes with it. I would rather lose some sleep.",
      },
      {
        by: "lucia",
        after: 1,
        text: 'At 80% we have nine days left at the current growth. That is not a night problem. What about paging on "full within 12 hours" instead of a percentage?',
        replies: [
          { by: "omar", after: 2, text: "That works for me. Morning list at 80%, page on the 12 hour estimate." },
          {
            by: "yuna",
            after: 1,
            text: "Best of both. I was on call for six of those fourteen.",
            reactions: { "👍": ["lucia", "omar"] },
          },
        ],
      },
      {
        by: "lucia",
        after: 18,
        text: "Settled: disk pages on the estimate. Sign-in errors page only when more than 50 different accounts fail within ten minutes. @robin please object before Friday if you see it differently.",
      },
    ],
  },
  {
    title: "Restore last night's backup into an empty database",
    ref: "ops-restore",
    status: "progress",
    priority: 2,
    who: "omar",
    by: "lucia",
    size: 3,
    labels: ["Chore", "Safety"],
    due: -2,
    repeat: "1m",
    body: `We take backups every night, and have not restored a complete one this season. A backup that nobody has restored is a hope, not a backup.

- [x] Start an empty database of the same size
- [x] Restore accounts and boats
- [ ] Restore track logs (the large one, about 640 GB)
- [ ] Compare row counts and 200 random boats with the live data
- [ ] Sign in with a test account against the copy
- [ ] Write down how long each step took
- [ ] Delete the copy

Target: everything back within four hours, with written steps that someone other than me can follow.`,
    comments: [
      {
        by: "omar",
        after: 8,
        text: "Accounts and boats took 22 minutes, and the counts match. Track logs are the problem: 3h50m and only 60% done when I stopped it. Building the indexes takes most of that.",
      },
      {
        by: "lucia",
        after: 2,
        text: "Then restore in two stages. People need accounts, boats and current plans to sail. Old tracks can come back the next day.",
        reactions: { "👍": ["omar"] },
      },
      {
        by: "omar",
        after: 16,
        text: "Agreed, and that changes the target: sailing again in one hour, history within a day. I am two days late with this. The second attempt runs tonight without indexes.",
      },
    ],
  },
  {
    title: "Make account deletion one job that can run twice",
    ref: "ops-deletion",
    status: "progress",
    priority: 3,
    who: "yuna",
    by: "dev",
    size: 5,
    labels: ["Improvement"],
    due: 4,
    relates: ["ops-restore", "ops-export"],
    body: `Deleting an account is five manual steps in three places today. If step four fails, nobody can tell what is already gone.

Plan: one job, with each step recorded. Running it again skips what is finished.

- Remove sign-in details at once
- Remove tracks, photos and boat logs within 7 days
- Keep invoices as long as the tax rules demand, without the name
- Send one last email, then forget the address

**Not solved yet:** a restored backup brings deleted people back. I want a short list of deleted account numbers, with nothing else in it, that every restore applies as its last step.`,
    subs: [
      {
        title: "Find every table that still holds an email address",
        status: "done",
        priority: 3,
        who: "yuna",
        size: 1,
        labels: ["Chore"],
        cycle: 0,
        took: 1,
      },
      {
        title: "Keep the invoice, remove the name from it",
        status: "progress",
        priority: 3,
        who: "yuna",
        size: 2,
        labels: ["Improvement"],
        cycle: 0,
        pr: { number: 607, state: "draft" },
      },
    ],
  },

  // In review
  {
    title: "Charged twice when dock wifi drops during checkout",
    ref: "ops-double-charge",
    status: "review",
    priority: 1,
    who: "omar",
    by: "dev",
    size: 2,
    labels: ["Bug", "Customer"],
    project: "billing-refresh",
    cycle: 0,
    due: 0,
    pr: { number: 611, state: "open", checks: "passing", review: "approved" },
    body: `Three customers paid twice this month. All three were on marina wifi.

**Steps**

1. Open checkout and pay for a yearly plan
2. Cut the connection right after pressing **Pay**
3. Reconnect. The app says "Payment not completed" and shows the button again
4. Press **Pay** a second time

**Expected:** the second press finds the first payment and finishes the order.

**Actual:** two payments, one subscription.

**Cause:** the app creates a new order number on every press, so our payment service cannot see that both belong together. The fix creates the number when checkout opens and keeps it until the order is settled.`,
    comments: [
      {
        by: "dev",
        after: 1,
        text: "All three have their money back. One of them was very nice about it, one was not.",
      },
      {
        by: "omar",
        after: 6,
        text: "Fix is up. I replayed the dropped connection 500 times on the test setup: 500 orders, 500 payments.",
        reactions: { "🎉": ["dev", "lucia"], "🚀": ["mateo"] },
        replies: [
          { by: "yuna", after: 1, text: "Did you also try closing the app between the two presses?" },
          {
            by: "omar",
            after: 2,
            text: "Now I did. It works, because the number is stored on the phone before the first request goes out.",
          },
        ],
      },
      { by: "yuna", after: 1, text: "Approved. Can it go out before the weekend crowd?" },
    ],
  },
  {
    title: "Refuse a model run that is missing hours",
    ref: "ops-missing-hours",
    status: "review",
    priority: 2,
    who: "yuna",
    by: "robin",
    size: 3,
    labels: ["Bug", "Safety"],
    project: "forecast-delivery",
    cycle: 0,
    relates: ["ops-early-fetch"],
    pr: { number: 608, state: "open", checks: "passing", review: "changes" },
    body: `Last week we published a run with a hole in it. Hours 54 to 60 never arrived, and the import filled them with the values of hour 53. Routes through that window looked calm when they should have said "no data".

\`\`\`
import run=06z model=coastal
  hours expected 0..120, got 114
  hours 54-60 absent, padded from 53
  status: published
\`\`\`

An incomplete run should never be published as complete. If hours are missing after 20 minutes, keep the previous run, raise an alert, and record which hours are absent.

Done when a test run with any single hour removed is refused.`,
    comments: [
      {
        by: "tomasz",
        after: 4,
        text: "For the record, that padding is older than all of us here. It was meant for one missing hour at the very end of a run.",
      },
      {
        by: "yuna",
        after: 3,
        text: "@robin should we refuse the whole run, or cut it at the first gap? A run that is good for 53 hours still beats yesterday's for a day sail.",
      },
      {
        by: "robin",
        after: 2,
        text: "Cut it, but only if at least 48 hours are left. The app has to show where the forecast ends. Below 48, refuse.",
        reactions: { "👍": ["yuna", "tomasz"] },
      },
      {
        by: "lucia",
        after: 9,
        text: 'Asked for one change in the review: the alert must name the missing hours. "Run incomplete" at 3 in the morning helps nobody.',
      },
    ],
  },
  {
    title: "Stop keeping unpacked forecast grids for 30 days",
    ref: "ops-grid-storage",
    status: "review",
    priority: 3,
    who: "lucia",
    by: "omar",
    size: 2,
    labels: ["Improvement", "Cost"],
    cycle: 0,
    relates: ["ops-half-size"],
    pr: { number: 602, state: "open", checks: "failing", review: "required" },
    body: `Unpacked grids are our largest storage cost, and we only read them while building packs. Each run is 310 GB, and we import four a day.

| Kept for | Stored | Per month |
|---|---|---|
| 30 days (now) | 37.2 TB | 744 EUR |
| 7 days | 8.7 TB | 174 EUR |
| 3 days | 3.7 TB | 74 EUR |

I propose 3 days. The original files stay for a year, and we can unpack a run again in about 11 minutes.

Before merging, check who else reads this bucket.`,
    comments: [
      {
        by: "tomasz",
        after: 5,
        text: "I read it! The skill scores compare each forecast with what happened ten days later. With 3 days those jobs find nothing.",
        replies: [
          {
            by: "lucia",
            after: 1,
            text: "Glad I asked. Do you need the full grids, or only the points near weather buoys?",
          },
          { by: "tomasz", after: 2, text: "Only the points. That is roughly 40 MB per run." },
        ],
      },
      {
        by: "lucia",
        after: 12,
        text: "Then we keep 3 days of grids and a year of buoy points. The check is red because the score test still looks in the old place. I am fixing that today.",
        reactions: { "👍": ["tomasz", "omar"] },
      },
    ],
  },
  {
    title: "Let support extend a trial without an engineer",
    status: "review",
    priority: 3,
    who: "yuna",
    by: "dev",
    size: 2,
    labels: ["Feature"],
    project: "billing-refresh",
    pr: { number: 610, state: "open", checks: "pending", review: "required" },
    link: { title: "Sketch of the support page", url: "https://example.com/driftline/support-trial" },
    body: `I ask an engineer for a longer trial about six times a week. Usually the boat was still on land when the trial started, so the person never got to use it.

What I need on the boat page of the support tool:

- a button that adds 7 or 14 days
- a required reason, one line is enough
- a limit of two extensions per boat, so that I cannot be too kind
- the extension visible in the history, with my name

It should not touch billing for people who already pay.`,
  },

  // Ready
  {
    title: "Page a second person after ten silent minutes",
    ref: "ops-second-page",
    status: "ready",
    priority: 2,
    who: "lucia",
    size: 2,
    labels: ["Improvement"],
    cycle: 0,
  },
  {
    title: "Replace the upload signing keys before they expire",
    status: "ready",
    priority: 2,
    who: "omar",
    size: 2,
    labels: ["Chore"],
    cycle: 1,
    due: 12,
    repeat: "1y",
    relates: ["ops-signed-list"],
    body: `The keys that sign track uploads run out in less than two weeks. If we miss the date, every boat fails to upload at the same moment.

1. Create the new key and let the servers accept both
2. Wait two days, so that phones that were at sea have caught up
3. Sign with the new key only
4. Remove the old key after a week without any use of it

Also add an alert 30 days before the next expiry. We only noticed this one by accident.`,
  },
  {
    title: "Show which boats a subscription covers",
    ref: "ops-covered-boats",
    status: "ready",
    priority: 3,
    who: "yuna",
    size: 3,
    labels: ["Feature", "Customer"],
    project: "billing-refresh",
    milestone: "One plan per boat",
    cycle: 1,
  },
  {
    title: "Delete metrics nobody has looked at since spring",
    status: "ready",
    priority: 4,
    size: 1,
    labels: ["Chore", "Cost", "Good first issue"],
    cycle: 1,
  },

  // Triage
  {
    title: "Status page stayed green during Tuesday's outage",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug"],
    body: `Sign-in was down for about 35 minutes on Tuesday morning. The public status page said "All systems normal" the whole time, and eleven people wrote to ask if it was only them.

I do not know if the page updates by itself or if someone has to do it. If it is by hand, I am happy to be the one, but I need access and a short text to paste.`,
    comments: [
      {
        by: "bosun",
        after: 1,
        text: "Summary: the status page only checks that the home page loads. It has no check for sign-in, so it could not notice this outage.\n\nSuggested: Bug, medium priority, size 2. It fits next to the current work on alert rules, which lucia leads.",
        reactions: { "👍": ["dev"] },
      },
      {
        by: "dev",
        after: 2,
        text: "@robin until this is fixed, may I post updates there myself? Eleven emails saying the same thing took me the whole morning.",
      },
    ],
  },
  {
    title: "Receipt shows the wrong tax for a Norwegian address",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug", "Customer"],
    project: "billing-refresh",
    body: `A customer in Bergen bought a yearly plan for 84.00 EUR before tax. The receipt lists 20% tax (16.80 EUR). Norway charges 25%, which would be 21.00 EUR.

He changed his country from the United Kingdom to Norway in the same session, just before he paid. The address on the receipt is correct, and only the rate is wrong.

Is this one receipt, or everyone who moves country during checkout?`,
    comments: [
      {
        by: "bosun",
        after: 1,
        text: "Likely cause: the tax rate is read when checkout opens and is not refreshed when the country changes. I found 4 receipts in the last 90 days where the rate does not match the address. All 4 changed country during checkout.\n\nNo open issue describes this. Suggested owner: omar.",
        reactions: { "👀": ["omar"] },
      },
      { by: "omar", after: 4, text: "That sounds right. I take it once the double charge is out." },
    ],
  },
  {
    title: "Can a customer get a copy of all their data?",
    ref: "ops-export",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Feature"],
  },
  {
    title: "Password emails go to spam at one mail provider",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Bug"],
  },

  // Backlog
  {
    title: "Move everyone from personal plans to boat plans",
    ref: "ops-boat-plans",
    status: "backlog",
    priority: 3,
    who: "omar",
    by: "omar",
    size: 8,
    labels: ["Feature"],
    project: "billing-refresh",
    milestone: "One plan per boat",
    blocks: ["ops-covered-boats"],
    body: `Today a plan belongs to a person. A couple with one boat pays twice or shares a password, and support spends time on both.

**After the move:** the plan belongs to the boat, and everyone on board uses it.

Rules I would like to agree on before writing any code:

- Nobody pays more than before in the first year
- Nobody loses access on the day of the move
- Two plans on one boat become one, and the unused months are added to the end

This waits while forecast delivery has our attention.`,
    subs: [
      {
        title: "Decide who pays when two owners share a boat",
        status: "backlog",
        priority: 3,
        who: "omar",
        size: 2,
        project: "billing-refresh",
        milestone: "One plan per boat",
      },
      {
        title: "Write the email that explains the new price",
        status: "backlog",
        priority: 4,
        who: "dev",
        size: 1,
        labels: ["Chore"],
        project: "billing-refresh",
        milestone: "One plan per boat",
      },
    ],
  },
  {
    title: "Who may remove a crew member from a boat?",
    status: "backlog",
    priority: 3,
    by: "robin",
    size: 2,
    labels: ["Feature"],
    project: "crew-sharing",
    milestone: "Invite and join",
    body: `We need an answer before the invite screens are drawn.

- **Owner only.** Simple, but a delivery skipper cannot run a crew while the owner is at home.
- **Owner and skipper.** Fits how boats work. Then someone has to be marked as skipper, and that can change halfway through a passage.
- **Anyone.** No.

I lean towards the second. What happens to the plan on the removed person's phone: does it vanish, or does it stay as it was at that moment? At sea I would never take a route away from someone.`,
  },
  {
    title: "Load test plan sync with eight phones on one boat",
    status: "backlog",
    priority: 4,
    size: 3,
    labels: ["Chore", "Performance"],
    project: "crew-sharing",
    milestone: "Live plan sync",
  },
  {
    title: "Give developers a small forecast set for local work",
    status: "backlog",
    priority: 4,
    by: "yuna",
    size: 2,
    labels: ["Improvement"],
  },

  // Finished
  {
    title: "Serve forecast packs from regional caches",
    ref: "pack-cdn",
    status: "done",
    priority: 2,
    who: "lucia",
    by: "lucia",
    size: 8,
    labels: ["Feature", "Performance"],
    project: "forecast-delivery",
    milestone: "Regional caches",
    cycle: -1,
    took: 11,
    blocks: ["ops-delta"],
    pr: { number: 581, state: "merged", checks: "passing", review: "approved" },
    body: `Every boat downloads from one place in northern Europe. From the Caribbean a pack takes 74 seconds on a good link, and many downloads never finish.

Put a cache in each of four regions. A cache holds the two newest runs, and the app asks the nearest one first.

**Rules**

- A cache never serves a run without saying how old it is
- If a cache is down, the app goes to the origin by itself
- Turning off one region takes one command

**Done when** nine out of ten boats have a new run within ten minutes of its release.`,
    comments: [
      {
        by: "lucia",
        after: 90,
        text: "All four regions are live. A pack in the Caribbean now takes 9 seconds instead of 74. 93% of boats had the noon run within ten minutes.",
        reactions: { "🎉": ["robin", "omar", "dev"], "🚀": ["tomasz", "mateo"] },
      },
      {
        by: "omar",
        after: 2,
        text: "I switched off the western cache without warning during the afternoon rush. No failed downloads, just slower ones.",
        reactions: { "👀": ["lucia"] },
      },
      { by: "lucia", after: 1, text: "So that was you. Next time a hint, please. It works, so I am closing this." },
    ],
    subs: [
      {
        title: "Choose four regions from last season's downloads",
        status: "done",
        priority: 2,
        who: "lucia",
        size: 1,
        labels: ["Chore"],
        project: "forecast-delivery",
        milestone: "Regional caches",
        cycle: -3,
        took: 2,
      },
      {
        title: "Fill each cache before the first boat asks",
        status: "done",
        priority: 2,
        who: "omar",
        size: 3,
        labels: ["Improvement", "Performance"],
        project: "forecast-delivery",
        milestone: "Regional caches",
        cycle: -2,
        took: 5,
        pr: { number: 566, state: "merged", checks: "passing", review: "approved" },
      },
    ],
  },
  {
    title: "One page where support can look up a boat",
    status: "done",
    priority: 3,
    who: "yuna",
    by: "dev",
    size: 5,
    labels: ["Feature"],
    cycle: -3,
    took: 7,
    pr: { number: 548, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Write down what to do when a model feed stalls",
    status: "done",
    priority: 2,
    who: "lucia",
    size: 2,
    labels: ["Chore"],
    cycle: -4,
    took: 3,
  },
  {
    title: "Store wind grids in half the space",
    ref: "ops-half-size",
    status: "done",
    priority: 3,
    who: "omar",
    size: 5,
    labels: ["Improvement", "Performance", "Cost"],
    cycle: -5,
    took: 8,
  },
  {
    title: "Split the monthly cloud bill by team",
    status: "done",
    priority: 4,
    who: "lucia",
    size: 2,
    labels: ["Chore", "Cost"],
    cycle: -5,
    took: 3,
  },
  {
    title: "Sign-in codes expire before satellite mail arrives",
    status: "done",
    priority: 2,
    who: "yuna",
    by: "dev",
    size: 1,
    labels: ["Bug", "Customer"],
    cycle: -6,
    took: 1,
  },
  {
    title: "Fetch a model run while it is still being published",
    ref: "ops-early-fetch",
    status: "done",
    priority: 2,
    who: "omar",
    size: 5,
    labels: ["Improvement"],
    cycle: -6,
    took: 9,
  },
  {
    title: "Nightly backup skipped the accounts database",
    status: "done",
    priority: 2,
    who: "lucia",
    by: "lucia",
    size: 2,
    labels: ["Bug"],
    cycle: -7,
    took: 2,
    relates: ["ops-restore"],
    body: `The backup job reported success for six nights while it skipped the accounts database. We renamed that database, and the job still looked for the old name.

\`\`\`
backup boats     ok  41 GB
backup tracks    ok  612 GB
backup accounts  not found, skipping
result: success
\`\`\`

A missing database must fail the job. The job now also compares its list with what is really on the server, and complains about anything it does not know.

No data was lost. We took a backup by hand within the hour.`,
  },
  {
    title: "Shut down the old login server",
    status: "done",
    priority: 3,
    who: "omar",
    size: 3,
    labels: ["Chore"],
    cycle: -7,
    took: 5,
  },

  // Closed without work
  {
    title: "Build our own queue for incoming model runs",
    gone: "archived",
    status: "canceled",
    priority: 3,
    who: "omar",
    by: "omar",
    size: 8,
    labels: ["Feature"],
    project: "forecast-delivery",
    comments: [
      {
        by: "omar",
        after: 5,
        text: "I sketched this for a day. We have 16 imports in 24 hours. A database table and a lock do the same job in 60 lines.",
      },
      {
        by: "lucia",
        after: 1,
        text: "And nobody has to learn a new thing at 3 in the morning. Closing it?",
        reactions: { "👍": ["omar", "yuna"] },
      },
      { by: "omar", after: 1, text: "Closing. It would have been fun." },
    ],
  },
  {
    title: "Send forecast packs by email to boats at sea",
    gone: "deleted",
    status: "canceled",
    priority: 4,
    by: "dev",
    labels: ["Feature", "Customer"],
  },
  {
    title: "Boats off Namibia keep getting an old forecast",
    status: "duplicate",
    priority: 2,
    by: "dev",
    labels: ["Bug", "Customer"],
    project: "forecast-delivery",
    duplicateOf: "ops-late-south",
  },
]
