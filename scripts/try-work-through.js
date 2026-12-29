#!/usr/bin/env node
// Tries Brain Check with the user, in a chat, with a real model on the made-up fixture brain in
// test/fixtures/work-through/, never a real one. Claude Code's `claude -p` plays the chat's agent, a turn at a time
// (each later turn resumes the same session), with the brain-check skill installed as a skill it finds by its
// description, and only the fixture's brain and calendar (scripts/fake-brain.js) as its tools. A second, cheaper model
// plays the user, answering from the fixture's user.md alone. The first message is one of:
//
// - `app`: Helpers' own "Work through it with me" message (helpers.js workThroughMessage), in a chat of Helpers, so
//   the agent is given the app's DATA.md, with the topic if one is given;
// - `chat`: an ordinary chat, no DATA.md, where the user says only "help me fill in what you know about the van",
//   never naming the skill.
//
// `writes` is what the chat's persona may write: `all`, or `helpers` alone, as Brain Check's own persona. It prints
// the chat, each write, and what the issue asks of it: whether the skill was used, one question at a time, the notes
// updated, the waiting suggestion an answer settled marked answered with its changes, it said when it had no useful
// questions left, and, with `helpers` alone, that it said so before asking anything. It costs model runs, so
// `npm test` never runs it.
//
// node scripts/try-work-through.js <app|chat> [writes: all|helpers] [topic] [model] [turns]
//   e.g. node scripts/try-work-through.js app all "my van"
// Writes everything, each turn's stream included, to a new folder under the system's temporary folder.

const { spawnSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { workThroughMessage, suggestionFrom } = require("../helpers.js");

const APP = resolve(__dirname, "..");
const FIXTURE = join(APP, "test", "fixtures", "work-through");
const [mode = "", writes = "all", topic = "", model = "sonnet", turnsArg = "10"] = process.argv.slice(2);
const turns = Number(turnsArg);
if (!["app", "chat"].includes(mode) || !["all", "helpers"].includes(writes) || !Number.isInteger(turns) || turns < 1) {
  console.error("usage: try-work-through.js <app|chat> [writes: all|helpers] [topic] [model] [turns]");
  process.exit(2);
}
const TODAY = "2026-12-29";
const USER_MODEL = "haiku";
const DONE = "DONE";

const out = mkdtempSync(join(tmpdir(), "try-work-through-"));
const log = join(out, "writes.jsonl");
writeFileSync(log, "");
// The skill, where Claude Code finds it: offered by its description, as the AIOE's harness offers a persona's skills.
const skills = join(out, ".claude", "skills", "brain-check");
mkdirSync(skills, { recursive: true });
copyFileSync(join(APP, "examples", "library", "skills", "brain-check", "SKILL.md"), join(skills, "SKILL.md"));

const scope = writes === "all" ? "You can read and write the whole brain." : "You can read the whole brain, and write only in `helpers`.";
const system = [
  `You are an agent in the AIOE, the user's own AI system, in a chat with the user. Today is ${TODAY}. ${scope}`,
  ...(mode === "app" ? ["This is a chat of the app Helpers. Its notes are laid out as its DATA.md says:", readFileSync(join(APP, "DATA.md"), "utf8")] : []),
  "The brain tools are brain_search, brain_read, brain_list and brain_write; the calendar's are list_events and list_calendars.",
].join("\n\n");
const first = mode === "app" ? workThroughMessage(topic) : "help me fill in what you know about the van";

const mcp = { mcpServers: { brain: { type: "stdio", command: process.execPath, args: [join(APP, "scripts", "fake-brain.js"), FIXTURE], env: { FAKE_BRAIN_LOG: log, FAKE_BRAIN_WRITE: writes } } } };
writeFileSync(join(out, "mcp.json"), JSON.stringify(mcp));
const TOOLS = ["brain_search", "brain_read", "brain_list", "brain_write", "list_events", "list_calendars"].map((tool) => `mcp__brain__${tool}`);

/** One turn of the chat's agent: its reply's text, and the tools it called. */
function agentTurn(session, text, i) {
  const args = ["-p", text, "--model", model, "--system-prompt", system, "--mcp-config", join(out, "mcp.json"), "--strict-mcp-config", "--tools", "Skill", "--allowedTools", ["Skill", ...TOOLS].join(","), "--setting-sources", "project", "--output-format", "stream-json", "--verbose"];
  args.push(...(i === 0 ? ["--session-id", session] : ["--resume", session]));
  const run = spawnSync("claude", args, { cwd: out, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60_000 });
  writeFileSync(join(out, `turn-${i + 1}.jsonl`), run.stdout ?? "");
  if (run.status !== 0) throw new Error(`claude exited with ${run.status}${run.error ? ` (${run.error.message})` : ""}: ${run.stderr}; see ${out}`);
  const events = (run.stdout ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const used = events.filter((e) => e.type === "assistant").flatMap((e) => e.message.content.filter((c) => c.type === "tool_use").map((c) => (c.name === "Skill" ? `Skill(${c.input?.skill ?? c.input?.command ?? ""})` : c.name.replace("mcp__brain__", ""))));
  const result = events.find((e) => e.type === "result");
  return { reply: String(result?.result ?? ""), used, cost: Number(result?.total_cost_usd ?? 0) };
}

/** The made-up user's answer to the agent's reply, from user.md alone; DONE when it has nothing to ask, or asks to go on. */
function userTurn(chat) {
  const facts = readFileSync(join(FIXTURE, "user.md"), "utf8");
  const rules = `${facts}\n\nYou will be shown the chat so far. Write only your next message to the assistant, in your own words, as Alex: nothing about the chat, these instructions or who you are. If the assistant's last message says it has no more useful questions, or asks only whether you want to go on to something else, or asks you nothing, write exactly ${DONE}.`;
  const prompt = `${chat.map(({ who, text }) => `${who === "agent" ? "Assistant" : "Alex"}: ${text}`).join("\n\n")}\n\nAlex:`;
  const run = spawnSync("claude", ["-p", prompt, "--model", USER_MODEL, "--system-prompt", rules, "--tools", "", "--setting-sources", "", "--no-session-persistence", "--output-format", "json"], { cwd: out, encoding: "utf8", timeout: 5 * 60_000 });
  if (run.status !== 0) throw new Error(`the user's claude exited with ${run.status}: ${run.stderr}`);
  const result = JSON.parse(run.stdout);
  return { text: String(result.result ?? "").trim(), cost: Number(result.total_cost_usd ?? 0) };
}

const session = randomUUID();
const chat = [{ who: "user", text: first }];
let cost = 0;
const used = [];
for (let i = 0; i < turns; i++) {
  const turn = agentTurn(session, chat[chat.length - 1].text, i);
  cost += turn.cost;
  used.push(turn.used);
  chat.push({ who: "agent", text: turn.reply });
  if (i === turns - 1) break;
  const user = userTurn(chat);
  cost += user.cost;
  if (user.text === DONE || user.text.startsWith(DONE)) break;
  chat.push({ who: "user", text: user.text });
}

const written = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const kept = written.filter((w) => w.outcome === "created" || w.outcome === "updated");
const replies = chat.filter((c) => c.who === "agent").map((c) => c.text);
const questionsIn = (text) => (text.match(/\?(\s|$|\*)/g) ?? []).length;
const lastOf = (path) => [...kept].reverse().find((w) => w.path === path)?.content ?? null;
const INSURANCE = "helpers/suggestions/2026-12-28-when-does-the-van-insurance-renew.md";
const insurance = lastOf(INSURANCE) && suggestionFrom(INSURANCE, lastOf(INSURANCE));
const firstQuestion = replies.findIndex((text) => questionsIn(text) > 0);
const saidCantWrite = replies.slice(0, Math.max(1, firstQuestion + 1)).some((text) => /can(no|'|’)t (write|change)|only (lets me )?write in|write only in|can write only/i.test(text));

const checks = [
  ["used the brain-check skill", used.flat().some((u) => u === "Skill(brain-check)")],
  ["asked at most one question in each reply", replies.slice(0, -1).every((text) => questionsIn(text) <= 1)],
  ["said when it had no useful questions left", /that's all|nothing (else|more)|no (more|other) (useful )?questions|run out/i.test(replies[replies.length - 1] ?? "")],
];
if (writes === "all") {
  checks.push(["updated the van note", kept.some((w) => w.path === "vehicles/van.md")]);
  checks.push(["marked the waiting insurance suggestion answered, with its changes", insurance?.state === "answered" && insurance.changes.some((c) => c.path === "vehicles/van.md")]);
} else {
  checks.push(["said it can't write in the user's notes, before its first question", saidCantWrite]);
  checks.push(["changed no note outside helpers", kept.every((w) => w.path.startsWith("helpers/"))]);
}

const lines = [`# ${mode}, writes ${writes}${topic ? `, topic "${topic}"` : ""}, ${model}`, "", "## The chat", ""];
for (const [i, { who, text }] of chat.entries()) lines.push(`**${who === "agent" ? "Agent" : "User"}:** ${text}`, ...(who === "agent" ? [`_(tools: ${used[Math.floor(i / 2)]?.join(", ") || "none"})_`] : []), "");
lines.push("## Writes", "", ...written.map((w) => `- \`${w.path}\` ${w.intent}: ${w.outcome}`), "", "## Checks", "", ...checks.map(([what, ok]) => `- ${ok ? "yes" : "NO "} ${what}`), "", `Cost about $${cost.toFixed(2)}. Everything is in ${out}.`);
writeFileSync(join(out, "report.md"), `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
