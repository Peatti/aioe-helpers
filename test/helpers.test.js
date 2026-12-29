// Tests for helpers.js: reading the suggestion notes, the run records and the "Don't ask about" note as DATA.md lays
// them out, which suggestions show and in what order, and what the page says when none do. Made-up notes only.
// Run with `npm test` (Node 22 or later, nothing to install).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const H = require("../helpers.js");

const DAY = "2026-12-29";

/** A suggestion note, with `fields` in its front matter and the two sections, unless `body` is given. */
function suggestionNote(fields, body = "## Why\n\nIt saw something.\n\n## What would get better\n\nSomething would.\n") {
  const front = Object.entries({ helper: "brain-check", kind: "gap", state: "waiting", made: "2026-12-29T05:00:00Z", ...fields })
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
  return `---\n${front}\n---\n# Question\n\n${body}`;
}
const read = (fields, body) => H.suggestionFrom(`helpers/suggestions/${fields.title ?? "x"}.md`, suggestionNote(fields, body));

test("a suggestion note: every part read, as DATA.md's example lays it out", () => {
  const path = "helpers/suggestions/2026-12-29-is-the-boiler-service-still-due-in-february.md";
  const content = readFileSync(join(__dirname, "..", "examples", path), "utf8");
  assert.deepEqual(H.suggestionFrom(path, content), {
    path,
    question: "Is the boiler service still due in February?",
    helper: "brain-check",
    kind: "stale",
    state: "waiting",
    until: null,
    about: "2027-02-10",
    made: Date.parse("2026-12-29T05:04:00Z"),
    why: "The note on the boiler says its yearly service is in February, but it was written in 2025 and the landlord's note says they changed engineers in the summer.",
    better: "You'd be reminded in time to let the engineer in, and the boiler note would say who to call now.",
    notes: ["home/boiler.md", "home/landlord.md"],
    replies: ["Yes, still February", "It moved", "No service this year"],
  });
});

test("its lists read as a flow list, a block list, or sections; single quotes and CRLF too", () => {
  const flow = read({ title: '"Q?"', notes: '[a/one.md, "b/two, three.md"]', replies: "['It''s fine', \"No\"]" });
  assert.deepEqual(flow.notes, ["a/one.md", "b/two, three.md"]);
  assert.deepEqual(flow.replies, ["It's fine", "No"]);
  const sectioned = read({ title: "Q?" }, "## Why\n\nW.\n\n## What would get better\n\nB.\n\n## Notes\n\n- `a/one.md`\n- b/two.md\n\n## Replies\n\n- Yes\n");
  assert.deepEqual(sectioned.notes, ["a/one.md", "b/two.md"]);
  assert.deepEqual(sectioned.replies, ["Yes"]);
  const crlf = H.suggestionFrom("x", suggestionNote({ title: "Q?", notes: "\n  - a/one.md" }).replace(/\n/g, "\r\n"));
  assert.equal(crlf.question, "Q?");
  assert.deepEqual(crlf.notes, ["a/one.md"]);
  assert.equal(crlf.better, "Something would.");
});

test("waiting, snoozed, answered and dismissed: only those waiting today show, a snoozed one from its until day", () => {
  const notes = [
    read({ title: "Waiting?" }),
    read({ title: "Snoozed to come?", state: "snoozed", until: "2027-01-05" }),
    read({ title: "Snoozed and back?", state: "snoozed", until: DAY }),
    read({ title: "Snoozed with no day?", state: "snoozed" }),
    read({ title: "Answered?", state: "answered" }),
    read({ title: "Dismissed?", state: "DISMISSED" }),
  ];
  assert.deepEqual(
    H.shownSuggestions(notes, DAY).map((s) => s.question).sort(),
    ["Snoozed and back?", "Snoozed with no day?", "Waiting?"],
  );
  assert.deepEqual(H.shownSuggestions(notes, "2027-01-05").map((s) => s.question).sort(), ["Snoozed and back?", "Snoozed to come?", "Snoozed with no day?", "Waiting?"]);
});

