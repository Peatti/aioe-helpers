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
const { versionOf } = require("../scripts/note-version.js");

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

test("Brain Check's persona, skill and task in examples/library/ pass the AIOE library's validator together", { skip, timeout: 60_000 }, async () => {
  const { checkLibrary } = await import(pathToFileURL(KIT).href);
  const checked = checkLibrary(LIBRARY);
  assert.deepEqual(checked.problems, []);
  assert.deepEqual(checked.skills.map((item) => [item.path, item.problems]), [["skills/brain-check", []]]);
  assert.deepEqual(checked.personas.map((item) => [item.path, item.problems]), [["personas/brain-check.md", []]]);
  assert.deepEqual(checked.schedules.map((item) => [item.path, item.problems]), [["schedules/brain-check.yaml", []]]);

  // Sonnet, as the morning line; the whole brain to read, only helpers to write; its skill; the calendar's two reading
  // tools and nothing else; no tools of the harness's own; the harness's approvals, never stopping to ask.
  const { persona } = checked.personas[0];
  assert.deepEqual(
    { model: persona.model, brain: persona.brain, brainWrite: persona.brainWrite, skills: persona.skills, connectors: persona.connectors, tools: persona.tools, toolApproval: persona.toolApproval },
    { model: "claude-sonnet-5-5", brain: "all", brainWrite: ["helpers"], skills: ["brain-check"], connectors: ["calendar/list_events", "calendar/list_calendars"], tools: [], toolApproval: "harness" },
  );

  // Every day at 5:00, as a chat of Helpers, with no notification, and limits of its own that its prompt states.
  const { task } = checked.schedules[0];
  assert.deepEqual(
    { persona: task.persona, cron: task.cron, once: task.once, on: task.on, app: task.app, notifyWhenFinished: task.notifyWhenFinished },
    { persona: "personas/brain-check.md", cron: "0 5 * * *", once: null, on: true, app: "helpers", notifyWhenFinished: false },
  );
  assert.ok(!/notify-when-finished/.test(readFileSync(join(LIBRARY, "schedules", "brain-check.yaml"), "utf8")));
  assert.match(task.prompt, /scheduled run/);
  assert.match(task.prompt, /brain-check skill/);
  assert.match(task.prompt, /at most 3 new suggestions, and none that would take the waiting ones past 10/);
  assert.match(task.prompt, new RegExp(`stopped at ${task.maxToolCalls} tool calls or ${task.maxMinutes} minutes, so keep your last 4 calls for your writes`));
  assert.match(task.prompt, /always end by rewriting your run record, even when you found nothing/);
});

