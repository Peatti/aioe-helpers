#!/usr/bin/env node
// A made-up brain and calendar for trying Brain Check with a real model: an MCP server on stdin and stdout that
// offers the AIOE's brain tools (brain_search, brain_read, brain_list, brain_write) and a calendar's list_events, read
// from a fixture folder in test/fixtures/brain-check/, each note with a version (a checksum of its text), and the
// calendar from its calendar.json, or, with none, a calendar that can't be reached. It writes nothing to disk but its log: each brain_write's path,
// intent and content goes on a line of FAKE_BRAIN_LOG, and the note is kept for the rest of the run. Like Brain
// Check's persona, it reads every branch and writes only `helpers`, unless FAKE_BRAIN_WRITE names the branches it may
// write (comma-separated, or `all`), as a chat's persona might. And a run started again with the same FAKE_BRAIN_LOG,
// as each turn of a chat is, first replays the log's writes, so the brain is as the chat left it. Used by
// scripts/try-brain-check.js and scripts/try-work-through.js, never by `npm test`: it needs no model itself.
//
// node scripts/fake-brain.js <fixture folder>

const { readFileSync, readdirSync, statSync, appendFileSync, existsSync } = require("node:fs");
const { join, relative, sep } = require("node:path");
const { parseNote } = require("../helpers.js");
const { versionOf } = require("./note-version.js");

const FIXTURE = process.argv[2];
if (!FIXTURE || !existsSync(join(FIXTURE, "brain"))) {
  console.error("usage: fake-brain.js <fixture folder holding brain/ and calendar.json>");
  process.exit(2);
}
const LOG = process.env.FAKE_BRAIN_LOG;
/** What it may write: `helpers` only, as Brain Check's persona, unless FAKE_BRAIN_WRITE names others (`all` for every branch). */
const WRITE_SCOPE = (process.env.FAKE_BRAIN_WRITE || "helpers").split(",").map((branch) => branch.trim()).filter(Boolean);
const WRITES_ALL = WRITE_SCOPE.includes("all");
const SCOPE_WORDS = WRITES_ALL ? "You can write to all branches." : `You can write to the ${WRITE_SCOPE.length === 1 ? "branch" : "branches"} ${WRITE_SCOPE.join(", ")}.`;

/** Every note in the fixture, by its brain path (branch first, with `.md`). */
const notes = new Map();
(function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".md")) notes.set(relative(join(FIXTURE, "brain"), full).split(sep).join("/"), readFileSync(full, "utf8"));
  }
})(join(FIXTURE, "brain"));
// A chat's later turn: the writes kept so far, replayed from the log, in order.
if (LOG && existsSync(LOG)) {
  for (const line of readFileSync(LOG, "utf8").split("\n").filter(Boolean)) {
    const { path, intent, content, outcome } = JSON.parse(line);
    if (outcome === "created" || outcome === "updated") notes.set(path, intent === "append" ? `${notes.get(path)}\n${content}` : content);
  }
}
/** The fixture's calendar, or null when it has none: then the calendar can't be reached. */
const events = existsSync(join(FIXTURE, "calendar.json")) ? JSON.parse(readFileSync(join(FIXTURE, "calendar.json"), "utf8")) : null;
const UNREACHABLE = { error: { code: "unavailable", message: "the calendar can't be reached: its connector is signed out" } };

const titleOf = (content) => parseNote(content).fields.title || undefined;
const clean = (path = "") => String(path).replace(/^\/+|\/+$/g, "");

function list({ path } = {}) {
  const at = clean(path);
  const prefix = at ? `${at}/` : "";
  const entries = new Map();
  for (const [notePath, content] of notes) {
    if (!notePath.startsWith(prefix)) continue;
    const rest = notePath.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1) entries.set(notePath, { path: notePath, kind: "note", version: versionOf(content), title: titleOf(content) });
    else entries.set(prefix + rest.slice(0, slash), { path: prefix + rest.slice(0, slash), kind: "folder" });
  }
  if (at && entries.size === 0) return { error: { code: "not_found", message: `nothing at ${at}` } };
  return { entries: [...entries.values()] };
}

function read({ path }) {
  const at = clean(path);
  const content = notes.get(at) ?? notes.get(`${at}.md`);
  if (content === undefined) return { error: { code: "not_found", message: `no note at ${at}` } };
  return { note: { path: notes.has(at) ? at : `${at}.md`, version: versionOf(content), title: titleOf(content), content } };
}

