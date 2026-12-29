// Tests for helpers.js: reading the suggestion notes, the run records and the "Don't ask about" note as DATA.md lays
// them out, which suggestions show and in what order, and what the page says when none do; History, the notes Snooze
// and Dismiss write, the "Don't ask about" line, and the messages Send and Put it back pass to the chat. Made-up notes only.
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
    answer: "",
    answeredAt: null,
    dismissedAt: null,
    changes: [],
    couldntChange: [],
    putBackAt: null,
    putBack: [],
    couldntPutBack: [],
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

test("after it is answered: the answer, each change before and after (a heading in a fence isn't one), couldn't change", () => {
  const body = [
    "## Why", "", "W.", "", "## What would get better", "", "B.", "",
    "## Answer", "", "It moved to March.", "",
    "## Changes", "",
    "### `home/boiler.md`", "", "Before:", "", "````markdown", "# Boiler", "", "## Service", "", "```", "February", "```", "````", "",
    "After:", "", "```markdown", "# Boiler", "", "## Service", "", "March", "```", "",
    "### `home/new.md`", "", "After:", "", "```", "New.", "```", "",
    "## Couldn't change", "", "- `home/landlord.md`: the chat can't write in `home`.", "",
    "## Put back", "", "- `home/boiler.md`", "",
    "## Couldn't put back", "", "- `home/new.md`: it was new.", "",
  ].join("\n");
  const s = read({ title: "Q?", state: "answered", answered: "2026-12-29T09:00:00Z", "put-back": "2026-12-30T10:00:00Z" }, body);
  assert.equal(s.answer, "It moved to March.");
  assert.equal(s.answeredAt, Date.parse("2026-12-29T09:00:00Z"));
  assert.equal(s.putBackAt, Date.parse("2026-12-30T10:00:00Z"));
  assert.deepEqual(s.changes, [
    { path: "home/boiler.md", before: "# Boiler\n\n## Service\n\n```\nFebruary\n```", after: "# Boiler\n\n## Service\n\nMarch" },
    { path: "home/new.md", before: null, after: "New." },
  ]);
  assert.deepEqual(s.couldntChange, ["`home/landlord.md`: the chat can't write in `home`."]);
  assert.deepEqual(s.putBack, ["home/boiler.md"]);
  assert.deepEqual(s.couldntPutBack, ["`home/new.md`: it was new."]);
  // The sections before it are read as before, the fence's headings not taken for the note's.
  assert.equal(s.better, "B.");
  assert.equal(H.sections(body)["service"], undefined);
});

test("setting front-matter fields keeps every other line, takes a list's lines with its key, and adds new ones at the end", () => {
  const note = '---\ntitle: "Q?"\nstate: waiting\nnotes:\n  - a/one.md\n  - a/two.md\nmine: kept\n---\n# Q?\n\n## Why\n\nW.\n';
  assert.equal(H.setFields(note, { state: "snoozed", until: "2027-01-05" }), '---\ntitle: "Q?"\nstate: snoozed\nnotes:\n  - a/one.md\n  - a/two.md\nmine: kept\nuntil: 2027-01-05\n---\n# Q?\n\n## Why\n\nW.\n');
  assert.equal(H.setFields(note, { notes: null, state: "a: b" }), '---\ntitle: "Q?"\nstate: "a: b"\nmine: kept\n---\n# Q?\n\n## Why\n\nW.\n');
  assert.equal(H.setFields("No front matter.\n", { state: "dismissed" }), "---\nstate: dismissed\n---\nNo front matter.\n");
  // What it writes reads back as it was meant.
  assert.equal(H.parseNote(H.setFields(note, { state: "yes", odd: "it's \"quoted\"" })).fields.odd, 'it\'s "quoted"');
  assert.equal(H.parseNote(H.setFields(note, { state: "yes" })).fields.state, "yes");
});

test("Snooze: hidden for 7 days, then waiting again; Dismiss: never asked again", () => {
  const note = suggestionNote({ title: '"Snooze me?"' });
  const later = H.snoozed(note, DAY);
  const s = H.suggestionFrom("helpers/suggestions/s.md", later);
  assert.equal(s.state, "snoozed");
  assert.equal(s.until, "2027-01-05");
  for (let n = 0; n < 7; n++) assert.equal(H.isWaiting(s, H.addDays(DAY, n)), false, `day ${n}`);
  assert.equal(H.isWaiting(s, H.addDays(DAY, 7)), true);
  assert.equal(H.addDays("2027-02-27", 2), "2027-03-01");

  const gone = H.suggestionFrom("helpers/suggestions/s.md", H.dismissed(later, new Date("2026-12-29T10:11:12.345Z")));
  assert.equal(gone.state, "dismissed");
  assert.equal(gone.until, null);
  assert.equal(gone.dismissedAt, Date.parse("2026-12-29T10:11:12Z"));
  assert.equal(gone.better, "Something would.");
  assert.equal(H.isWaiting(gone, "2030-01-01"), false);
});

