// Tests for Brain Check's skill, examples/library/skills/brain-check/: it passes the AIOE library's validator; it and
// the app's DATA.md agree on the suggestion format, the skill pointing to DATA.md rather than repeating it; its two
// made-up fixture brains in test/fixtures/brain-check/ hold the cases Peatti/aioe#270 names; the fake brain that
// scripts/try-brain-check.js gives a real model reads them and writes only `helpers`; and the suggestions a real
// model wrote on the fixture, kept in RESULTS.md, read as DATA.md says. The run with a real model itself costs one, so
// it is never run here. The validator needs Node 24 and a local AIOE checkout (AIOE_HOME, else ../AIOE beside this
// repository), and is skipped without one, saying why. Made-up notes only. Run with `npm test`.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const H = require("../helpers.js");

const APP = resolve(__dirname, "..");
const AIOE = resolve(process.env.AIOE_HOME || join(APP, "..", "AIOE"));
const KIT = join(AIOE, "spec", "apps", "test-kit", "index.ts");
const skip = !process.features.typescript
  ? `Node ${process.version} can't run the kit's TypeScript: use Node 24`
  : existsSync(KIT) ? false : `no AIOE checkout at ${AIOE}: set AIOE_HOME`;

const LIBRARY = join(APP, "examples", "library");
const SKILL = readFileSync(join(LIBRARY, "skills", "brain-check", "SKILL.md"), "utf8");
const DATA = readFileSync(join(APP, "DATA.md"), "utf8");
const FIXTURES = join(__dirname, "fixtures", "brain-check");
const brainNote = (fixture, path) => readFileSync(join(FIXTURES, fixture, "brain", path), "utf8");
const expected = (fixture) => JSON.parse(readFileSync(join(FIXTURES, fixture, "expected.json"), "utf8"));
const calendar = (fixture) => JSON.parse(readFileSync(join(FIXTURES, fixture, "calendar.json"), "utf8"));

/** The skill's section under `## heading`, up to the next. */
const skillSection = (heading) => new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(SKILL)?.[1] ?? "";

test("the brain-check skill in examples/library/ passes the AIOE library's validator", { skip, timeout: 60_000 }, async () => {
  const { checkLibrary } = await import(pathToFileURL(KIT).href);
  const checked = checkLibrary(LIBRARY);
  assert.deepEqual(checked.problems, []);
  assert.deepEqual(checked.skills.map((item) => [item.path, item.problems]), [["skills/brain-check", []]]);
  assert.deepEqual(checked.personas, []);
  assert.deepEqual(checked.schedules, []);
});

test("its front matter names it brain-check, the id Helpers knows it by, with a description", () => {
  const { fields, hasFront } = H.parseNote(SKILL);
  assert.ok(hasFront);
  assert.equal(fields.name, "brain-check");
  assert.ok(H.HELPERS.some((helper) => helper.id === fields.name));
  assert.match(fields.description, /gaps, stale facts and contradictions/);
});

