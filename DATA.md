# Helpers' data

Helpers keeps everything in one brain branch, `helpers`: a note for each suggestion a helper makes, a record of each helper's last run, and the "Don't ask about" list. It reads no other branch. The helpers themselves (the first is **Brain Check**) read whatever their persona lets them, and write here, and only here: a helper never changes any other note unasked.

```
helpers/
  dont-ask-about.md            the "Don't ask about" list, yours to edit
  suggestions/<id>.md          one note per suggestion, from any helper
  runs/<helper>.md             one note per helper: when it last ran and what it found
  chats.md                     the chats Helpers started, which it sends your answers to
```

Every note here is Markdown with YAML front matter. Front-matter values are plain or quoted (JSON-style double quotes, or YAML single quotes), and a list is written either `[a, "b"]` or as `- item` lines under its key. Helpers ignores fields and sections it doesn't know, and keeps them when it changes a note.

## `helpers/suggestions/<id>.md`

One note per suggestion, open to any helper. `<id>` is the day it was made and a few words of the question, in lowercase with hyphens, such as `2026-12-29-when-does-the-boiler-service-fall-due`; it only has to be new in the folder.

**The note's `title` is its question**, so one `brain_list` of `helpers/suggestions` shows every question asked so far, whatever its state. A helper never asks a question that is already there, and opens a note only when its title isn't enough.

```markdown
---
title: "Is the boiler service still due in February?"
helper: brain-check
kind: stale
state: waiting
about: 2027-02-10
made: 2026-12-29T05:04:00Z
notes:
  - home/boiler.md
  - home/landlord.md
replies: ["Yes, still February", "It moved", "No service this year"]
---
# Is the boiler service still due in February?

## Why

The note on the boiler says its yearly service is in February, but it was written in 2025 and the landlord's note says they changed engineers in the summer.

## What would get better

You'd be reminded in time to let the engineer in, and the boiler note would say who to call now.
```

| Part | Meaning | Required |
|------|---------|----------|
| `title` | The question, as the user will read it: one sentence, ending with `?`. | Yes |
| `helper` | Which helper made it, by its id: `brain-check` for Brain Check. | Yes |
| `kind` | What sort of suggestion it is, in the helper's own words. Brain Check's are `gap` (something live with too little in the brain to be useful), `stale` (a fact that has likely changed) and `contradiction` (two notes, or a note and the calendar, that disagree). | Yes, for Brain Check |
| `state` | `waiting`, `snoozed`, `answered` or `dismissed` (see below). | Yes |
| `until` | With `snoozed`: the day, `YYYY-MM-DD`, it is waiting again from. | With `snoozed` |
| `about` | The day the suggestion is about, `YYYY-MM-DD`, such as a trip's start, when there is one. | No |
| `made` | When it was made, an ISO 8601 time with its offset or `Z`. | Yes |
| `notes` | The paths of the notes it came from, whole brain paths, branch first. | Yes, when it came from notes |
| `replies` | Ready-made replies the user can pick instead of typing. | No |
| `## Why` | Why it is asking: what it saw, in a sentence or two. | Yes |
| `## What would get better` | What answering would make better for the user, in a sentence. **A suggestion without one isn't shown**: if nothing would get better, it shouldn't be asked. | Yes |

### Its state

| `state` | Meaning |
|---------|---------|
| `waiting` | Asked, and waiting on the user. Shown on the Suggestions page. Only these count towards a helper's limit of waiting suggestions. |
| `snoozed` | Put off until `until`. From that day on it is waiting again, and shown and counted as one; a snoozed note with no `until` is waiting already. Snooze in Helpers sets `until` a week on: hidden for 7 days, then waiting again. |
| `answered` | The user answered, and the answer has been filed: set by the agent that filed it, once it has. Until then the note stays `waiting`, and Helpers shows the answer as being filed. |
| `dismissed` | The user doesn't want to be asked this. It is never asked again, as its title stays in the folder. |

A note with no front matter, no `title`, no `helper` or a `state` not in this list can't be read: it isn't shown, and the page says how many couldn't be.

### After it is answered

Room is left in each note for what happens after the user answers. Each section comes after `## What would get better`, in this order, and only once there is something to put in it:

````markdown
## Answer

It moved to March: the new engineer is Hollis Heating, 0161 496 0000.

## Changes

### `home/boiler.md`

Before:

```markdown
Serviced each February by Greenway Gas.
```

After:

```markdown
Serviced each March by Hollis Heating (0161 496 0000), since 2026.
```

## Couldn't change

- `home/landlord.md`: the chat's persona can't write in `home`, so the landlord's note still names Greenway Gas.
````

| Part | Meaning |
|------|---------|
| `answered` in the front matter | When the user answered, an ISO 8601 time. |
| `dismissed` in the front matter | When the user dismissed it, an ISO 8601 time. |
| `## Answer` | The user's answer, as they gave it. |
| `## Changes` | One `### ` heading per changed note, its path in backticks, then its text before and after, each in a fenced block (of more backticks than the text holds, when it holds some). A new note has no `Before:`. |
| `## Couldn't change` | One list item per note that couldn't be changed: its path in backticks, then why. The answer stays kept: the note stays `waiting`, with its `## Answer`, and Helpers shows the why and offers to send the answer again. |
| `put-back` in the front matter | When the answer's changes were put back from History, an ISO 8601 time. |
| `## Put back` | One list item per note put back to its text before: its path in backticks. |
| `## Couldn't put back` | One list item per note that wasn't put back: its path in backticks, then why, such as that it has changed since. |

