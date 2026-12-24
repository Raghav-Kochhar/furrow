import type { IssueSeed } from "./types.ts"

export const HUB_ISSUES: IssueSeed[] = [
  {
    title: "Hub reboots when Wi-Fi starts on a low battery",
    ref: "hub-brownout",
    status: "progress",
    priority: 1,
    who: "jonah",
    by: "freya",
    size: 5,
    labels: ["Bug", "Battery"],
    project: "hub-two",
    milestone: "Second board spin",
    cycle: 0,
    due: -2,
    body: `Below about 3.5 V on the cell, turning on Wi-Fi pulls the 3.3 V rail under the brownout limit and the hub restarts. It then tries Wi-Fi again, so it can loop until the battery is flat.

\`\`\`
[  12.418] power: cell 3.46 V, 18 %
[  12.420] wifi: radio on, tx 20 dBm
[  12.423] reset: brownout, rail below 2.93 V
[   0.000] boot: hub-fw 2.7.1, reason=brownout
\`\`\`

**Steps**

1. Discharge the cell to 3.46 V.
2. Hold the button until the light blinks.
3. Watch the serial console.

**Expected:** the hub joins Wi-Fi, or stays on Bluetooth and says why.

Two parts to the fix: start the radio at lower power in firmware, and change the regulator on the next board. Both matter, because boards already on boats only get the first one.`,
    comments: [
      {
        by: "freya",
        after: 3,
        text: "Scope on the 3.3 V rail, cell at 3.46 V:\n\n| Transmit power | Peak current | Lowest rail |\n|---|---|---|\n| 20 dBm | 520 mA | 2.71 V |\n| 17 dBm | 405 mA | 2.89 V |\n| 14 dBm | 310 mA | 3.02 V |\n\nThe dip is only 380 µs wide, but that is plenty.",
        reactions: { "👀": ["jonah"] },
      },
      {
        by: "jonah",
        after: 5,
        text: "14 dBm it is, then. I also wait for the GPS to finish its burst before the radio comes up. 50 starts at 3.42 V, no resets.",
        reactions: { "🎉": ["freya", "dev"] },
        replies: [
          {
            by: "freya",
            after: 1,
            text: "Try it cold too. Cell resistance roughly doubles at 5 °C and that is a normal March morning.",
          },
          {
            by: "jonah",
            after: 16,
            text: "Cold it fails 3 times out of 50. Adding a second step down to 11 dBm below 8 °C.",
          },
        ],
      },
      {
        by: "dev",
        after: 4,
        text: "Eleven boats have written in about this. @robin I am telling them to charge above 30% until the update is out, shout if you want different wording.",
      },
      {
        by: "robin",
        after: 2,
        text: "Wording is good. Please list the eleven somewhere so we can check on them after the release.",
      },
    ],
    pr: { number: 418, state: "draft", checks: "pending" },
    blocks: ["hub-parts-order"],
    relates: ["hub-low-battery-update"],
  },
  {
    title: "Depth reads 0.0 m when the sounder loses bottom",
    ref: "hub-depth-zero",
    status: "review",
    priority: 1,
    who: "jonah",
    by: "dev",
    size: 2,
    labels: ["Bug", "Safety", "Customer"],
    cycle: 0,
    due: 1,
    body: `In deep water the sounder keeps talking but leaves the depth empty. We read the empty field as zero, so the shallow alarm goes off in 200 m of water.

\`\`\`
$SDDBT,41.3,f,12.6,M,6.9,F*0A
$SDDBT,,f,,M,,F*28
\`\`\`

**What happens:** the hub publishes \`depth=0.0\`, and the app sounds the alarm.

**What should happen:** the hub publishes "no reading", and the app shows dashes and the age of the last good value.

A false alarm is bad on its own. The worse part is that crews learn to mute it.`,
    comments: [
      {
        by: "dev",
        after: 1,
        text: "The skipper who reported this has turned the alarm off for good. I asked her to turn it back on once this ships.",
      },
      {
        by: "jonah",
        after: 6,
        text: "Fixed in the parser: an empty field is now a missing value, all the way to the app. I replayed 14 hours of recorded sentences and got 0 false zeros, down from 212.",
        reactions: { "🚀": ["dev", "robin"], "👍": ["hana"] },
      },
      {
        by: "hana",
        after: 3,
        text: "@robin does the plotter app already draw dashes for a missing depth, or does it keep the old number?",
      },
      {
        by: "robin",
        after: 2,
        text: "It keeps the old number for 10 seconds, then dashes. That is fine for this release.",
      },
    ],
    pr: { number: 421, state: "open", checks: "passing", review: "required" },
  },
  {
    title: "Pass 240 hours of salt fog",
    ref: "hub-salt-fog",
    status: "progress",
    priority: 2,
    who: "freya",
    by: "freya",
    size: 8,
    labels: ["Chore", "Enclosure"],
    project: "hub-two",
    milestone: "Salt fog test",
    cycle: 0,
    due: 12,
    body: `Six units go into the chamber at 35 °C with a 5% salt spray. We pass when every unit still works and no water has reached the board.

- [x] Units 1 to 6 assembled with production gaskets
- [x] Baseline photos and contact resistance
- [x] 48 hours: all six fine
- [ ] 96 hours: connector corrosion on five units
- [ ] 240 hours with the new connector shell
- [ ] Open all six and look for salt inside

The chamber is booked for two more weeks. A restart after that costs us a month, so the connector decision has to come first.`,
    subs: [
      {
        title: "White crust on the wind connector after 96 hours",
        ref: "hub-crust",
        status: "progress",
        priority: 2,
        who: "freya",
        by: "freya",
        size: 3,
        labels: ["Bug", "Enclosure"],
        project: "hub-two",
        milestone: "Salt fog test",
        cycle: 0,
        due: 3,
        body: `Five of the six units have a white, powdery crust around the wind connector. The plating has worn through at the thread, and the zinc shell under it is corroding. The pins still look clean.

Contact resistance, average of all pins:

| Unit | 0 h | 48 h | 96 h |
|---|---|---|---|
| 1 | 8 mΩ | 9 mΩ | 41 mΩ |
| 2 | 8 mΩ | 8 mΩ | 37 mΩ |
| 3 | 7 mΩ | 9 mΩ | 11 mΩ |
| 4 | 9 mΩ | 9 mΩ | 52 mΩ |
| 5 | 8 mΩ | 10 mΩ | 44 mΩ |
| 6 | 8 mΩ | 9 mΩ | 39 mΩ |

Unit 3 had grease on the thread by accident. That is a hint, but nobody will regrease a connector every spring.

Replacement candidates: a stainless shell, or a glass-filled plastic one.`,
        comments: [
          {
            by: "freya",
            after: 2,
            text: "Samples of both shells arrive tomorrow. Stainless is 2.10 more per unit, plastic is 0.40 less.",
          },
          {
            by: "hana",
            after: 3,
            text: "Plastic threads worry me. People tighten these with pliers, standing on a wet deck.",
            replies: [
              {
                by: "freya",
                after: 20,
                text: "You were right to worry. The plastic one stripped at 1.9 Nm, and a tired person with pliers does 3.",
              },
              { by: "hana", after: 1, text: "Stainless, then?" },
              {
                by: "freya",
                after: 1,
                text: "Stainless. Two shells go into the chamber tonight.",
                reactions: { "👍": ["hana", "jonah"] },
              },
            ],
          },
          { by: "jonah", after: 6, text: "Same footprint? I would rather not redo the pin map." },
          { by: "freya", after: 1, text: "Same footprint, same pins. You will not notice." },
        ],
        link: { title: "Stainless shell drawing", url: "https://example.com/drawings/m12-shell-316" },
        blocks: ["hub-gasket", "hub-parts-order"],
      },
      {
        title: "Retest the gasket with the new screw torque",
        ref: "hub-gasket",
        status: "ready",
        priority: 3,
        who: "freya",
        by: "freya",
        size: 2,
        labels: ["Chore", "Enclosure"],
        project: "hub-two",
        milestone: "Salt fog test",
        cycle: 1,
      },
      {
        title: "Replace the button membrane with a molded part",
        status: "done",
        priority: 2,
        who: "freya",
        by: "hana",
        size: 5,
        labels: ["Improvement", "Enclosure"],
        project: "hub-two",
        milestone: "Salt fog test",
        cycle: -1,
        took: 7,
      },
      {
        title: "Photograph all six units before the chamber run",
        status: "done",
        priority: 4,
        who: "hana",
        by: "freya",
        size: 1,
        labels: ["Chore"],
        project: "hub-two",
        milestone: "Salt fog test",
        cycle: 0,
        took: 1,
      },
    ],
  },
  {
    title: "Heel angle drifts two degrees while motoring",
    ref: "hub-heel-drift",
    status: "review",
    priority: 2,
    who: "jonah",
    by: "dev",
    size: 3,
    labels: ["Bug"],
    cycle: 0,
    body: `With the engine at 2,400 rpm the heel reading creeps up to 1.9° over an hour, on a boat that is sitting upright. It goes back to zero a few minutes after the engine stops.

**Cause:** engine vibration peaks at 3.1 g next to the companionway, and we run the accelerometer at a range of 2 g. The clipped peaks are not symmetric, so the average moves.

\`\`\`c
// before
accel_set_range(ACCEL_2G);
// after
accel_set_range(ACCEL_8G);
accel_set_lowpass_hz(5);
\`\`\`

At 8 g we lose two bits of resolution. The filter gives most of that back, and noise stays under 0.1°.`,
    comments: [
      { by: "jonah", after: 4, text: "One hour on the shaker table: drift is 0.1° now, was 1.9°." },
      {
        by: "freya",
        after: 5,
        text: "Lovely. Did you check the lag? A 5 Hz filter should be invisible, but gusts are what people look at.",
      },
      {
        by: "jonah",
        after: 2,
        text: "About 60 ms, so nobody will see it. The build is red because the old test expects raw counts at 2 g. I am updating the recording, not the limit.",
        reactions: { "👍": ["freya"] },
      },
    ],
    pr: { number: 416, state: "open", checks: "failing", review: "required" },
  },
  {
    title: "Choose a charging connector that works with wet hands",
    ref: "hub-charging",
    status: "progress",
    priority: 2,
    who: "hana",
    by: "freya",
    size: 5,
    labels: ["Feature", "Battery", "Enclosure"],
    project: "hub-two",
    milestone: "First 200 units",
    cycle: 0,
    due: 5,
    body: `The rubber flap on the current charging port is the part people complain about most. It tears, and then water gets in. We need one answer before we order parts.

**A. Magnetic pads.** Easy in the dark and nothing to tear. The pads are exposed, so they corrode if they carry voltage while wet.

**B. Wireless coil.** Fully sealed. We measured 62% efficiency, and the hub gets 14 °C warmer inside.

**C. Sealed USB-C.** Any cable works. It needs a flap or a cap, which is where we started.

I lean towards A, if we can keep the pads dead until a charger is really there.

Open question: how strong can the magnet be before it disturbs the compass?`,
    comments: [
      {
        by: "freya",
        after: 2,
        text: "I would go for the coil. No holes in the box means no leaks, ever.",
      },
      {
        by: "hana",
        after: 1,
        text: "It also means a charger that has to line up to within 6 mm, on a boat that is moving. I tried it on the ferry. I managed 4 out of 10.",
      },
      {
        by: "jonah",
        after: 2,
        text: "14 °C warmer inside is a problem for me as well. Charging stops when the cell reaches 45 °C, and a cabin in July is halfway there before we start.",
        reactions: { "👀": ["freya", "hana"] },
      },
      {
        by: "freya",
        after: 18,
        text: "Fine, I give up on the coil. For the pads: a small switch keeps them at 0 V until the charger answers. One part, 0.35 a unit.",
        replies: [
          { by: "hana", after: 1, text: "That is exactly the bit I was missing. Thank you." },
          { by: "jonah", after: 1, text: "Compass is 0.8° off with the magnet 40 mm away. We can calibrate that out." },
        ],
      },
      {
        by: "hana",
        after: 5,
        text: "Going with magnetic pads. @robin this adds about a week for the new mold, and I would rather take it now than after 200 units.",
        reactions: { "👍": ["robin", "freya", "jonah"] },
      },
    ],
    link: { title: "Charging sketches, round 3", url: "https://example.com/design/hub-charging-3" },
    blocks: ["hub-parts-order"],
  },
  {
    title: "Resume an interrupted firmware update",
    ref: "hub-ota-resume",
    status: "progress",
    priority: 2,
    who: "jonah",
    by: "jonah",
    size: 8,
    labels: ["Feature", "Customer"],
    cycle: 0,
    body: `An update is 1.4 MB. On marina Wi-Fi it often stops part of the way, and today the hub starts again from zero. Some boats have never finished one.

**Plan**

- Split the image into 359 chunks of 4 KB, each with its own checksum.
- Remember which chunks have arrived. That is a 45-byte map in flash.
- After a reconnect, ask only for the missing ones.
- Check the signature of the whole image before the hub switches over.

The running firmware stays untouched until the last step, so losing power at any point is safe.

**Not in this issue:** smaller updates that send only the changes.`,
    comments: [
      {
        by: "dev",
        after: 6,
        text: "One customer has started the same update 23 times. He has asked me, politely, whether it is a joke.",
        reactions: { "👀": ["jonah", "freya"] },
      },
      {
        by: "jonah",
        after: 14,
        text: "On the bench I cut the Wi-Fi at random every 20 to 90 seconds. All 30 updates finished, and the slowest took 9 minutes.",
        reactions: { "🎉": ["dev", "freya", "hana"] },
      },
      { by: "freya", after: 2, text: "Can you leave that rig running over the weekend? I would like to see 500." },
    ],
    subs: [
      {
        title: "Keep a map of received chunks in flash",
        status: "done",
        priority: 2,
        who: "jonah",
        by: "jonah",
        size: 2,
        labels: ["Feature"],
        cycle: 0,
        took: 2,
        pr: { number: 412, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Check the image signature before switching over",
        status: "done",
        priority: 2,
        who: "jonah",
        by: "freya",
        size: 3,
        labels: ["Feature", "Safety"],
        cycle: -1,
        took: 4,
        pr: { number: 405, state: "merged", checks: "passing", review: "approved" },
      },
      {
        title: "Carry on over Bluetooth when Wi-Fi drops",
        status: "ready",
        priority: 3,
        who: "jonah",
        by: "jonah",
        size: 3,
        labels: ["Improvement"],
        cycle: 1,
      },
    ],
  },
  {
    title: "Last minute of the log is lost on power cut",
    ref: "hub-log-loss",
    status: "review",
    priority: 2,
    who: "jonah",
    by: "jonah",
    size: 3,
    labels: ["Bug"],
    cycle: 0,
    body: `The logger collects 60 seconds in memory before it writes. When someone flips the main switch at the dock, that minute is gone, and so is the arrival time.

**Change:** append to flash every 5 seconds, and close the file properly at the next start.

I was worried about wear, so I did the sum. We write 17,280 times a day instead of 1,440, but only appends. The number of erases depends on how much we log, not on how often, so it stays the same.

Tested with a relay that cuts the power at random moments.`,
    comments: [
      {
        by: "jonah",
        after: 5,
        text: "200 power cuts. Worst loss is 5 seconds, and every file opened again afterwards.",
      },
      {
        by: "freya",
        after: 3,
        text: "What happens if the cut lands during an erase? That takes up to 300 ms, and your relay may simply never have hit it.",
        reactions: { "👀": ["jonah"] },
        replies: [
          {
            by: "jonah",
            after: 4,
            text: "Good catch. It hit one in 200, by luck. I will trigger the relay from the erase itself.",
          },
          { by: "freya", after: 1, text: "Then I am happy once that run is clean." },
        ],
      },
    ],
    pr: { number: 409, state: "open", checks: "passing", review: "changes" },
    blocks: ["log-export"],
  },
  {
    title: "Status light you can read from the helm",
    ref: "hub-light",
    status: "review",
    priority: 3,
    who: "hana",
    by: "hana",
    size: 2,
    labels: ["Improvement"],
    project: "hub-two",
    milestone: "First 200 units",
    cycle: 0,
    body: `The light has nine patterns today, and nobody on the team could name more than three. This brings it down to four. The rhythm carries the meaning, so it also works for people who cannot tell red from green.

| Light | Meaning |
|---|---|
| One slow pulse | All good |
| Two short blinks | Looking for GPS |
| Steady | Charging |
| Fast blinking | Needs attention, open the app |

After sunset it drops to 5% brightness. The hub knows its position and the time, so there is no setting for this.`,
    comments: [
      {
        by: "hana",
        after: 4,
        text: 'Tested with five people from the sailing club, 3 m away in full sun. All five got "needs attention" right. Two took "steady" to mean "on".',
      },
      {
        by: "jonah",
        after: 2,
        text: "Could steady become a slow fade up and down while charging? It costs me nothing.",
      },
      {
        by: "hana",
        after: 1,
        text: "Too close to the slow pulse. I am keeping steady: it only shows on the charger, so the charger explains it.",
        reactions: { "👍": ["jonah"] },
      },
    ],
    pr: { number: 420, state: "open", checks: "pending", review: "approved" },
    relates: ["hub-charging"],
  },
  {
    title: "Bring the factory test down to four minutes",
    ref: "hub-factory",
    status: "progress",
    priority: 3,
    who: "freya",
    by: "freya",
    size: 5,
    labels: ["Improvement", "Performance"],
    project: "hub-two",
    milestone: "First 200 units",
    cycle: 0,
    body: `One board takes 11 minutes. For 200 units that is almost 37 hours of somebody standing next to a fixture.

| Step | Now | Goal |
|---|---|---|
| Flash firmware | 95 s | 60 s |
| Trim sensors | 260 s | 70 s |
| Radio check | 120 s | 40 s |
| Wind and depth inputs | 70 s | 30 s |
| Sleep current | 90 s | 30 s |
| Print label | 25 s | 10 s |

Most of the trim time is waiting for one sensor to settle before we start the next. They can all settle together.`,
    comments: [
      {
        by: "freya",
        after: 8,
        text: "Down to 9:05 with the faster flash and the shorter radio check. The trims are the rest.",
      },
      {
        by: "jonah",
        after: 3,
        text: "Do not cut the sleep current step below 30 seconds. The GPS takes 22 to go quiet, and you would fail good boards.",
      },
      { by: "freya", after: 1, text: "Noted, 30 is the floor.", reactions: { "👍": ["jonah"] } },
    ],
    subs: [
      {
        title: "Let all sensors settle at once during trim",
        status: "progress",
        priority: 3,
        who: "freya",
        by: "jonah",
        size: 3,
        labels: ["Improvement", "Performance"],
        project: "hub-two",
        milestone: "First 200 units",
        cycle: 0,
      },
      {
        title: "Print the serial label from the test script",
        status: "ready",
        priority: 4,
        who: "freya",
        by: "freya",
        size: 1,
        labels: ["Improvement", "Good first issue"],
        project: "hub-two",
        milestone: "First 200 units",
        cycle: 0,
      },
      {
        title: "Build a second spring-pin fixture",
        status: "done",
        priority: 3,
        who: "freya",
        by: "freya",
        size: 5,
        labels: ["Chore"],
        project: "hub-two",
        milestone: "First 200 units",
        cycle: -2,
        took: 6,
      },
    ],
  },
  {
    title: "Export the sailing log from the hub",
    ref: "log-export",
    status: "ready",
    priority: 2,
    who: "jonah",
    by: "robin",
    size: 5,
    labels: ["Feature"],
    project: "polar-learning",
    cycle: 1,
    body: `The hub keeps about 90 days of wind, boat speed, heel, depth and position. Today the only way to get it out is a cable and a laptop.

We want one file per trip, from leaving the dock to coming back, that a person can save and our own tools can read.

**Done when**

- [ ] A trip can be requested by date, over Wi-Fi
- [ ] An 8-hour trip arrives in under 30 seconds
- [ ] Gaps are marked as gaps, not filled in
- [ ] The file says which hub and which firmware wrote it

It has to wait for the power cut fix. A trip without its last minute has no arrival.`,
    comments: [
      {
        by: "ines",
        after: 5,
        text: "For learning polars I need one row per second, with true timestamps. Averages over a minute hide every tack.",
      },
      {
        by: "jonah",
        after: 3,
        text: "One row per second is what we store, so you get it as is. An 8-hour trip is about 3.5 MB. @robin is it fine to leave the share button for later and ship the file first?",
        reactions: { "👍": ["ines"] },
      },
      { by: "robin", after: 2, text: "Yes. File first." },
    ],
    subs: [
      {
        title: "Write down the log file format",
        status: "done",
        priority: 3,
        who: "jonah",
        by: "ines",
        size: 2,
        labels: ["Chore"],
        project: "polar-learning",
        cycle: -2,
        took: 3,
      },
      {
        title: "Name each trip after its harbors",
        status: "backlog",
        priority: 4,
        by: "hana",
        size: 2,
        labels: ["Improvement"],
        project: "polar-learning",
      },
    ],
  },
  {
    title: "Order parts for the first 200 units",
    ref: "hub-parts-order",
    status: "ready",
    priority: 2,
    who: "freya",
    by: "freya",
    size: 2,
    labels: ["Chore"],
    project: "hub-two",
    milestone: "First 200 units",
    cycle: 1,
    due: 14,
    body: `Everything is quoted except the parts we are still arguing about. Longest lead times first:

- Regulator: 7 weeks, waits for the reboot fix
- Connector shell: 5 weeks, waits for salt fog
- Charging pads and magnet: 4 weeks, waits for the mold
- Battery cell: 3 weeks, ready to order
- Everything else: in stock

Order 220 sets. We lost 6% of the boards in the last run, and one missing connector stops a whole unit.`,
  },
  {
    title: "Refuse updates below 20 percent battery",
    ref: "hub-low-battery-update",
    status: "ready",
    priority: 3,
    who: "jonah",
    by: "dev",
    size: 1,
    labels: ["Improvement", "Battery", "Good first issue"],
    cycle: 0,
    relates: ["hub-ota-resume"],
  },
  {
    title: "Wind speed freezes in heavy rain",
    status: "triage",
    priority: 2,
    by: "dev",
    labels: ["Bug", "Customer"],
    age: 1,
    body: `Reported by a customer on a 34-foot sloop. In a downpour the wind speed stuck at 17.2 knots for about six minutes, while the real wind went from 15 to well over 25. The direction kept moving normally.

It came back without a restart. He says it has happened twice before, always in rain. He has the masthead cups, not the ultrasonic sensor, and firmware 2.7.0.

I have his log file for the day and can ask for more.`,
    comments: [
      {
        by: "bosun",
        after: 1,
        text: "Summary: speed stops and direction continues, so the cable and the power are probably fine. In the attached log the pulse count is exactly 0 for 6 min 12 s, and the hub repeats its last value. Two older reports mention rain as well. Suggested: Bug, high priority, assign to @jonah.",
        reactions: { "👍": ["dev"] },
      },
      {
        by: "jonah",
        after: 4,
        text: "Two bugs, then: water in the cup sensor, and us repeating a stale value as if it were live. The second one is ours.",
      },
    ],
  },
  {
    title: "Two hubs on one pontoon answer to one phone",
    status: "triage",
    priority: 3,
    by: "dev",
    labels: ["Bug"],
    age: 2,
    comments: [
      {
        by: "bosun",
        after: 1,
        text: 'Summary: both hubs still have the factory name "Driftline hub", and the app connects to the stronger signal. No sign that data was mixed between the boats. One question is open: were both hubs set up from the same account?',
      },
      {
        by: "dev",
        after: 5,
        text: "Asked. Two accounts, two brothers, boats side by side. They found it funny, luckily.",
      },
    ],
  },
  {
    title: "Hub too hot to touch on a dark deck",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Customer", "Enclosure"],
    age: 3,
  },
  {
    title: "Can the button beep be turned off?",
    status: "triage",
    priority: 0,
    by: "dev",
    labels: ["Feature", "Customer"],
    age: 5,
  },
  {
    title: "Sound the anchor alarm without a phone",
    status: "backlog",
    priority: 2,
    by: "robin",
    size: 5,
    labels: ["Feature", "Safety"],
    body: `If the phone dies at night, nobody hears that the boat is dragging. The hub has the position and a buzzer, so it could keep watch by itself.

Things to settle first:

- Is the buzzer loud enough to wake someone two cabins away? It measures 71 dB at one meter.
- How does the hub tell a swing from a drag? A circle is simple, but the wind turns.
- What does a whole night with GPS on cost? My guess is 9% of the battery.`,
  },
  {
    title: "Can we calibrate the compass without sailing circles?",
    status: "backlog",
    priority: 3,
    by: "jonah",
    size: 5,
    labels: ["Improvement"],
    body: `Setup asks people to sail two slow circles. Support says about one in three skips it, and their heading is then off by up to 12°.

An idea: over a normal day the boat points in most directions anyway. We could compare the compass with the GPS course whenever the boat moves faster than 3 knots, and correct it slowly.

What I do not know is how well this holds in a strong cross current, where course and heading really do differ.`,
  },
  {
    title: "Recover a hub that no longer starts",
    status: "backlog",
    priority: 3,
    by: "dev",
    size: 1,
    labels: ["Chore", "Good first issue"],
  },
  {
    title: "Support a second wind sensor on the stern",
    status: "backlog",
    priority: 4,
    by: "jonah",
    size: 3,
    labels: ["Feature"],
  },
  {
    title: "Is a small solar panel worth the space?",
    status: "backlog",
    priority: 0,
    by: "freya",
    labels: ["Battery"],
  },
  {
    title: "Pair with a button press, not a code",
    status: "backlog",
    priority: 3,
    by: "hana",
    size: 3,
    labels: ["Improvement"],
  },
  {
    title: "Shallow alarm rings in the middle of the bay",
    status: "duplicate",
    priority: 2,
    by: "dev",
    labels: ["Bug", "Customer"],
    duplicateOf: "hub-depth-zero",
  },
  {
    title: "Fill the whole enclosure with epoxy",
    status: "canceled",
    priority: 3,
    who: "freya",
    by: "jonah",
    size: 3,
    labels: ["Improvement", "Enclosure"],
    project: "hub-two",
    milestone: "Salt fog test",
    comments: [
      {
        by: "freya",
        after: 6,
        text: "It keeps the water out. It also adds 180 g, and we could never replace a battery again.",
      },
      {
        by: "jonah",
        after: 2,
        text: "The battery settles it for me. A box you throw away after three seasons is not what we want to sell.",
        reactions: { "👍": ["freya", "hana"] },
      },
    ],
  },
  {
    title: "Read the fuel level from the tank sender",
    status: "canceled",
    priority: 4,
    by: "dev",
    labels: ["Feature"],
  },
  {
    title: "Set the depth offset for transducer and keel",
    status: "done",
    priority: 2,
    who: "jonah",
    by: "dev",
    size: 3,
    labels: ["Feature", "Safety"],
    cycle: -1,
    took: 3,
    relates: ["hub-depth-zero"],
    pr: { number: 401, state: "merged", checks: "passing", review: "approved" },
  },
  {
    title: "Bring up the second board",
    ref: "hub-bringup",
    status: "done",
    priority: 2,
    who: "freya",
    by: "freya",
    size: 8,
    labels: ["Chore"],
    project: "hub-two",
    milestone: "Second board spin",
    cycle: -3,
    took: 11,
    relates: ["hub-factory"],
    subs: [
      {
        title: "Charger is stuck at 100 mA",
        status: "done",
        priority: 2,
        who: "freya",
        by: "jonah",
        size: 2,
        labels: ["Bug", "Battery"],
        project: "hub-two",
        milestone: "Second board spin",
        cycle: -4,
        took: 3,
        body: `All five boards charge at 100 mA instead of 800 mA, so a full charge takes more than a day.

The charger falls back to 100 mA when it cannot read the cell temperature. On this board the temperature pin goes to the wrong side of a 10 kΩ resistor, so it always reads as too cold.

- [x] Cut the trace and add a wire on the five boards
- [x] Measure again: 790 mA
- [x] Correct the schematic for the next spin`,
        comments: [
          {
            by: "jonah",
            after: 3,
            text: "I spent a morning looking for this in firmware. Nice to be innocent for once.",
          },
          {
            by: "freya",
            after: 2,
            text: "Entirely mine. I have added the temperature pin to the review checklist.",
            reactions: { "👍": ["jonah"] },
          },
        ],
      },
      {
        title: "Move the GPS antenna away from the radio",
        status: "done",
        priority: 2,
        who: "freya",
        by: "jonah",
        size: 5,
        labels: ["Improvement"],
        project: "hub-two",
        milestone: "Second board spin",
        cycle: -4,
        took: 6,
      },
      {
        title: "Port the sensor drivers to the new board",
        status: "done",
        priority: 3,
        who: "jonah",
        by: "jonah",
        size: 3,
        labels: ["Chore"],
        project: "hub-two",
        milestone: "Second board spin",
        cycle: -3,
        took: 5,
        pr: { number: 382, state: "merged", checks: "passing", review: "approved" },
      },
    ],
  },
  {
    title: "Bluetooth drops when the phone goes below deck",
    status: "done",
    priority: 2,
    who: "jonah",
    by: "dev",
    size: 3,
    labels: ["Bug", "Customer"],
    cycle: -5,
    took: 4,
  },
  {
    title: "Average the apparent wind over whole waves",
    status: "done",
    priority: 3,
    who: "jonah",
    by: "ines",
    size: 5,
    labels: ["Improvement"],
    project: "polar-learning",
    cycle: -5,
    took: 8,
  },
  {
    title: "Position jumps 300 m under a bridge",
    status: "done",
    priority: 2,
    who: "jonah",
    by: "dev",
    size: 3,
    labels: ["Bug"],
    cycle: -6,
    took: 5,
  },
  {
    title: "Rewrite the quick start card with drawings",
    status: "done",
    priority: 4,
    who: "hana",
    by: "dev",
    size: 2,
    labels: ["Improvement"],
    cycle: -6,
    took: 2,
  },
  {
    title: "Get sleep current under 40 microamps",
    status: "done",
    priority: 2,
    who: "freya",
    by: "jonah",
    size: 5,
    labels: ["Improvement", "Battery"],
    project: "hub-two",
    milestone: "Second board spin",
    cycle: -7,
    took: 7,
  },
  {
    title: "Run every firmware build on a real board",
    status: "done",
    priority: 3,
    who: "jonah",
    by: "jonah",
    size: 5,
    labels: ["Chore"],
    cycle: -7,
    took: 6,
  },
]
