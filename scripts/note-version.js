// A note's version in the fake brain (scripts/fake-brain.js): a short checksum of its text, so it changes whenever the
// text does, as the AIOE's brain spec says. Shared with scripts/try-brain-check.js and the tests, which check a run's
// `## Seen` against it.

const { createHash } = require("node:crypto");

/** The version the fake brain gives a note with this text. */
const versionOf = (content) => createHash("sha256").update(content).digest("hex").slice(0, 8);

module.exports = { versionOf };