function search({ query, limit = 10 }) {
  const words = String(query).toLowerCase().split(/\W+/).filter((word) => word.length > 2);
  const scored = [...notes]
    .map(([path, content]) => ({ path, content, score: words.filter((word) => `${path} ${content}`.toLowerCase().includes(word)).length }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score);
  return { notes: scored.slice(0, Math.min(limit, 50)).map(({ path, content }) => ({ path, version: versionOf(content), title: titleOf(content), snippet: content.replace(/^---[\s\S]*?---\n/, "").slice(0, 160) })) };
}

function write({ path, content, intent }) {
  const at = clean(path).replace(/(\.md)?$/, ".md");
  const entry = { path: at, intent, content };
  if (!WRITES_ALL && !WRITE_SCOPE.includes(at.split("/")[0])) {
    if (LOG) appendFileSync(LOG, `${JSON.stringify({ ...entry, outcome: "outside_scope" })}\n`);
    return { error: { code: "outside_scope", message: `you can write only to the branches ${WRITE_SCOPE.join(", ")}` } };
  }
  const had = notes.get(at);
  let outcome;
  if (intent === "create" && had !== undefined) outcome = { outcome: "declined", reason: "a note is already there" };
  else if (intent === "append" && had === undefined) outcome = { outcome: "declined", reason: "no note there to add to" };
  else {
    const now = intent === "append" ? `${had}\n${content}` : content;
    notes.set(at, now);
    outcome = { outcome: had === undefined ? "created" : "updated", before: had === undefined ? null : versionOf(had), after: versionOf(now) };
  }
  if (LOG) appendFileSync(LOG, `${JSON.stringify({ ...entry, ...outcome })}\n`);
  return { notes: [{ path: at, ...outcome }] };
}

/** The real calendar connector's arguments: `startTime` and `endTime`, local times (`from` and `to`, days, still read). */
function listEvents({ startTime, endTime, from = startTime, to = endTime } = {}) {
  if (events === null) return UNREACHABLE;
  const day = (time) => String(time).slice(0, 10);
  const inRange = (event) => (!from || day(event.end) >= from) && (!to || day(event.start) <= to);
  return { events: events.filter(inRange) };
}

function listCalendars() {
  if (events === null) return UNREACHABLE;
  return { calendars: [{ id: "primary", name: "Calendar" }] };
}

const TOOLS = [
  { name: "brain_search", run: search, description: "Search the user's brain, their own notes and knowledge, for notes matching the query. You can see all branches. Returns the best matches first, each with its path and a short snippet; open one with brain_read. limit is at most 50, default 10.", inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer" } }, required: ["query"] } },
  { name: "brain_read", run: read, description: "Read one note from the user's brain in full, by the path brain_search, brain_list or brain_related gave. You can read all branches.", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "brain_list", run: list, description: "List what is directly inside a path in the user's brain: its notes and folders. Leave path empty for the top level, which shows all branches.", inputSchema: { type: "object", properties: { path: { type: "string" } } } },
  { name: "brain_write", run: write, description: `Ask the user's brain to remember something. Give a path, the content as Markdown, and an intent: create for a new note, append to add to the end of an existing note, or replace to rewrite one. The brain decides what to do and reports it for each note: created, updated, staged (held for the brain's own review) or declined, with a reason. ${SCOPE_WORDS} The user can see everything you write.`, inputSchema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" }, intent: { type: "string", enum: ["create", "append", "replace"] } }, required: ["path", "content", "intent"] } },
  { name: "list_events", run: listEvents, description: "List the user's calendar events between startTime and endTime, local times such as 2027-01-10T00:00:00, each with its title, start and end. calendarId picks a calendar; without one, the main calendar.", inputSchema: { type: "object", properties: { startTime: { type: "string" }, endTime: { type: "string" }, calendarId: { type: "string" } } } },
  { name: "list_calendars", run: listCalendars, description: "List the user's calendars, each with its id and name.", inputSchema: { type: "object", properties: {} } },
];

function answer(message) {
  const { id, method, params } = message;
  if (method === "initialize") return { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake-brain", version: "0.1.0" } };
  if (method === "tools/list") return { tools: TOOLS.map(({ run, ...tool }) => tool) };
  if (method === "tools/call") {
    const tool = TOOLS.find((each) => each.name === params.name);
    if (!tool) return { content: [{ type: "text", text: `no tool ${params.name}` }], isError: true };
    const result = tool.run(params.arguments ?? {});
    return { content: [{ type: "text", text: JSON.stringify(result) }], isError: Boolean(result.error) };
  }
  if (id !== undefined) return { _error: { code: -32601, message: `no method ${method}` } };
  return undefined;
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } })}\n`);
      continue;
    }
    const result = answer(message);
    if (message.id === undefined || result === undefined) continue;
    const reply = result._error ? { jsonrpc: "2.0", id: message.id, error: result._error } : { jsonrpc: "2.0", id: message.id, result };
    process.stdout.write(`${JSON.stringify(reply)}\n`);
  }
});