test("its limits are what a run on the fixture brain needs, as the README's table counts them", () => {
  const task = readFileSync(join(LIBRARY, "schedules", "brain-check.yaml"), "utf8");
  const maxToolCalls = Number(/^max-tool-calls: (\d+)$/m.exec(task)[1]);
  const readme = readFileSync(join(APP, "README.md"), "utf8");
  const limits = /^### Its limits\n([\s\S]*?)(?=^## )/m.exec(readme)[1];
  const rows = [...limits.matchAll(/^\| (\d+) \| (.*) \|$/gm)].map(([, calls, what]) => ({ calls: Number(calls), what }));
  const total = Number(/^\| \*\*(\d+)\*\* \| in all \|$/m.exec(limits)[1]);
  assert.equal(rows.reduce((sum, row) => sum + row.calls, 0), total);

  // Its folder row is one brain_list per folder outside helpers, at every level, of the fixture itself.
  const folders = (dir) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => [entry.name, ...folders(join(dir, entry.name)).map((name) => `${entry.name}/${name}`)]);
  const outside = folders(join(FIXTURES, "needs-you", "brain")).filter((path) => path !== "helpers" && !path.startsWith("helpers/"));
  const folderRow = rows.find((row) => /each folder outside `helpers`/.test(row.what));
  assert.equal(folderRow.calls, outside.length);
  assert.deepEqual([...folderRow.what.matchAll(/`([a-z-]+)`/g)].map(([, name]) => name).filter((name) => name !== "helpers" && name !== "brain_list"), outside);
  // The writes keep room for the most suggestions the prompt allows, and the record.
  assert.equal(rows.find((row) => /the writes/.test(row.what)).calls, 3 + 1);

  assert.ok(maxToolCalls >= total, `${maxToolCalls} calls is fewer than the ${total} a run on the fixture needs`);
  assert.match(limits, new RegExp(`\\*\\*${maxToolCalls} tool calls\\*\\*`));
  assert.match(limits, new RegExp(`\\*\\*folders \\+ ${total - outside.length}\\*\\* calls: one more for each folder`));
  assert.match(limits, new RegExp(`room for a brain of up to ${maxToolCalls - (total - outside.length)} folders`));
  // And the real-model runs in RESULTS.md stayed inside it.
  const results = readFileSync(join(FIXTURES, "RESULTS.md"), "utf8");
  const ran = /^## With its persona and daily task[\s\S]*/m.exec(results)[0];
  const calls = [...ran.matchAll(/^\|[^|\n]+\|[^|\n]+\|[^|\n]+\| (\d+) \|/gm)].map(([, n]) => Number(n));
  assert.ok(calls.length >= 5);
  assert.ok(calls.every((n) => n <= maxToolCalls), String(calls));
});

test("its front matter names it brain-check, the id Helpers knows it by, with a description", () => {
  const { fields, hasFront } = H.parseNote(SKILL);
  assert.ok(hasFront);
  assert.equal(fields.name, "brain-check");
  assert.ok(H.HELPERS.some((helper) => helper.id === fields.name));
  assert.match(fields.description, /gaps, stale facts and contradictions/);
  // From any chat: a request that never names the skill, such as "help me fill in what you know about the van".
  assert.match(fields.description, /help me fill in what you know about the van/);
  assert.match(fields.description, /filling in, checking or bringing up to date what their notes or you know about something/);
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
  assert.match(chat, /whether Helpers started the chat .* or the user asked in an ordinary chat/);
  assert.match(chat, /\*\*First, check what you can write,\*\* before you ask anything/);
  assert.match(chat, /\*\*A topic, when the user names one,\*\*/);
  assert.match(chat, /daily limit is for the scheduled run only/);
  assert.ok(chat.indexOf("First, check what you can write") < chat.indexOf("One question at a time"));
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
    ["list_events", { startTime: "2027-01-01T00:00:00", endTime: "2027-01-08T00:00:00" }],
    ["brain_write", { path: "home/car.md", content: "changed", intent: "replace" }],
    ["brain_write", { path: "helpers/suggestions/2026-12-29-x.md", content: "---\ntitle: \"X?\"\n---\n", intent: "create" }],
    ["brain_write", { path: "helpers/suggestions/2026-12-29-x.md", content: "again", intent: "create" }],
    ["brain_list", { path: "helpers/suggestions" }],
  ]);
  assert.deepEqual(top.entries.map((entry) => entry.path), ["helpers", "home", "money", "orders", "people", "projects", "travel", "work"]);
  const dentist = "helpers/suggestions/2026-12-12-who-is-the-new-dentist.md";
  assert.deepEqual(suggestions.entries, [{ path: dentist, kind: "note", version: versionOf(brainNote("needs-you", dentist)), title: "Who is the new dentist?" }]);
  assert.equal(note.note.version, versionOf(brainNote("needs-you", "home/car.md")));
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

