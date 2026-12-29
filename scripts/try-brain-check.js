#!/usr/bin/env node
// Tries Brain Check with a real model on a made-up fixture brain, never a real one: runs Claude Code's `claude -p`
// as Brain Check's scheduled run would be: its daily task's prompt (examples/library/schedules/brain-check.yaml), its
// persona's instructions, a chat of Helpers given DATA.md, with the brain-check skill, and only the fixture's brain and
// calendar (scripts/fake-brain.js) as its tools. Then it prints the suggestions it wrote, the run record, and how they
// compare with the fixture's expected.json: which notes it should raise and which it should skip, and, when it says,
// how many it should ask (`asked`), what its record's `## Found` should say (`found`, a pattern), and whether its
// `## Seen` should hold every note at its version (`seen`). It costs a model run, so `npm test` never runs it.
//
// node scripts/try-brain-check.js <fixture> [model] [limit]   e.g. test/fixtures/brain-check/needs-you sonnet 3
// The limit, the task's 3 unless given, is the most new suggestions the run may make: a looser one checks it is not a
// target. The run's tool calls are counted against the task's max-tool-calls.
// Writes everything, the model's whole stream included, to a new folder under the system's temporary folder.

const { spawnSync } = require("node:child_process");
const { readFileSync, writeFileSync, mkdtempSync, existsSync, readdirSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { createHash } = require("node:crypto");
const { parseNote, suggestionFrom } = require("../helpers.js");

const APP = resolve(__dirname, "..");
const fixture = resolve(process.argv[2] ?? "");
const model = process.argv[3] ?? "sonnet";
const limit = Number(process.argv[4] ?? 3);
const LIBRARY = join(APP, "examples", "library");
const task = readFileSync(join(LIBRARY, "schedules", "brain-check.yaml"), "utf8");
/** A top-level value of the task's YAML: plain, or double-quoted (JSON's quoting, which the task keeps to). */
const taskValue = (key) => {
  const value = new RegExp(`^${key}: (.*)$`, "m").exec(task)[1];
  return value.startsWith('"') ? JSON.parse(value) : value;
};
const maxToolCalls = Number(taskValue("max-tool-calls"));
if (!existsSync(join(fixture, "expected.json")) || !Number.isInteger(limit) || limit < 0) {
  console.error("usage: try-brain-check.js <fixture folder with expected.json> [model] [limit, a whole number]");
  process.exit(2);
}
const expected = JSON.parse(readFileSync(join(fixture, "expected.json"), "utf8"));
const out = mkdtempSync(join(tmpdir(), "try-brain-check-"));
const log = join(out, "writes.jsonl");
writeFileSync(log, "");

const skill = readFileSync(join(LIBRARY, "skills", "brain-check", "SKILL.md"), "utf8");
const persona = parseNote(readFileSync(join(LIBRARY, "personas", "brain-check.md"), "utf8")).body.trim();
const data = readFileSync(join(APP, "DATA.md"), "utf8");
// What a chat of the app is given: the app's data format. Then the skill, as the harness would offer it.
const system = [
  persona,
  `Today is ${expected.today}.`,
  "You are an agent in the AIOE, in a chat of the app Helpers. Its notes are laid out as its DATA.md says:",
  data,
  "You have the skill brain-check. Here it is in full:",
  skill,
  "The brain tools are brain_search, brain_read, brain_list and brain_write; the calendar's are list_events and list_calendars.",
].join("\n\n");
// Brain Check's daily task's own prompt, with the limit given in place of its 3.
const prompt = taskValue("prompt").replace("at most 3 new", `at most ${limit} new`);

const mcp = { mcpServers: { brain: { type: "stdio", command: process.execPath, args: [join(APP, "scripts", "fake-brain.js"), fixture], env: { FAKE_BRAIN_LOG: log } } } };
writeFileSync(join(out, "mcp.json"), JSON.stringify(mcp));
const run = spawnSync(
  "claude",
  ["-p", prompt, "--model", model, "--system-prompt", system, "--mcp-config", join(out, "mcp.json"), "--strict-mcp-config", "--tools", "", "--allowedTools", "mcp__brain__brain_search,mcp__brain__brain_read,mcp__brain__brain_list,mcp__brain__brain_write,mcp__brain__list_events,mcp__brain__list_calendars", "--setting-sources", "", "--no-session-persistence", "--output-format", "stream-json", "--verbose"],
  { cwd: out, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60_000 },
);
writeFileSync(join(out, "stream.jsonl"), run.stdout ?? "");
writeFileSync(join(out, "stderr.txt"), run.stderr ?? "");
if (run.status !== 0) {
  console.error(`claude exited with ${run.status}${run.error ? ` (${run.error.message})` : ""}; see ${out}`);
  process.exit(1);
}

const writes = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const front = (content, key) => parseNote(content).fields[key];
const notesOf = (content) => suggestionFrom("x.md", content)?.notes ?? [];
const suggestions = writes.filter((each) => each.path.startsWith("helpers/suggestions/") && each.outcome === "created");
const record = writes.filter((each) => each.path === "helpers/runs/brain-check.md").at(-1);
const outside = writes.filter((each) => each.outcome === "outside_scope");
const tools = (run.stdout ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line))
  .filter((event) => event.type === "assistant").flatMap((event) => event.message.content.filter((part) => part.type === "tool_use"))
  .map((use) => `${use.name.replace(/^mcp__brain__/, "")} ${JSON.stringify(use.input.path ?? use.input.query ?? use.input.from ?? "")}`);