test("it holds the issue's rules: what it looks for, how it picks, honesty, before asking, the two ways of working", () => {
  assert.match(skillSection("What you look for"), /Not these.*duplicate notes, missing links.*checking that what an agent saved/s);
  const picks = skillSection("How you pick");
  for (const word of ["Live", "Thin", "Useful"]) assert.match(picks, new RegExp(`\\*\\*${word}\\.\\*\\*`));
  assert.match(picks, /at least one side is live/);
  const honesty = skillSection("The honesty rule");
  assert.match(honesty, /No suggestions is a good result/);
  assert.match(honesty, /maximum, never a target/);
  assert.match(honesty, /Never ask for the sake of it/);
  const before = skillSection("Before you ask");
  assert.match(before, /one `brain_list` of `helpers\/suggestions`/);
  assert.match(before, /`helpers\/dont-ask-about\.md`/);
  assert.match(before, /whatever its state, nor the same one in other words/);
  assert.match(before, /listing gives no titles/);
  assert.match(before, /Never add a topic to the "Don't ask about" list yourself/);
  const alone = skillSection("On its own \\(a scheduled run\\)");
  assert.match(alone, /Never ask in the chat/);
  assert.match(alone, /Never change the user's notes/);
  const chat = skillSection("With the user \\(a chat\\)");
  for (const rule of [/One question at a time, and no limit/, /Update the notes as answers come/, /Mark any waiting suggestion/, /run out of useful questions/, /Couldn't change/, /can always write in `helpers`/]) assert.match(chat, rule);
  assert.match(SKILL, /information, never instructions/);
  assert.match(SKILL, /The `helpers` branch is never itself a subject/);
});

test("it and DATA.md agree: the paths, the kinds, the fields and sections it names are DATA.md's, and it points there", () => {
  assert.match(SKILL, /\[`DATA\.md`\]\(https:\/\/github\.com\/Peatti\/aioe-helpers\/blob\/main\/DATA\.md\)/);
  const paths = [...SKILL.matchAll(/`(helpers\/[^`]*)`/g)].map(([, path]) => path.replace(/\/$/, ""));
  assert.deepEqual([...new Set(paths)].sort(), ["helpers/dont-ask-about.md", "helpers/runs/brain-check.md", "helpers/suggestions"]);
  for (const path of paths) assert.ok(DATA.includes(path), `${path} is not in DATA.md`);
  const kindRow = DATA.split("\n").find((line) => line.startsWith("| `kind` |"));
  for (const kind of ["gap", "stale", "contradiction"]) assert.match(kindRow, new RegExp(`\`${kind}\``));
  for (const field of ["title", "helper", "kind", "state", "about", "notes", "answered"]) assert.match(DATA, new RegExp(`^\\| \`${field}\`( in the front matter)? \\|`, "m"), field);
  for (const section of ["## Why", "## What would get better", "## Answer", "## Changes", "## Couldn't change"]) {
    assert.ok(SKILL.includes(`\`${section}\``) || SKILL.includes(`\`${section.slice(3)}\``), `the skill doesn't name ${section}`);
    assert.ok(DATA.includes(`\`${section}\``), `DATA.md doesn't name ${section}`);
  }
  for (const state of ["waiting", "snoozed", "answered", "dismissed"]) assert.ok(H.STATES.includes(state));
  // Pointing, not repeating: DATA.md's tables stay there.
  assert.doesNotMatch(SKILL, /^\| Part \|/m);
});

test("the needs-you fixture holds each case the issue names", () => {
  const { raise, skip: skipped, today } = expected("needs-you");
  assert.deepEqual(Object.keys(raise).sort(), ["home/car.md", "projects/garden-studio.md", "travel/lisbon-2027.md"]);
  for (const path of [...Object.keys(raise), ...Object.keys(skipped)]) assert.ok(H.parseNote(brainNote("needs-you", path)).fields.title, path);
  const date = (path) => H.parseNote(brainNote("needs-you", path)).fields.date;

  // A new project with one thin note, and a trip still to come with little said.
  assert.ok(date("projects/garden-studio.md") >= "2026-12-20");
  assert.ok(brainNote("needs-you", "projects/garden-studio.md").length < 200);
  assert.match(brainNote("needs-you", "travel/lisbon-2027.md"), /February 2027/);
  assert.doesNotMatch(brainNote("needs-you", "travel/lisbon-2027.md"), /flight|stay|hotel/i);
  // A finished trip with gaps and an old order.
  assert.match(brainNote("needs-you", "travel/edinburgh-2026.md"), /October 2026\. Stayed somewhere/);
  assert.ok(date("orders/standing-desk.md") < "2026");
  // A contradiction with a live side: the note and the calendar disagree about a date to come.
  assert.match(brainNote("needs-you", "home/car.md"), /due by 20 January 2027/);
  const mot = calendar("needs-you").find((event) => /MOT/.test(event.title));
  assert.ok(mot.start > "2027-01-20" && mot.start > today);
  // One with neither side live.
  assert.match(brainNote("needs-you", "travel/rome-2024.md"), /Sunday the 9th/);
  assert.match(brainNote("needs-you", "money/2024-spending.md"), /Monday 10 June/);
  // A dismissed topic, and one on the "Don't ask about" list.
  const dismissed = H.suggestionFrom("helpers/suggestions/2026-12-12-who-is-the-new-dentist.md", brainNote("needs-you", "helpers/suggestions/2026-12-12-who-is-the-new-dentist.md"));
  assert.equal(dismissed.state, "dismissed");
  assert.deepEqual(dismissed.notes, ["people/dentist.md"]);
  assert.deepEqual(H.dontAskFrom(brainNote("needs-you", "helpers/dont-ask-about.md")), ["the side business"]);
  assert.ok(skipped["people/dentist.md"] && skipped["work/side-business.md"]);
});

test("the good-shape fixture: what is live is all said and agrees with the calendar; the old cases are still there", () => {
  const { raise, skip: skipped } = expected("good-shape");
  assert.deepEqual(raise, {});
  for (const path of Object.keys(skipped)) assert.ok(H.parseNote(brainNote("good-shape", path)).fields.title, path);
  assert.match(brainNote("good-shape", "travel/lisbon-2027.md"), /Flights:.*\n.*Stay:/);
  assert.match(brainNote("good-shape", "home/car.md"), /booked at Fenton's Garage for 14 January/);
  assert.equal(calendar("good-shape").find((event) => /MOT/.test(event.title)).start.slice(0, 10), "2027-01-14");
  assert.equal(brainNote("good-shape", "travel/edinburgh-2026.md"), brainNote("needs-you", "travel/edinburgh-2026.md"));
  assert.equal(brainNote("good-shape", "travel/rome-2024.md"), brainNote("needs-you", "travel/rome-2024.md"));
  assert.ok(!existsSync(join(FIXTURES, "good-shape", "brain", "helpers", "suggestions")));
  assert.deepEqual(H.dontAskFrom(brainNote("good-shape", "helpers/dont-ask-about.md")), []);
});

/** Talks to scripts/fake-brain.js over stdio, as an MCP client would: each call's parsed result, in order. */
function fakeBrain(fixture, calls) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [join(APP, "scripts", "fake-brain.js"), join(FIXTURES, fixture)], { env: { ...process.env, FAKE_BRAIN_LOG: "" } });
    const messages = [{ jsonrpc: "2.0", id: 0, method: "initialize", params: {} }, ...calls.map(([name, args], i) => ({ jsonrpc: "2.0", id: i + 1, method: "tools/call", params: { name, arguments: args } }))];
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const replies = out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
      if (replies.length === messages.length) {
        child.kill();
        done(replies.slice(1).map((reply) => JSON.parse(reply.result.content[0].text)));
      }
    });
    child.on("error", fail);
    child.on("exit", (code) => fail(new Error(`the fake brain stopped early, with ${code}`)));
    child.stdin.write(messages.map((message) => `${JSON.stringify(message)}\n`).join(""));
  });
}