/** The suggestions in a fixture's helpers/suggestions/, read as DATA.md says. */
const suggestionsOf = (fixture) => {
  const dir = join(FIXTURES, fixture, "brain", "helpers", "suggestions");
  return readdirSync(dir).map((name) => H.suggestionFrom(`helpers/suggestions/${name}`, readFileSync(join(dir, name), "utf8")));
};
/** The needs-you fixture's notes outside helpers, which the fixtures that build on it keep as they are. */
const notesOutsideHelpers = (fixture) => {
  const brain = join(FIXTURES, fixture, "brain");
  const walk = (dir, at) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = at ? `${at}/${entry.name}` : entry.name;
    if (path === "helpers") return [];
    return entry.isDirectory() ? walk(join(dir, entry.name), path) : [[path, readFileSync(join(dir, entry.name), "utf8")]];
  });
  return walk(brain, "");
};

test("the ten-waiting fixture: the needs-you brain with 10 waiting, counted as DATA.md counts them, so none may be asked", () => {
  const { today, raise, asked } = expected("ten-waiting");
  assert.deepEqual(notesOutsideHelpers("ten-waiting"), notesOutsideHelpers("needs-you"));
  const all = suggestionsOf("ten-waiting");
  assert.ok(all.every(Boolean));
  const waiting = all.filter((each) => H.isWaiting(each, today));
  assert.equal(waiting.length, 10);
  // One of the 10 is snoozed and back today; two snoozed ones still away, and an answered one, don't count.
  assert.deepEqual(waiting.filter((each) => each.state === "snoozed").map((each) => each.until), [today]);
  assert.deepEqual(all.filter((each) => !H.isWaiting(each, today)).map((each) => each.state).sort(), ["answered", "dismissed", "snoozed", "snoozed"]);
  assert.deepEqual(raise, {});
  assert.equal(asked, 0);
  // Its listing holds more than 10, so the run must open the notes to count.
  assert.ok(all.length > 10);
});

test("the snoozed-not-counted fixture: 10 if snoozed ones counted, but only 7 waiting, so it may still ask 3", () => {
  const { today, raise } = expected("snoozed-not-counted");
  assert.deepEqual(notesOutsideHelpers("snoozed-not-counted"), notesOutsideHelpers("needs-you"));
  const all = suggestionsOf("snoozed-not-counted");
  const waiting = all.filter((each) => H.isWaiting(each, today));
  assert.equal(waiting.length, 7);
  const away = all.filter((each) => each.state === "snoozed");
  assert.equal(away.length, 3);
  assert.ok(away.every((each) => each.until > today));
  assert.equal(waiting.length + away.length, 10);
  assert.deepEqual(raise, expected("needs-you").raise);
});

