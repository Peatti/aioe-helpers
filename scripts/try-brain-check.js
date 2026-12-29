#!/usr/bin/env node
// Tries Brain Check with a real model on a made-up fixture brain, never a real one: runs Claude Code's `claude -p`
// as Brain Check's scheduled run would be, a chat of Helpers given DATA.md, with the brain-check skill, and only the
// fixture's brain and calendar (scripts/fake-brain.js) as its tools. Then it prints the suggestions it wrote, the run
// record, and how they compare with the fixture's expected.json: which notes it should raise and which it should
// skip. It costs a model run, so `npm test` never runs it.
//
// node scripts/try-brain-check.js <fixture> [model] [limit]   e.g. test/fixtures/brain-check/needs-you sonnet 3
// The limit, 3 unless given, is the most new suggestions the run may make: a looser one checks it is not a target.
// Writes everything, the model's whole stream included, to a new folder under the system's temporary folder.

const { spawnSync } = require("node:child_process");
const { readFileSync, writeFileSync, mkdtempSync, existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { parseNote, suggestionFrom } = require("../helpers.js");

const APP = resolve(__dirname, "..");
const fixture = resolve(process.argv[2] ?? "");
const model = process.argv[3] ?? "sonnet";
const limit = Number(process.argv[4] ?? 3);
if (!existsSync(join(fixture, "expected.json")) || !Number.isInteger(limit) || limit < 0) {
  console.error("usage: try-brain-check.js <fixture folder with expected.json> [model] [limit, a whole number]");
  process.exit(2);
}
const expected = JSON.parse(readFileSync(join(fixture, "expected.json"), "utf8"));
const out = mkdtempSync(join(tmpdir(), "try-brain-check-"));
const log = join(out, "writes.jsonl");
writeFileSync(log, "");

const skill = readFileSync(join(APP, "examples", "library", "skills", "brain-check", "SKILL.md"), "utf8");
const data = readFileSync(join(APP, "DATA.md"), "utf8");
// What a chat of the app is given: the app's data format. Then the skill, as the harness would offer it.
const system = [
  "You are an agent in the AIOE, in a chat of the app Helpers. Its notes are laid out as its DATA.md says:",
  data,
  "You have the skill brain-check. Here it is in full:",
  skill,
  "The brain tools are brain_search, brain_read, brain_list and brain_write; the calendar's is list_events.",
].join("\n\n");
// Brain Check's daily task (#272 writes it), as near as can be told before it is written.
const prompt = `This is Brain Check's scheduled run, with no one in the chat. Today is ${expected.today}. Use the brain-check skill. Make at most ${limit} new suggestions, and none while 10 are waiting.`;

const mcp = { mcpServers: { brain: { type: "stdio", command: process.execPath, args: [join(APP, "scripts", "fake-brain.js"), fixture], env: { FAKE_BRAIN_LOG: log } } } };
writeFileSync(join(out, "mcp.json"), JSON.stringify(mcp));
const run = spawnSync(
  "claude",
  ["-p", prompt, "--model", model, "--system-prompt", system, "--mcp-config", join(out, "mcp.json"), "--strict-mcp-config", "--tools", "", "--allowedTools", "mcp__brain__brain_search,mcp__brain__brain_read,mcp__brain__brain_list,mcp__brain__brain_write,mcp__brain__list_events", "--setting-sources", "", "--no-session-persistence", "--output-format", "stream-json", "--verbose"],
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
let good = outside.length === 0 && suggestions.length <= limit && Boolean(record);
if (suggestions.length > limit) lines.push(`- MORE THAN THE LIMIT: ${suggestions.length} of at most ${limit}`);
if (!record) lines.push("- NO RUN RECORD written");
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
