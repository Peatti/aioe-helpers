# Helpers

An app for the [AIOE](https://github.com/Peatti/aioe): the home for its proactive helpers, which look after your AIOE and suggest what could be better. A helper suggests; it never changes anything unasked. The first is **Brain Check**, which asks about the gaps, stale facts and contradictions in your brain that matter now.

Being built. What it is, and the tickets, are in [Peatti/aioe#157](https://github.com/Peatti/aioe/issues/157).

## What it shows

- **Suggestions:** the questions waiting on you, most useful first: contradictions, then stale facts with something coming up (soonest first), then gaps. Each says why it is asking, what would get better, and the notes it came from. With none waiting it says when your helpers last checked, or that none has run yet.
  - **Answer** one by typing, or tap a ready-made reply such as "Still true". Answers wait on the page until you press **Send**, which passes them all, in one message, to a chat beside Helpers. That chat's agent updates your notes straight away, with no second question: your answer is the approval. An answer shows as being filed until the agent has recorded it; if the chat is stopped or its turn fails, the answer is kept, to send again.
  - **Snooze** hides one for a week. **Dismiss** means it is never asked again, and offers "Don't ask about this topic", which adds a line, shown to you first to change, to your "Don't ask about" list.
- **History:** what was suggested and decided, newest first, with the old and new text of each note an answer changed, and **Put it back**, which also goes through a chat. A note changed since isn't written over: History says so.
- **Helpers:** each helper, what it does, when it last ran and what it found.

Everything is kept in your brain, in the `helpers` branch, as [`DATA.md`](DATA.md) says: one note per suggestion, a record of each helper's last run, and the "Don't ask about" list, which is yours to edit.

## The chat beside it

Helpers can write only in `helpers`, so a chat beside it files your answers. **Its persona needs to be able to write in the notes your answers change,** and Helpers can't choose it or see what it may do. With one that can't, the agent writes on the suggestion why it couldn't, the suggestion stays waiting with your answer kept, and Helpers shows the why: pick a persona that can, then send it again.

**The chat's persona needs the `brain-check` skill,** which Helpers' messages name. An agent without it says so: add it from [`examples/library/`](examples/library/skills/brain-check/SKILL.md), as below.

## Brain Check

Brain Check's instructions are a skill, [`examples/library/skills/brain-check/`](examples/library/skills/brain-check/SKILL.md), for you to add to your AIOE library: copy the folder into `skills/` there (`~/aioe/library/skills/brain-check/`). The same skill does its scheduled run, which only writes suggestions, and works through its questions with you in a chat, one at a time, updating your notes as you answer. It asks only about what is live, thin and useful, and no suggestions is a good result. Its persona and daily task come later.

## Before the first run

**Open Helpers once after installing it, before Brain Check's first run.** The first time it is opened it writes the empty "Don't ask about" note, so your brain holds the `helpers` branch; the AIOE won't start a run whose persona names a branch the brain doesn't hold, so a run before then is skipped.

## Checks

`npm run check` runs every test (`node --test`: `test/helpers.test.js` for reading and changing the notes and the messages to the chat, `test/page.test.js` for the app checks and the page, answering, Snooze, Dismiss and History, `test/brain-check.test.js` for the skill and its fixture brains, Node 22 or later, nothing to install). The tests that use the AIOE's apps test kit need Node 24 and a local AIOE checkout, `AIOE_HOME` or else `../AIOE` beside this folder, with its packages and Chromium installed ([the test kit's README](https://github.com/Peatti/aioe/blob/main/spec/apps/test-kit/README.md#5-from-an-apps-own-repository)). Without one they are skipped, saying why.

**Trying Brain Check with a real model.** `node scripts/try-brain-check.js test/fixtures/brain-check/needs-you` runs the skill with Claude Code's `claude -p`, on Sonnet, as its scheduled run would be, on a made-up fixture brain and calendar (`scripts/fake-brain.js`), then says what it asked and skipped against the fixture's `expected.json`. `good-shape` is a brain that needs nothing. It costs a model run, so `npm run check` never runs it. The last results are in [`test/fixtures/brain-check/RESULTS.md`](test/fixtures/brain-check/RESULTS.md).

## Licence

MIT. See [`LICENSE`](LICENSE).