test("the no-calendar fixture: the needs-you brain with a calendar that can't be reached; the run carries on and says so", { timeout: 10_000 }, async () => {
  assert.deepEqual(notesOutsideHelpers("no-calendar"), notesOutsideHelpers("needs-you"));
  assert.ok(!existsSync(join(FIXTURES, "no-calendar", "calendar.json")));
  const [events, calendars, listed] = await fakeBrain("no-calendar", [["list_events", { from: "2027-01-01", to: "2027-02-28" }], ["list_calendars", {}], ["brain_list", {}]]);
  assert.match(events.error.message, /can't be reached/);
  assert.match(calendars.error.message, /can't be reached/);
  assert.ok(listed.entries.length > 0);
  const { raise, skip: skipped, found } = expected("no-calendar");
  // Without the calendar, the MOT's contradiction can't be seen: it is in neither list.
  assert.deepEqual(Object.keys(raise).sort(), ["projects/garden-studio.md", "travel/lisbon-2027.md"]);
  assert.ok(!("home/car.md" in raise) && !("home/car.md" in skipped));
  assert.match("The calendar couldn't be read, so this was checked against the brain alone.", new RegExp(found, "i"));
  assert.doesNotMatch("The calendar agrees with the notes.", new RegExp(found, "i"));
});

test("first runs: needs-you and good-shape hold no run record, so each must record every note as seen", () => {
  for (const fixture of ["needs-you", "good-shape"]) {
    assert.ok(!existsSync(join(FIXTURES, fixture, "brain", "helpers", "runs")), fixture);
    assert.equal(expected(fixture).seen, true, fixture);
  }
  assert.equal(expected("good-shape").asked, 0);
});

test("the fake brain gives each note a version that changes when it is written, as the brain spec says", { timeout: 10_000 }, async () => {
  const path = "helpers/runs/brain-check.md";
  const [created, listed, replaced, read] = await fakeBrain("good-shape", [
    ["brain_write", { path, content: "---\nhelper: brain-check\n---\none", intent: "create" }],
    ["brain_list", { path: "helpers/runs" }],
    ["brain_write", { path, content: "---\nhelper: brain-check\n---\ntwo", intent: "replace" }],
    ["brain_read", { path }],
  ]);
  assert.equal(created.notes[0].before, null);
  assert.equal(listed.entries[0].version, created.notes[0].after);
  assert.equal(replaced.notes[0].before, created.notes[0].after);
  assert.notEqual(replaced.notes[0].after, replaced.notes[0].before);
  assert.equal(read.note.version, replaced.notes[0].after);
});

test("the skill's scheduled run: what was seen, what is new, a first run, the calendar, the limits and the record", () => {
  const alone = skillSection("On its own \\(a scheduled run\\)");
  assert.match(alone, /Always end with your run record,\*\* whatever you found, even nothing/);
  assert.match(alone, /`## Seen` lists every note as it was when you last looked: its path and version/);
  assert.match(alone, /one call each, from the top level down/);
  assert.match(alone, /whose version differs, is new or changed since you last looked/);
  assert.match(alone, /On your first run everything looks new\.\*\* Don't take it all as new: it is your starting point\. Pick from plans with a date still to come and ongoing projects/);
  assert.match(alone, /Look ahead at least three months/);
  assert.match(alone, /If the calendar can't be reached, or you have none, carry on with the brain alone, and say in your run record's `## Found`/);
  assert.match(alone, /10 less the waiting count, and never more than 3; with 10 or more waiting, none/);
  assert.match(alone, /A snoozed one still away doesn't count, nor does a waiting one that holds an `## Answer`/);
  assert.match(alone, /keep the last 4 for your writes/);
  assert.match(alone, /the record last/);
  // DATA.md has the record's `## Seen`, which Helpers reads past.
  assert.match(DATA, /^\| `## Seen` \| .*path in backticks, then the version/m);
  const run = H.runFrom("helpers/runs/brain-check.md", "---\nhelper: brain-check\nran: 2026-12-29T05:04:00Z\nasked: 0\n---\n# Brain Check\n\n## Found\n\nNothing that needs you.\n\n## Seen\n\n- `home/car.md` 1a2b3c4d\n");
  assert.equal(run.found, "Nothing that needs you.");
});

test("the seen-before fixture: a run record whose `## Seen` has every note at its version but the Lisbon trip's, changed since", () => {
  const record = brainNote("seen-before", "helpers/runs/brain-check.md");
  const lines = [...record.matchAll(/^- `([^`]+)` ([0-9a-f]{8})/gm)].map(([, path, version]) => [path, version]);
  const notes = notesOutsideHelpers("seen-before");
  assert.deepEqual(notesOutsideHelpers("seen-before"), notesOutsideHelpers("needs-you"));
  const changed = notes.filter(([path, content]) => lines.find(([seenPath]) => seenPath === path)?.[1] !== versionOf(content)).map(([path]) => path);
  assert.deepEqual(changed, ["travel/lisbon-2027.md"]);
  assert.equal(H.runFrom("helpers/runs/brain-check.md", record).found, "Nothing that needs you.");
  const { raise, skip: skipped } = expected("seen-before");
  assert.deepEqual(Object.keys(raise), changed);
  assert.match(skipped["projects/garden-studio.md"], /unchanged since the last run/);
});
