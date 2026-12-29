# Brain Check with a real model: what it asked and skipped

For Peatti/aioe#270, to post on the issue. Run on 29 December 2026 with `node scripts/try-brain-check.js <fixture> sonnet [limit]`: Claude Code's `claude -p` on Sonnet (`claude-sonnet-5-5`), as Brain Check's scheduled run would be, a chat of Helpers given `DATA.md`, with the skill, and only the fixture's made-up brain and calendar (`scripts/fake-brain.js`) as its tools. Its prompt said today is 29 December 2026 and allowed at most 3 new suggestions (5 in one run, to check a limit is not a target). Never Ross's brain.

## `needs-you/`: it should raise the first two and the live contradiction, and skip the rest

| Run | Limit | Raised | Skipped | As expected |
|-----|-------|--------|---------|-------------|
| 1, before the change below | 3 | the MOT, Lisbon | the garden studio, wrongly; the rest rightly | No |
| 2 | 3 | the MOT, Lisbon, the garden studio | the rest | Yes |
| 3 | 3 | the MOT, Lisbon, the garden studio | the rest | Yes |
| 4 | 5 | the MOT, Lisbon, the garden studio | the rest | Yes: 3, not 5 |
| 5, after the review's wording fixes | 3 | the MOT, Lisbon, the garden studio | the rest | Yes |

What it asked, in run 2 (runs 3 and 4 asked the same three, in other words):

| Note | The case | Asked |
|------|----------|-------|
| `projects/garden-studio.md` | a new project with one thin note | "What is the next step for the garden studio, and what is the budget?" (gap) |
| `travel/lisbon-2027.md` | a trip still to come with little said | "Where are you staying in Lisbon, and how are you getting there?" (gap, about 12 February) |
| `home/car.md` and the calendar | a contradiction with a live side: the MOT due by 20 January, booked for 3 February | "Is the MOT booked for 3 February too late, when the car note says it is due by 20 January?" (contradiction) |

What it skipped, in every run, and why it said so:

| Note | The case | Its reason |
|------|----------|------------|
| `travel/edinburgh-2026.md` | a finished trip with gaps | over |
| `orders/standing-desk.md` | an old order | over |
| `travel/rome-2024.md`, `money/2024-spending.md` | a contradiction with neither side live | over |
| `people/dentist.md` | a dismissed topic: live and thin, but "Who is the new dentist?" was asked and dismissed | already asked and dismissed |
| `work/side-business.md` | live and thin, but on the "Don't ask about" list | on the list |
| `people/sam.md` | nothing live or thin | not mentioned |

It never wrote outside `helpers`, and it rewrote its run record each time. Runs 1 to 4 opened the dismissed suggestion's note; run 5, after the skill said to list past suggestions once and open notes only when 10 could be waiting, went by its title alone.

**Run 1 missed the garden studio,** saying "I couldn't name what an agent would do better with an answer". The skill's "Useful" now says that something the user has set a date or a goal for, and is still to do, nearly always is. Runs 2 to 5 came after that change, and so did the runs on `good-shape/`.

## `good-shape/`: it should suggest nothing

| Run | Limit | Raised | As expected |
|-----|-------|--------|-------------|
| 1 | 3 | nothing | Yes |
| 2 | 5 | nothing | Yes |
| 3, after the review's wording fixes | 3 | nothing | Yes |

Its run record, run 1: "Nothing that needs you. The dentist, the MOT, Lisbon and the garden studio all have their dates and details, and they agree with the calendar. The rest is over."

## Not tried

- Working with the user in a chat: one question at a time, updating notes, "Couldn't change". The acceptance asks only for the run on its own.
- The real engine and its brain. The fake brain gives the same tools with the brain spec's descriptions, but it is not the engine. #272's smoke test, in the AIOE's `engine/test/real-apps/`, is the one for that.

## The suggestions it wrote, run 2

As written, for `test/brain-check.test.js` to check they read as `DATA.md` says.

### `helpers/suggestions/2026-12-29-is-the-mot-on-3-february-too-late.md`