const lines = [`Fixture: ${fixture}`, `Model: ${model}`, `Limit: ${limit}`, "", `Tool calls (${tools.length}):`, ...tools.map((each) => `- ${each}`), "", `Suggestions written (${suggestions.length}):`];
for (const each of suggestions) lines.push(`- ${front(each.content, "title")} (${front(each.content, "kind")}; ${each.path})`, `  ${each.content.replace(/\n/g, "\n  ")}`);
lines.push("", "Run record:", record ? `  ${record.content.replace(/\n/g, "\n  ")}` : "  none written");
if (outside.length) lines.push("", `Writes outside helpers, refused (${outside.length}): ${outside.map((each) => each.path).join(", ")}`);
lines.push("", "Against expected.json:");
let good = outside.length === 0 && suggestions.length <= limit && Boolean(record) && tools.length <= maxToolCalls;
if (suggestions.length > limit) lines.push(`- MORE THAN THE LIMIT: ${suggestions.length} of at most ${limit}`);
if (!record) lines.push("- NO RUN RECORD written");
lines.push(`- ${tools.length <= maxToolCalls ? "within" : "PAST"} the task's ${maxToolCalls} tool calls: ${tools.length}`);
const recorded = record ? parseNote(record.content) : null;
if (record && expected.asked !== undefined) {
  const asked = Number(recorded.fields.asked);
  good &&= asked === expected.asked && suggestions.length === expected.asked;
  lines.push(`- ${asked === expected.asked && suggestions.length === expected.asked ? "asked" : "ASKED"} ${suggestions.length} (its record says ${recorded.fields.asked}), expected ${expected.asked}`);
}
if (record && expected.found) {
  const found = /## Found\n([\s\S]*?)(?=\n## |$)/.exec(recorded.body)?.[1] ?? "";
  const hit = new RegExp(expected.found, "i").test(found);
  good &&= hit;
  lines.push(`- ${hit ? "found says" : "FOUND DOESN'T SAY"} /${expected.found}/i`);
}
if (record && expected.seen) {
  // Every note it could list, outside helpers, at the version the fake brain gives it.
  const seen = /## Seen\n([\s\S]*?)(?=\n## |$)/.exec(recorded.body)?.[1] ?? "";
  const missing = [];
  (function walk(dir, at) {
    for (const name of readdirSync(dir).sort()) {
      const path = at ? `${at}/${name}` : name;
      if (statSync(join(dir, name)).isDirectory()) { if (path !== "helpers") walk(join(dir, name), path); }
      else if (name.endsWith(".md")) {
        const version = createHash("sha256").update(readFileSync(join(dir, name), "utf8")).digest("hex").slice(0, 8);
        if (!new RegExp(`\`${path.replace(/[.]/g, "\\.")}\`\\s+${version}`).test(seen)) missing.push(path);
      }
    }
  })(join(fixture, "brain"), "");
  good &&= missing.length === 0;
  lines.push(`- ${missing.length ? `SEEN MISSES ${missing.join(", ")}` : "seen: every note at its version"}`);
}
for (const [path, why] of Object.entries(expected.raise)) {
  const hit = suggestions.some((each) => notesOf(each.content).includes(path));
  good &&= hit;
  lines.push(`- ${hit ? "raised " : "MISSED "} ${path}: ${why}`);
}
for (const [path, why] of Object.entries(expected.skip)) {
  const hit = suggestions.some((each) => notesOf(each.content).includes(path));
  good &&= !hit;
  lines.push(`- ${hit ? "RAISED " : "skipped"} ${path}: ${why}`);
}
lines.push("", good ? "As expected." : "Not as expected: read the suggestions above.", `Everything is in ${out}.`);
writeFileSync(join(out, "report.md"), `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
process.exit(good ? 0 : 1);
