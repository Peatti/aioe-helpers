# Helpers

An app for the [AIOE](https://github.com/Peatti/aioe): the home for its proactive helpers, which look after your AIOE and suggest what could be better. A helper suggests; it never changes anything unasked. The first is **Brain Check**, which asks about the gaps, stale facts and contradictions in your brain that matter now.

Being built. What it is, and the tickets, are in [Peatti/aioe#157](https://github.com/Peatti/aioe/issues/157).

## Checks

`npm run check` runs every test (`node --test`, Node 22 or later, nothing to install). The tests that use the AIOE's apps test kit need Node 24 and a local AIOE checkout, `AIOE_HOME` or else `../AIOE` beside this folder, with its packages and Chromium installed ([the test kit's README](https://github.com/Peatti/aioe/blob/main/spec/apps/test-kit/README.md#5-from-an-apps-own-repository)). Without one they are skipped, saying why.

## Licence

MIT. See [`LICENSE`](LICENSE).