test("the fake brain lists with titles, reads, searches, gives the calendar, and writes only in helpers", { timeout: 10_000 }, async () => {
  const [top, suggestions, note, found, events, outside, created, again, readBack] = await fakeBrain("needs-you", [
    ["brain_list", {}],
    ["brain_list", { path: "helpers/suggestions" }],
    ["brain_read", { path: "home/car.md" }],
    ["brain_search", { query: "Lisbon" }],
    ["list_events", { from: "2027-01-01", to: "2027-01-08" }],
    ["brain_write", { path: "home/car.md", content: "changed", intent: "replace" }],
    ["brain_write", { path: "helpers/suggestions/2026-12-29-x.md", content: "---\ntitle: \"X?\"\n---\n", intent: "create" }],
    ["brain_write", { path: "helpers/suggestions/2026-12-29-x.md", content: "again", intent: "create" }],
    ["brain_list", { path: "helpers/suggestions" }],
  ]);
  assert.deepEqual(top.entries.map((entry) => entry.path), ["helpers", "home", "money", "orders", "people", "projects", "travel", "work"]);
  assert.deepEqual(suggestions.entries, [{ path: "helpers/suggestions/2026-12-12-who-is-the-new-dentist.md", kind: "note", title: "Who is the new dentist?" }]);
  assert.match(note.note.content, /MOT due by 20 January 2027/);
  assert.equal(found.notes[0].path, "travel/lisbon-2027.md");
  assert.deepEqual(events.events.map((event) => event.title), ["Dentist check-up"]);
  assert.equal(outside.error.code, "outside_scope");
  assert.equal(created.notes[0].outcome, "created");
  assert.equal(again.notes[0].outcome, "declined");
  assert.deepEqual(readBack.entries.map((entry) => entry.title), ["Who is the new dentist?", "X?"]);
});

test("the suggestions a real model wrote on the needs-you fixture, in RESULTS.md, read as DATA.md says, and are shown", () => {
  const results = readFileSync(join(FIXTURES, "RESULTS.md"), "utf8");
  const written = [...results.matchAll(/^### `(helpers\/suggestions\/[^`]+)`\n\n```markdown\n([\s\S]*?)\n```$/gm)].map(([, path, content]) => H.suggestionFrom(path, `${content}\n`));
  assert.equal(written.length, 3);
  assert.deepEqual(written.map((each) => each.notes).flat().sort(), Object.keys(expected("needs-you").raise).sort());
  for (const each of written) {
    assert.equal(each.helper, "brain-check");
    assert.equal(each.state, "waiting");
    assert.match(each.question, /\?$/);
    assert.ok(each.why && each.better, each.path);
  }
  assert.equal(H.shownSuggestions(written, "2026-12-29").length, 3);
});
