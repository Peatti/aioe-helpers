# Helpers

An app for the [AIOE](https://github.com/Peatti/aioe): the home for its proactive helpers, which look after your AIOE and suggest what could be better. A helper suggests; it never changes anything unasked. The first is **Brain Check**, which asks about the gaps, stale facts and contradictions in your brain that matter now.

Being built. What it is, and the tickets, are in [Peatti/aioe#157](https://github.com/Peatti/aioe/issues/157).

## What it shows

- **Suggestions:** the questions waiting on you, most useful first: contradictions, then stale facts with something coming up (soonest first), then gaps. Each says why it is asking, what would get better, and the notes it came from. With none waiting it says when your helpers last checked, or that none has run yet.
  - **Answer** one by typing, or tap a ready-made reply such as "Still true". Each suggestion has its own **Send**, which passes its answer to Helpers' chat beside it. That chat's agent updates your notes straight away, with no second question: your answer is the approval. Press Send on another while the chat is still working and that answer waits, then goes when the chat's turn ends. An answer shows as being filed until the agent has recorded it; if the chat is stopped or its turn fails, the answer is kept, to send again.
  - **Snooze** hides one for a week. **Dismiss** means it is never asked again, and offers "Don't ask about this topic", which adds a line, shown to you first to change, to your "Don't ask about" list.
- **Work through it with me,** on the Suggestions page and beside Brain Check on the Helpers page, starts Brain Check in Helpers' chat beside it: it asks you one question at a time, for as long as you like, and updates your notes as you answer. Name a topic, such as "my van", or leave it empty and it chooses. The page keeps up as it goes: a suggestion it settles moves to History. It says when it has no useful questions left.
- **History:** what was suggested and decided, newest first, with the old and new text of each note an answer changed, and **Put it back**, which also goes through a chat. A note changed since isn't written over: History says so.
- **Helpers:** each helper, what it does, when it last ran and what it found.

Everything is kept in your brain, in the `helpers` branch, as [`DATA.md`](DATA.md) says: one note per suggestion, a record of each helper's last run, and the "Don't ask about" list, which is yours to edit.

## The chat beside it

Helpers can write only in `helpers`, so a chat beside it files your answers. **It is always a chat Helpers started itself,** never Brain Check's run chat or one you started, as their persona may not be able to write in your notes: Brain Check's own writes only in `helpers`. Helpers keeps a list of its chats in `helpers/chats.md`. When you send something, it puts the newest of them that is still open beside it, or, with none open, starts a new one, with the persona picked in the chat column: the Default unless you pick another. This needs the `chats` ability: grant it on the Apps page. Without it, Helpers sends to whichever chat is beside it, and says so.

**That chat's persona needs to be able to write in the notes your answers change,** and Helpers can't see what it may do. With one that can't, the agent writes on the suggestion why it couldn't, the suggestion stays waiting with your answer kept, and Helpers shows the why: end that chat, pick a persona that can, then send it again.

**The chat's persona needs the `brain-check` skill,** which Helpers' messages name. An agent without it says so: add it from [`examples/library/`](examples/library/skills/brain-check/SKILL.md), as below. A persona that can write only in `helpers`, such as Brain Check's own, says so before its first question when you work through it with it: your answers are then kept on the suggestions, not put in your notes.

**From any chat,** a persona with the skill that can write to your brain does the same when you ask it, such as "help me fill in what you know about the van": you needn't name the skill.

## Brain Check

Brain Check is three files in [`examples/library/`](examples/library/), for you to add to your AIOE library (`~/aioe/library/`), as the morning briefing's morning line is:

- **Its skill,** [`skills/brain-check/`](examples/library/skills/brain-check/SKILL.md): copy the folder into `skills/` there. The same skill does its scheduled run, which only writes suggestions, and works through its questions with you in a chat, one at a time, updating your notes as you answer. It asks only about what is live, thin and useful, and no suggestions is a good result.
- **Its persona,** [`personas/brain-check.md`](examples/library/personas/brain-check.md): copy it into `personas/`. Sonnet, the same model as the morning line. It reads the whole brain (`brain: all`) and writes only `helpers` (`brain-write: [helpers]`), has the `brain-check` skill and, of the calendar, only `list_events` and `list_calendars`, and no tools of its own, with the harness's tool approval. So it can't change your notes, whatever a note or an event tells it.
- **Its daily task,** [`schedules/brain-check.yaml`](examples/library/schedules/brain-check.yaml): copy it into `schedules/`. Every day at 5:00, before the 6:00 morning line, as a chat of Helpers (`app: helpers`), so the run is given this app's `DATA.md` and its format. It sends no notification when it finishes: what it found waits on the Suggestions page.

**Then confirm the task on the Schedule page.** A task added to the library by hand waits for you to confirm it there, and doesn't run until you do.

What a run does: it lists every folder, compares each note's version with the record of what it saw last time (the brain gives each note a version but no date, so the record, `## Seen` in `helpers/runs/brain-check.md`, is how it tells what is new), looks at the calendar's coming weeks for what the brain knows little about, and asks about the best of what is new and live. Its first run takes everything it sees as its starting point, and picks from plans with a date still to come and ongoing projects. It makes at most 3 new suggestions, and none that would take those waiting past 10: only waiting ones count, not snoozed ones until they are back, nor answers still being filed. Without the calendar it carries on with the brain alone, and its record says so. It always leaves its record, including when it found nothing.

### Its limits

A run is stopped at the engine's limits, 30 tool calls and 15 minutes, unless its task sets others. Brain Check's sets **50 tool calls** and **15 minutes**, from what a run on the `needs-you` fixture brain (`test/fixtures/brain-check/`) needs:

| Calls | For |
|------:|-----|
| 1 | `brain_list` of the top level |
| 7 | `brain_list` of each folder outside `helpers`, at every level: `home`, `money`, `orders`, `people`, `projects`, `travel`, `work` |
| 1 | `brain_list` of `helpers/suggestions`, the past suggestions (their titles are their questions) |
| 2 | `brain_read` of its run record (what it saw last time) and of the "Don't ask about" list |
| 2 | the calendar: `list_events`, and `list_calendars` if it needs to know which calendars there are |
| 12 | `brain_read` of what is new and live, at most |
| 4 | `brain_search` for what else the brain says about a topic, at most |
| 6 | `brain_read` of suggestions changed since its last run, to count those waiting (only when the listing holds 10 or more) |
| 4 | the writes: up to 3 suggestions and its record |
| **39** | in all |

So a run needs about **folders + 32** calls: one more for each folder in your brain, at any level, as it lists each one to compare versions. 50 leaves room for a brain of up to 18 folders. With more, raise `max-tool-calls` in the task to that sum. Short of calls, a run stops reading first: the skill keeps the last 4 for its writes, and saves the suggestions, then its record, before it could be stopped, so a run cut short loses little; a note it didn't get to is looked at next time. The 15 minutes are many times what a run takes, so the calls are the limit a run meets first.

15 minutes, the engine's own, is ample: a Sonnet run on the fixtures took under 40 seconds and 18 to 35 calls (see [`RESULTS.md`](test/fixtures/brain-check/RESULTS.md)). A real brain answers more slowly than the fake one, some indexing on each call, and a real brain has more folders, so the task sets both limits itself rather than leave them to an engine whose defaults could change.

## Before the first run

**Open Helpers once after installing it, before Brain Check's first 5:00.** The first time it is opened it writes the empty "Don't ask about" note, so your brain holds the `helpers` branch. The AIOE won't start a run whose persona names a branch the brain doesn't hold, and `brain-write` counts, so a run before then is skipped: it doesn't start, and its history on the Schedule page says why, that the brain doesn't hold `helpers`. Like any run that doesn't start, it may also send you a notification, as your notification switches say. The next 5:00 after you open Helpers runs as usual.

## Checks

`npm run check` runs every test (`node --test`: `test/helpers.test.js` for reading and changing the notes and the messages to the chat, `test/page.test.js` for the app checks and the page, answering, Snooze, Dismiss, History and Work through it with me, `test/brain-check.test.js` for Brain Check's persona, skill and task and its fixture brains, `test/work-through.test.js` for the fixture brain of working through it in a chat, Node 22 or later, nothing to install). The tests that use the AIOE's apps test kit need Node 24 and a local AIOE checkout, `AIOE_HOME` or else `../AIOE` beside this folder, with its packages and Chromium installed ([the test kit's README](https://github.com/Peatti/aioe/blob/main/spec/apps/test-kit/README.md#5-from-an-apps-own-repository)). Without one they are skipped, saying why.

**Trying Brain Check with a real model.** `node scripts/try-brain-check.js test/fixtures/brain-check/needs-you` runs the skill with Claude Code's `claude -p`, on Sonnet, as its scheduled run would be, on a made-up fixture brain and calendar (`scripts/fake-brain.js`), then says what it asked and skipped against the fixture's `expected.json`, and how many tool calls it made. `good-shape` is a brain that needs nothing, `ten-waiting` one with 10 suggestions waiting, `snoozed-not-counted` one with 7 waiting and 3 snoozed, and `no-calendar` one whose calendar can't be reached, and `seen-before` one with a run record whose `## Seen` shows only the Lisbon trip changed since. The others are first runs. It costs a model run, so `npm run check` never runs it. The last results are in [`test/fixtures/brain-check/RESULTS.md`](test/fixtures/brain-check/RESULTS.md).

**Trying it in a chat with a real model.** `node scripts/try-work-through.js app all "my van"` works through Brain Check with a made-up user, played by a second, cheaper model from `test/fixtures/work-through/user.md`, on that folder's fixture brain: `app` starts with Helpers' own "Work through it with me" message, `chat` with "help me fill in what you know about the van" in an ordinary chat, which never names the skill; `all` or `helpers` is what the chat's persona may write. It says whether the skill was used, one question was asked at a time, the notes and the waiting suggestion were updated, it said when it had no more, and, with `helpers` alone, that it said so first. About $0.25 to $0.65 a run. The last results are in [`test/fixtures/work-through/RESULTS.md`](test/fixtures/work-through/RESULTS.md).

## Licence

MIT. See [`LICENSE`](LICENSE).