test("broken suggestion notes can't be read; one with no 'what would get better' reads but isn't shown", () => {
  for (const broken of [
    "No front matter.\n",
    suggestionNote({ title: undefined }),
    suggestionNote({ title: '""' }),
    suggestionNote({ title: "Q?", helper: undefined }),
    suggestionNote({ title: "Q?", state: "pending" }),
    suggestionNote({ title: "Q?", state: undefined }),
    42,
    null,
  ]) {
    assert.equal(H.suggestionFrom("helpers/suggestions/x.md", broken), null, JSON.stringify(broken));
  }
  const noBetter = read({ title: "Nothing better?" }, "## Why\n\nIt saw something.\n");
  assert.equal(noBetter.better, "");
  const emptyBetter = read({ title: "Empty better?" }, "## Why\n\nW.\n\n## What would get better\n\n\n## Answer\n\nA.\n");
  assert.equal(emptyBetter.better, "");
  assert.deepEqual(H.shownSuggestions([noBetter, emptyBetter, null], DAY), []);
  // Odd parts that aren't needed read as empty.
  const odd = read({ title: "Odd?", about: "next week", until: "2027-02-30", made: "yesterday" });
  assert.deepEqual([odd.about, odd.until, odd.made], [null, null, null]);
});

test("most useful first: contradictions, stale facts with something coming up, other stale facts, gaps, other kinds", () => {
  const notes = [
    read({ title: "Gap?", kind: "gap" }),
    read({ title: "Other kind?", kind: "slow-app", helper: "install-check" }),
    read({ title: "Stale, nothing coming?", kind: "stale" }),
    read({ title: "Stale, past?", kind: "stale", about: "2026-12-01" }),
    read({ title: "Contradiction?", kind: "contradiction" }),
    read({ title: "Stale, coming?", kind: "stale", about: "2027-03-01" }),
  ];
  assert.deepEqual(
    H.shownSuggestions(notes, DAY).map((s) => s.question),
    ["Contradiction?", "Stale, coming?", "Stale, nothing coming?", "Stale, past?", "Gap?", "Other kind?"],
  );
});

test("suggestions about dates to come sort soonest first, today counting, before those with none; then newest made", () => {
  const notes = [
    read({ title: "Gap, March?", about: "2027-03-14" }),
    read({ title: "Gap, none, older?", made: "2026-12-20T05:00:00Z" }),
    read({ title: "Gap, today?", about: DAY }),
    read({ title: "Gap, none, newer?", made: "2026-12-28T05:00:00Z" }),
    read({ title: "Gap, February?", about: "2027-02-02" }),
    read({ title: "Gap, yesterday?", about: "2026-12-28", made: "2026-12-27T05:00:00Z" }),
    read({ title: "Stale, May?", kind: "stale", about: "2027-05-01" }),
    read({ title: "Stale, January?", kind: "stale", about: "2027-01-10" }),
  ];
  assert.deepEqual(
    H.shownSuggestions(notes, DAY).map((s) => s.question),
    ["Stale, January?", "Stale, May?", "Gap, today?", "Gap, February?", "Gap, March?", "Gap, none, newer?", "Gap, yesterday?", "Gap, none, older?"],
  );
  assert.equal(H.comingUp(notes[2], DAY), true);
  assert.equal(H.comingUp(notes[5], DAY), false);
});

test("run records: when it ran, how many it asked and what it found; none, or none readable, is never run", () => {
  const run = H.runFrom("helpers/runs/brain-check.md", "---\nhelper: brain-check\nran: 2026-12-29T05:04:00Z\nasked: 0\n---\n# Brain Check\n\n## Found\n\nNothing that   needs you.\n");
  assert.deepEqual(run, { path: "helpers/runs/brain-check.md", helper: "brain-check", ran: Date.parse("2026-12-29T05:04:00Z"), asked: 0, found: "Nothing that needs you." });
  assert.equal(H.runFrom("helpers/runs/brain-check.md", "---\nran: soon\nasked: two\n---\n").helper, "brain-check");
  assert.deepEqual([H.runFrom("x", "---\nran: soon\nasked: two\n---\n").ran, H.runFrom("x", "---\nasked: two\n---\n").asked], [null, null]);
  assert.equal(H.runFrom("x", "no front matter"), null);
  assert.equal(H.lastRan([]), null);
  assert.equal(H.lastRan([H.runFrom("x", "---\nhelper: a\n---\n"), null]), null);
  assert.equal(H.lastRan([run, H.runFrom("y", "---\nhelper: b\nran: 2026-12-28T05:00:00Z\n---\n")]), run.ran);
  assert.equal(H.foundWords(run), "Nothing that needs you.");
  assert.equal(H.foundWords({ ran: 1, asked: 0, found: "" }), "Nothing that needs you.");
  assert.equal(H.foundWords({ ran: 1, asked: 1, found: "" }), "1 new question.");
  assert.equal(H.foundWords({ ran: 1, asked: 3, found: "" }), "3 new questions.");
  assert.equal(H.foundWords({ ran: null, asked: 3, found: "x" }), "Hasn't run yet.");
  assert.equal(H.foundWords(null), "Hasn't run yet.");
});

