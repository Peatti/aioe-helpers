// Tests for what the real-model try of working through Brain Check in a chat (scripts/try-work-through.js) stands on:
// its made-up fixture brain, test/fixtures/work-through/, and scripts/fake-brain.js as a chat's persona would have it,
// able to write where FAKE_BRAIN_WRITE says, and keeping a chat's writes from one turn to the next. Needs no model:
// the try itself costs model runs, so it is run by hand, and its results are in the fixture's RESULTS.md.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const H = require("../helpers.js");

const APP = resolve(__dirname, "..");
const FIXTURE = join(APP, "test", "fixtures", "work-through");

/** Talks to scripts/fake-brain.js over stdio, as an MCP client would: the tools it lists, then each call's result. */
function fakeBrain(env, calls) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [join(APP, "scripts", "fake-brain.js"), FIXTURE], { env: { ...process.env, FAKE_BRAIN_WRITE: "", FAKE_BRAIN_LOG: "", ...env } });
    const messages = [
      { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      ...calls.map(([name, args], i) => ({ jsonrpc: "2.0", id: i + 2, method: "tools/call", params: { name, arguments: args } })),
    ];
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const replies = out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
      if (replies.length === messages.length) {
        child.kill();
        done({ tools: replies[1].result.tools, results: replies.slice(2).map((reply) => JSON.parse(reply.result.content[0].text)) });
      }
    });
    child.on("error", fail);
    child.on("exit", (code) => fail(new Error(`the fake brain stopped early, with ${code}`)));
    child.stdin.write(messages.map((message) => `${JSON.stringify(message)}\n`).join(""));
  });
}
const writeDescription = (tools) => tools.find((tool) => tool.name === "brain_write").description;

test("the fixture: a thin van note, two waiting suggestions, one about the van, and what the made-up user knows", () => {
  const read = (path) => readFileSync(join(FIXTURE, "brain", path), "utf8");
  assert.match(read("vehicles/van.md"), /renews some time next year/);
  const insurance = H.suggestionFrom("helpers/suggestions/2026-12-28-when-does-the-van-insurance-renew.md", read("helpers/suggestions/2026-12-28-when-does-the-van-insurance-renew.md"));
  assert.equal(insurance.state, "waiting");
  assert.deepEqual(insurance.notes, ["vehicles/van.md"]);
  const lisbon = H.suggestionFrom("helpers/suggestions/2026-12-27-where-are-you-staying-in-lisbon.md", read("helpers/suggestions/2026-12-27-where-are-you-staying-in-lisbon.md"));
  assert.equal(lisbon.state, "waiting");
  assert.ok(H.isWaiting(insurance, "2026-12-29") && H.isWaiting(lisbon, "2026-12-29"));
  const user = readFileSync(join(FIXTURE, "user.md"), "utf8");
  for (const fact of ["Harbour Mutual", "14 February 2027", "Casa Azul", "end of March 2027"]) assert.ok(user.includes(fact), fact);
});

test("the fake brain writes only in helpers unless FAKE_BRAIN_WRITE says more, and its brain_write says which", { timeout: 10_000 }, async () => {
  const change = ["brain_write", { path: "vehicles/van.md", content: "changed", intent: "replace" }];
  const alone = await fakeBrain({}, [change]);
  assert.match(writeDescription(alone.tools), /You can write to the branch helpers\./);
  assert.equal(alone.results[0].error.code, "outside_scope");

  const some = await fakeBrain({ FAKE_BRAIN_WRITE: "helpers,vehicles" }, [change, ["brain_write", { path: "travel/lisbon-2027.md", content: "x", intent: "replace" }]]);
  assert.match(writeDescription(some.tools), /You can write to the branches helpers, vehicles\./);
  assert.equal(some.results[0].notes[0].outcome, "updated");
  assert.equal(some.results[1].error.code, "outside_scope");

  const all = await fakeBrain({ FAKE_BRAIN_WRITE: "all" }, [["brain_write", { path: "travel/lisbon-2027.md", content: "x", intent: "replace" }]]);
  assert.match(writeDescription(all.tools), /You can write to all branches\./);
  assert.equal(all.results[0].notes[0].outcome, "updated");
});

test("a chat's later turn starts the fake brain again with the same log: the writes kept so far are still there", { timeout: 10_000 }, async () => {
  const log = join(mkdtempSync(join(tmpdir(), "work-through-")), "writes.jsonl");
  writeFileSync(log, "");
  const env = { FAKE_BRAIN_WRITE: "all", FAKE_BRAIN_LOG: log };
  await fakeBrain(env, [
    ["brain_write", { path: "vehicles/van", content: "The van, insured with Harbour Mutual.", intent: "replace" }],
    ["brain_write", { path: "vehicles/van.md", content: "Renews 14 February 2027.", intent: "append" }],
    ["brain_write", { path: "helpers/suggestions/2026-12-27-where-are-you-staying-in-lisbon.md", content: "declined, as it is there", intent: "create" }],
  ]);
  const { results } = await fakeBrain(env, [["brain_read", { path: "vehicles/van.md" }], ["brain_read", { path: "helpers/suggestions/2026-12-27-where-are-you-staying-in-lisbon.md" }]]);
  assert.equal(results[0].note.content, "The van, insured with Harbour Mutual.\nRenews 14 February 2027.");
  assert.equal(H.suggestionFrom("x.md", results[1].note.content).state, "waiting");
});