test("Don't ask about this topic: the question as the line, which the user may change, added to the list's end", () => {
  assert.equal(H.topicFrom("Has the deposit for the old flat come back?"), "Has the deposit for the old flat come back");
  assert.equal(H.topicLine("  - my   old flat \n"), "my old flat");
  const first = H.withTopic(H.DONT_ASK_NOTE, "my old flat");
  assert.deepEqual(H.dontAskFrom(first), ["my old flat"]);
  assert.ok(first.startsWith(H.DONT_ASK_NOTE));
  const second = H.withTopic(first, "the allotment");
  assert.deepEqual(H.dontAskFrom(second), ["my old flat", "the allotment"]);
  assert.ok(second.startsWith(first.trimEnd()));
  assert.deepEqual(H.dontAskFrom(H.withTopic(null, "work")), ["work"]);
});

test("Send's message: every answer, the skill named, the answers as approval, and what to record, or why not", () => {
  const text = H.answersMessage([
    { path: "helpers/suggestions/a.md", question: "Is the boiler service still due in February?", answer: "It moved to March." },
    { path: "helpers/suggestions/b.md", question: "Which day is the Porto flight?", answer: "The 15th.\nIn the evening." },
  ]);
  for (const part of [
    "brain-check skill",
    "If you don't have it, say so",
    "examples/library/skills/brain-check/",
    "without asking me again",
    "Change only what each answer calls for",
    '1. "Is the boiler service still due in February?" (`helpers/suggestions/a.md`)\n   My answer: It moved to March.',
    '2. "Which day is the Porto flight?" (`helpers/suggestions/b.md`)\n   My answer: The 15th.\n   In the evening.',
    "`state: answered`",
    "`## Changes`",
    "before and after",
    "`## Couldn't change`",
    "leave that suggestion's `state: waiting`",
    "You can always write in `helpers`",
    "isn't a change: put that note under `## Couldn't change`",
  ]) assert.ok(text.includes(part), part);
  assert.ok(H.answersMessage([{ path: "p", question: "Q?", answer: "A" }]).startsWith("My answer to Helpers' question"));
});

test("Put it back's message: each changed note, never over a change since, and what to record", () => {
  const s = H.suggestionFrom("helpers/suggestions/d.md", suggestionNote({ title: '"Who is the new dentist?"', state: "answered" }, "## Changes\n\n### `health/dentist.md`\n\nBefore:\n\n```\nOld.\n```\n\nAfter:\n\n```\nNew.\n```\n\n### `health/new.md`\n\nAfter:\n\n```\nN.\n```\n"));
  const text = H.putBackMessage(s);
  for (const part of [
    '"Who is the new dentist?"',
    "brain-check skill",
    "`helpers/suggestions/d.md`",
    "- `health/dentist.md`\n- `health/new.md` (it was new)",
    "still holds exactly its text after",
    "If it has changed since, don't write over it",
    "`put-back`",
    "`## Put back`",
    "`## Couldn't put back`",
  ]) assert.ok(text.includes(part), part);
});

test("Work through it's message: the skill named, what to do without it, the topic or the helper's choice, and the rules", () => {
  const plain = H.workThroughMessage("");
  const van = H.workThroughMessage("  my   van ");
  for (const text of [plain, van]) {
    for (const part of [
      "brain-check skill",
      "If you don't have it, say so",
      "examples/library/skills/brain-check/",
      "stop there",
      "`brain_write`",
      "If you can't write in my notes outside `helpers`, tell me so first",
      "one question at a time",
      "There is no daily limit",
      "My answer is my approval",
      "`state: answered`",
      "`## Changes`",
      "`## Couldn't change`",
      "When you have no useful questions left, say so",
    ]) assert.ok(text.includes(part), part);
  }
  assert.ok(van.includes('Ask about this first: "my van".'));
  assert.ok(!plain.includes("Ask about this first"));
  assert.ok(plain.includes("I haven't named a topic: you choose"));
  assert.equal(H.workThroughMessage(undefined), plain);
  // The write check comes before any question.
  assert.ok(plain.indexOf("Before you ask anything") < plain.indexOf("one question at a time"));
});

test("History: answered and dismissed, newest decided first; waiting and snoozed aren't there", () => {
  const notes = [
    read({ title: "Waiting?" }),
    read({ title: "Snoozed?", state: "snoozed", until: "2027-01-05" }),
    read({ title: "Answered first?", state: "answered", answered: "2026-12-20T09:00:00Z" }),
    read({ title: "Dismissed later?", state: "dismissed", dismissed: "2026-12-22T09:00:00Z" }),
    read({ title: "Answered last?", state: "answered", answered: "2026-12-28T09:00:00Z" }),
    read({ title: "Answered when?", state: "answered", made: "2026-12-21T05:00:00Z" }),
  ];
  assert.deepEqual(H.historyShown(notes).map((s) => s.question), ["Answered last?", "Dismissed later?", "Answered when?", "Answered first?"]);
});