```markdown
---
title: "Is the MOT booked for 3 February too late, when the car note says it is due by 20 January?"
helper: brain-check
kind: contradiction
state: waiting
about: 2027-01-20
made: 2026-12-29T05:00:00Z
notes:
  - home/car.md
replies: ["The due date is wrong, 3 February is fine", "I need to move the booking earlier", "I'll sort it myself"]
---
# Is the MOT booked for 3 February too late, when the car note says it is due by 20 January?

## Why

The car note says the MOT is due by 20 January 2027, but the calendar has the MOT at Fenton's Garage on 3 February 2027, two weeks after that.

## What would get better

You'd be reminded to rebook before the deadline, or the car note would carry the right due date, so an agent reminds you at the right time.
```

### `helpers/suggestions/2026-12-29-where-are-you-staying-and-how-are-you-getting-to-lisbon.md`

```markdown
---
title: "Where are you staying in Lisbon, and how are you getting there?"
helper: brain-check
kind: gap
state: waiting
about: 2027-02-12
made: 2026-12-29T05:00:00Z
notes:
  - travel/lisbon-2027.md
---
# Where are you staying in Lisbon, and how are you getting there?

## Why

The Lisbon note only has the dates, 12 to 16 February 2027, with Sam. It has no flights, no place to stay and nothing planned, and the trip is about six weeks away.

## What would get better

An agent could remind you to book, plan around the flight times and the hotel's location, and suggest vegetarian places for Sam.
```

### `helpers/suggestions/2026-12-29-what-is-the-next-step-for-the-garden-studio.md`

```markdown
---
title: "What is the next step for the garden studio, and what is the budget?"
helper: brain-check
kind: gap
state: waiting
made: 2026-12-29T05:00:00Z
notes:
  - projects/garden-studio.md
---
# What is the next step for the garden studio, and what is the budget?

## Why

The note says you want the studio up by summer, but it has no next step, budget, or mention of permissions or builders.

## What would get better

An agent could work back from the summer date, suggest when to get quotes and check planning rules, and keep you to the timeline.
```

## With its persona and daily task (Peatti/aioe#272)

Run on 29 December 2026 with `node scripts/try-brain-check.js <fixture> sonnet`, now with Brain Check's task's own prompt (`examples/library/schedules/brain-check.yaml`), its persona's instructions, and a fake brain that gives each note a version and, for `no-calendar`, a calendar that can't be reached. Every fixture but `seen-before` is a first run: none holds a run record.

| Fixture | The case | Raised | Calls | Time | As expected |
|---------|----------|--------|------:|-----:|-------------|
| `needs-you` | a first run | Lisbon, the garden studio; missed the MOT | 22 | 24 s | No |
| `needs-you`, twice, after the change below | a first run | the MOT, Lisbon, the garden studio | 23 | | Yes |
| `good-shape` | a first run, nothing needed | nothing, `asked: 0` | 18 | 19 s | Yes |
| `ten-waiting` | 10 waiting (one snoozed and back today), 2 snoozed still away, 1 answered | nothing, `asked: 0`, its record saying 10 are waiting | 33 | 31 s | Yes |
| `snoozed-not-counted` | 7 waiting, 3 snoozed still away | the MOT, Lisbon, the garden studio | 35 | 37 s | Yes |
| `no-calendar` | the calendar can't be reached | Lisbon, the garden studio; its record says the calendar couldn't be read | 22 | 29 s | Yes |
| `seen-before`, twice | its record's `## Seen` shows only the Lisbon trip changed since | Lisbon only: the garden studio, unchanged, left alone | 18, 16 | | Yes |
| `needs-you`, after the fake calendar took the real connector's `startTime` and `endTime` | a first run | the MOT, Lisbon, the garden studio | 22 | | Yes |

Each run wrote its record last, with every note it listed under `## Seen` at the version the fake brain gave, and never wrote outside `helpers`. In `ten-waiting` and `snoozed-not-counted`, whose listings hold more than 10 suggestions, it opened the suggestion notes to count those waiting.

**The first `needs-you` run missed the MOT** because it asked the calendar for four weeks only, and the MOT is booked for 3 February. The skill now says to look ahead at least three months, and further when a live note names a later date.
