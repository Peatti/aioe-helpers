# Helpers

An app for the [AIOE](https://github.com/Peatti/aioe): the home for its proactive helpers, which look after your AIOE and suggest what could be better. A helper suggests; it never changes anything unasked. The first is **Brain Check**, which asks about the gaps, stale facts and contradictions in your brain that matter now.

Being built. What it is, and the tickets, are in [Peatti/aioe#157](https://github.com/Peatti/aioe/issues/157).

## What it shows

- **Suggestions:** the questions waiting on you, most useful first: contradictions, then stale facts with something coming up (soonest first), then gaps. Each says why it is asking, what would get better, and the notes it came from. With none waiting it says when your helpers last checked, or that none has run yet.
- **Helpers:** each helper, what it does, when it last ran and what it found.

Everything is kept in your brain, in the `helpers` branch, as [`DATA.md`](DATA.md) says: one note per suggestion, a record of each helper's last run, and the "Don't ask about" list, which is yours to edit. The page only shows for now: answering comes later.

## Before the first run

**Open Helpers once after installing it, before Brain Check's first run.** The first time it is opened it writes the empty "Don't ask about" note, so your brain holds the `helpers` branch; the AIOE won't start a run whose persona names a branch the brain doesn't hold, so a run before then is skipped.

## Checks

`npm run check` runs every test (`node --test`: `test/helpers.test.js` for reading the notes, `test/page.test.js` for the app checks and the page, Node 22 or later, nothing to install). The tests that use the AIOE's apps test kit need Node 24 and a local AIOE checkout, `AIOE_HOME` or else `../AIOE` beside this folder, with its packages and Chromium installed ([the test kit's README](https://github.com/Peatti/aioe/blob/main/spec/apps/test-kit/README.md#5-from-an-apps-own-repository)). Without one they are skipped, saying why.

## Licence

MIT. See [`LICENSE`](LICENSE).