test("the empty state: good news with when it was checked once a helper has run; before that, only that none has", () => {
  const where = { timeZone: "Europe/London", locale: "en-GB" };
  const now = new Date("2026-12-29T15:00:00Z");
  const ran = (iso) => [{ helper: "brain-check", ran: Date.parse(iso), asked: 0, found: "" }];
  const never = H.emptyWords([], now, where);
  assert.equal(never.ran, false);
  assert.match(never.text, /^No helper has run yet/);
  assert.doesNotMatch(never.text, /Nothing needs you/);
  assert.equal(H.emptyWords([{ helper: "brain-check", ran: null }], now, where).ran, false);
  assert.deepEqual(H.emptyWords(ran("2026-12-29T05:04:00Z"), now, where), { ran: true, text: "Checked this morning at 5:04. Nothing needs you." });
  assert.equal(H.emptyWords(ran("2026-12-29T13:30:00Z"), now, where).text, "Checked this afternoon at 13:30. Nothing needs you.");
  assert.equal(H.emptyWords(ran("2026-12-28T05:04:00Z"), now, where).text, "Checked yesterday at 5:04. Nothing needs you.");
  assert.equal(H.emptyWords(ran("2026-12-26T05:04:00Z"), now, where).text, "Checked on Saturday 26 December at 5:04. Nothing needs you.");
  // In the user's own time zone: 23:30 in London is the next morning in Tokyo.
  const late = new Date("2026-12-29T23:45:00Z");
  assert.equal(H.emptyWords(ran("2026-12-29T23:30:00Z"), late, { timeZone: "Asia/Tokyo", locale: "en-GB" }).text, "Checked this morning at 8:30. Nothing needs you.");
  assert.equal(H.emptyWords(ran("2026-12-29T20:00:00Z"), late, where).text, "Checked this evening at 20:00. Nothing needs you.");
});

test("the Helpers page: Brain Check with its description from the code, then any other helper by its id", () => {
  const brainCheck = H.HELPERS.find((h) => h.id === "brain-check");
  assert.match(brainCheck.does, /gaps, stale facts and contradictions/);
  assert.match(brainCheck.does, /never changes a note unasked/);
  assert.deepEqual(H.helpersShown([]).map(({ helper, run }) => [helper.name, run]), [["Brain Check", null]]);
  const older = { helper: "brain-check", ran: 1 };
  const newer = { helper: "brain-check", ran: 2 };
  const other = { helper: "install-check", ran: 3 };
  const shown = H.helpersShown([older, other, newer], [read({ title: "Q?", helper: "access-review" })]);
  assert.deepEqual(shown.map(({ helper, run }) => [helper.name, helper.does === null, run]), [
    ["Brain Check", false, newer],
    ["Install check", true, other],
    ["Access review", true, null],
  ]);
  assert.equal(H.kindWords("brain-check", "stale"), "Maybe out of date");
  assert.equal(H.kindWords("install-check", "slow-app"), "Slow-app");
  assert.equal(H.kindWords("brain-check", ""), "");
  assert.equal(H.kindWords("brain-check", "constructor"), "Constructor");
});

test("the 'Don't ask about' note: written empty, read as its list items", () => {
  assert.equal(H.DONT_ASK_PATH, "helpers/dont-ask-about");
  assert.equal(H.parseNote(H.DONT_ASK_NOTE).fields.title, "Don't ask about");
  assert.deepEqual(H.dontAskFrom(H.DONT_ASK_NOTE), []);
  assert.deepEqual(H.dontAskFrom(`${H.DONT_ASK_NOTE}\n- my old flat\n* The allotment\n`), ["my old flat", "The allotment"]);
  assert.deepEqual(H.dontAskFrom(null), []);
});

test("the examples are read as they mean: every note readable, the waiting ones shown in order", () => {
  const folder = join(__dirname, "..", "examples", "helpers", "suggestions");
  const notes = readdirSync(folder).map((name) => H.suggestionFrom(`helpers/suggestions/${name}`, readFileSync(join(folder, name), "utf8")));
  assert.equal(notes.filter((n) => n === null).length, 0);
  assert.deepEqual(new Set(notes.map((n) => n.state)), new Set(H.STATES));
  assert.deepEqual(
    H.shownSuggestions(notes, DAY).map((s) => s.question),
    ["Which day is the Porto flight: the 14th or the 15th of March?", "Is the boiler service still due in February?", "What does Mira like, for her birthday on 2 February?"],
  );
  const run = H.runFrom("helpers/runs/brain-check.md", readFileSync(join(__dirname, "..", "examples", "helpers", "runs", "brain-check.md"), "utf8"));
  assert.equal(run.asked, 2);
  assert.notEqual(run.ran, null);
});