### What changes it

- **Snooze and Dismiss** are Helpers' own writes, on the suggestion's note, at the version it read: `state: snoozed` with `until`, or `state: dismissed` with `dismissed`. A note changed since isn't written over: Helpers reads it again and shows it as it is now.
- **Don't ask about this topic,** offered with Dismiss, adds one list item to the end of the "Don't ask about" note, after showing the user the line, the question by default, to change.
- **Send,** on each suggestion, passes its answer to Helpers' chat (see [`helpers/chats.md`](#helperschatsmd)). Answers sent while that chat's turn runs wait, and go together, in one message, when it ends. That chat's agent files each one: it changes only the notes the answer calls for, then records on the suggestion's note `state: answered`, `answered`, `## Answer` and `## Changes`, or, for a note it can't change, `## Couldn't change`. A write the brain holds for review or declines isn't a change: it goes under `## Couldn't change`, never `## Changes`. The answer is the user's approval: it asks no second question. The message names the `brain-check` skill, which an agent that lacks it says, telling the user to add it from Helpers' `examples/library/`.
- **Work through it with me,** on the Suggestions page and beside Brain Check, passes a message to a chat beside Helpers, naming the `brain-check` skill and the topic the user typed, if any. That chat's agent asks the user one question at a time, with no daily limit, and updates the notes as answers come; a waiting suggestion an answer settles is recorded as Send's are: `state: answered`, `answered`, `## Answer` and `## Changes`, or `## Couldn't change`. When it can't change a note for a question it asked new in the chat, with no suggestion note yet, it writes one, as any suggestion is written, with `## Why` and `## What would get better`, `state: waiting`, the answer under `## Answer` and `## Couldn't change`, so the answer is kept.
- **Put it back,** from History, passes a message to a chat beside Helpers, whose agent writes each changed note's text before back, but only over its text after, never over a change made since, then records `put-back`, `## Put back` and `## Couldn't put back`.

## `helpers/chats.md`

The chats Helpers started itself, by session ID, oldest first, the newest 20. Helpers writes it, never a helper. Send, Work through it with me and Put it back go to the newest of these that is still open, which Helpers puts beside it first (`aioe/chats.show`). With none open, Helpers puts no chat beside it, so the host starts one with the persona picked in the chat column (apps spec S20), and Helpers adds it here. So a message never goes to a helper's run chat, whose persona may write only in `helpers`, nor to a chat the user started.

```markdown
---
title: "Helpers' chats"
---
# Helpers' chats

The chats Helpers started to file your answers in, oldest first. Helpers sends to the newest of them that is still open, and starts a new one when none is. Helpers keeps this note: you needn't change it.

- `0b6f2c1e-5d3a-4e8f-9a71-2c4d6e8f0a1b`
```

## `helpers/runs/<helper>.md`

One note per helper, named by its id (`helpers/runs/brain-check.md`), which the helper rewrites at the end of each run.

```markdown
---
title: "Brain Check"
helper: brain-check
ran: 2026-12-29T05:04:00Z
asked: 2
---
# Brain Check

## Found

Two things coming up that the brain is thin on: the boiler service and Ada's birthday. The rest of what's live looks right.

## Seen

- `home/boiler.md` 7f3a9c04
- `home/landlord.md` 2b81e0d7
- `people/ada.md` c40d12a9
- `helpers/suggestions/2026-12-29-is-the-boiler-service-still-due-in-february.md` 91ab3356 waiting
- `helpers/suggestions/2026-12-20-who-is-the-new-dentist.md` 5e6f70b1 snoozed until 2027-01-03
```

| Part | Meaning |
|------|---------|
| `helper` | The helper's id. Missing: the note's name. |
| `ran` | When its last run finished, an ISO 8601 time with its offset or `Z`. Missing, or not a time: it hasn't run. |
| `asked` | How many new suggestions that run made, a whole number, `0` when it found nothing that needs the user. |
| `## Found` | What it found, in a sentence or two, said plainly. A brain in good shape is a good result: "Nothing that needs you." |
| `## Seen` | Optional, the helper's own: what it saw on that run, so the next can tell what is new, as the brain gives each note a version but no date. One list item per note: its path in backticks, then the version the brain gave; for a suggestion, then its `state`, and `until <day>` when snoozed. Helpers doesn't show it. |

The Suggestions page uses the latest `ran` of any helper for its empty state, "Checked this morning at 5:04. Nothing needs you." With no run recorded it says no helper has run yet, never that all is well. The Helpers page shows each helper with what it does (Brain Check's description is in the app's code), when it last ran and what it found.

## `helpers/dont-ask-about.md`

The "Don't ask about" list: topics no helper asks about. It is yours: open it and edit it as any note. A helper reads it before asking, and never adds to it by itself; Dismiss offers to add a topic, and only with your yes.

**Helpers writes it, empty, the first time it is opened** if it isn't there, so the brain holds the `helpers` branch before Brain Check's first run (the engine won't start a run whose persona names a branch the brain doesn't hold). It never writes over one that is there.

```markdown
---
title: "Don't ask about"
---
# Don't ask about

Topics no helper asks you about. Put each on a line of its own, starting with a dash, such as `- my old flat`. Take one out to be asked about it again. Only you add to this list: a helper never does.

- my old flat
- the 2024 tax return
```

| Part | Meaning |
|------|---------|
| Each list item (`- ` or `* `), anywhere in the body | One topic, in plain words. A helper treats it broadly: anything about that topic isn't asked. |
| Anything else | Ignored. |
