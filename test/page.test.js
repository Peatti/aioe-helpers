// Helpers in the AIOE apps test kit, from a local AIOE checkout (AIOE_HOME, else ../AIOE beside this repository, with
// its packages and Chromium installed): it passes the app checks, and in the kit's fake host, which runs its page in
// headless Chromium as the shell would, it shows the waiting suggestions most useful first and nothing else, says
// plainly when no helper has run and when one ran and found nothing, and writes the empty "Don't ask about" note the
// first time it is opened, never after. Made-up notes only. Without a checkout, or on a Node that can't run
// TypeScript (use Node 24), they are skipped. Run with `npm test`.

const { test } = require("node:test");
const { existsSync, readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const H = require("../helpers.js");

const APP = resolve(__dirname, "..");
const AIOE = resolve(process.env.AIOE_HOME || join(APP, "..", "AIOE"));
const KIT = join(AIOE, "spec", "apps", "test-kit", "index.ts");
const skip = !process.features.typescript
  ? `Node ${process.version} can't run the kit's TypeScript: use Node 24`
  : existsSync(KIT) ? false : `no AIOE checkout at ${AIOE}: set AIOE_HOME`;
const kit = () => import(pathToFileURL(KIT).href);

// The fake host's time zone is UTC and its locale en-GB.
const WHERE = { timeZone: "UTC", locale: "en-GB" };
const DAY = H.today("UTC");
const inDays = (n) => new Date(Date.parse(`${DAY}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function suggestion({ title, kind = "gap", state = "waiting", until, about, better = "Something would get better." }) {
  const front = [`title: "${title}"`, "helper: brain-check", `kind: ${kind}`, `state: ${state}`, until && `until: ${until}`, about && `about: ${about}`, "made: 2026-12-20T05:00:00Z", "notes: [people/someone.md]"];
  const body = `## Why\n\nWhy ${title}\n\n${better ? `## What would get better\n\n${better}\n` : ""}`;
  return `---\n${front.filter(Boolean).join("\n")}\n---\n# ${title}\n\n${body}`;
}
const runNote = (ran, asked, found) => `---\ntitle: "Brain Check"\nhelper: brain-check\nran: ${ran}\nasked: ${asked}\n---\n# Brain Check\n\n## Found\n\n${found}\n`;
const DONT_ASK = { "helpers/dont-ask-about.md": H.DONT_ASK_NOTE };

const questions = (frame) => frame.locator("#suggestions .question").allInnerTexts();
const writes = (host) => host.brainCalls().filter((call) => call.tool === "write");

async function closing(host, run) {
  try {
    await run(host);
    const { expect } = await kit();
    expect(host.record.uncaught).toEqual([]);
    expect(host.record.refused).toEqual([]);
    expect(host.record.blocked).toEqual([]);
    expect(host.record.dropped).toEqual([]);
  } finally {
    const teardown = await host.teardown();
    if (!teardown.answered) throw new Error("it didn't answer ui/resource-teardown");
  }
}

test("fits the apps spec: every app check it can be given passes, none fails", { skip, timeout: 240_000 }, async () => {
  const { runAppCheck, fits, expect } = await kit();
  const { rows } = await runAppCheck({ app: APP });
  expect(fits(rows), JSON.stringify(rows, null, 2)).toBe(true);
  expect(rows.filter((row) => row.result === "fail" || row.result === "invalid").map((row) => row.id)).toEqual([]);
  // It calls no connector, and no click writes: K7 and K8 have nothing to check.
  expect(rows.filter((row) => row.result !== "pass").map((row) => row.id)).toEqual(["K7", "K8"]);
});

test("no notes at all: no helper has run yet, said so, and the first open writes the empty 'Don't ask about' note", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: {} }), async (host) => {
    // What it asks for: its one branch, no other, and only the chat's events and posting.
    expect(host.manifest).toMatchObject({ name: "helpers", title: "Helpers", branches: ["helpers"], chat: { events: {}, post: {} } });
    expect(host.manifest.reads ?? []).toEqual([]);
    expect(Object.keys(host.manifest.chat).sort()).toEqual(["events", "post"]);
    expect(host.manifest.connectors ?? []).toEqual([]);

    const frame = host.frame;
    await poll(() => frame.locator("#empty-text").innerText(), { timeout: 10_000 }).toBe(H.emptyWords([]).text);
    expect(await frame.locator("#empty-text").innerText()).not.toContain("Nothing needs you");
    expect(await frame.locator("#suggestions > li").count()).toBe(0);

    const file = join(host.notes, "helpers", "dont-ask-about.md");
    await poll(() => existsSync(file), { timeout: 10_000 }).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(H.DONT_ASK_NOTE);
    expect(writes(host).map((call) => [call.arguments.path, call.arguments.intent])).toEqual([[H.DONT_ASK_PATH, "create"]]);
    expect(await frame.locator("#status").isVisible()).toBe(false);

    // The Helpers page: Brain Check, what it does, and that it hasn't run.
    await frame.getByRole("button", { name: "Helpers" }).click();
    await poll(() => frame.locator("#helpers h2").allInnerTexts()).toEqual(["Brain Check"]);
    expect(await frame.locator("#helpers .does").innerText()).toBe(H.HELPERS[0].does);
    expect(await frame.locator("#helpers .ran").innerText()).toBe("Hasn't run yet.");
    expect(await frame.locator("#suggestions-page").isVisible()).toBe(false);
  });
});

test("a later open, with the 'Don't ask about' note there, leaves it alone", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  const mine = `${H.DONT_ASK_NOTE}\n- the allotment waiting list\n`;
  await closing(await startFakeHost({ app: APP, record: true, notes: { "helpers/dont-ask-about.md": mine } }), async (host) => {
    await poll(() => host.frame.locator("#empty-text").innerText(), { timeout: 10_000 }).toBe(H.emptyWords([]).text);
    await host.frame.getByRole("button", { name: "Refresh" }).click();
    await poll(() => host.brainCalls().filter((call) => call.tool === "read" && call.arguments.path === H.DONT_ASK_PATH).length).toBe(2);
    await poll(() => host.frame.locator("#empty-text").isVisible()).toBe(true);
    expect(writes(host)).toEqual([]);
    expect(readFileSync(join(host.notes, "helpers", "dont-ask-about.md"), "utf8")).toBe(mine);
  });
});

test("the first open's write held for review is said so, never as kept (A9)", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: {}, brainScript: { rules: [{ do: "outcome", outcome: "staged" }] } }), async (host) => {
    await poll(() => host.frame.locator("#status").innerText(), { timeout: 10_000 }).toContain("holding the new \"Don't ask about\" note for review");
  });
});

test("waiting, snoozed, answered, dismissed and broken notes: only those waiting show, most useful first, broken ones counted", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  const notes = {
    ...DONT_ASK,
    "helpers/runs/brain-check.md": runNote("2026-12-20T05:04:00Z", 6, "Six things."),
    "helpers/suggestions/a-gap.md": suggestion({ title: "A gap?" }),
    "helpers/suggestions/a-contradiction.md": suggestion({ title: "A contradiction?", kind: "contradiction" }),
    "helpers/suggestions/stale-coming.md": suggestion({ title: "Stale, coming up?", kind: "stale", about: inDays(10) }),
    "helpers/suggestions/stale.md": suggestion({ title: "Stale?", kind: "stale" }),
    "helpers/suggestions/snoozed.md": suggestion({ title: "Snoozed?", state: "snoozed", until: inDays(3) }),
    "helpers/suggestions/snoozed-back.md": suggestion({ title: "Snoozed and back?", state: "snoozed", until: DAY }),
    "helpers/suggestions/answered.md": suggestion({ title: "Answered?", state: "answered" }),
    "helpers/suggestions/dismissed.md": suggestion({ title: "Dismissed?", state: "dismissed" }),
    "helpers/suggestions/no-better.md": suggestion({ title: "Nothing better?", better: "" }),
    "helpers/suggestions/broken.md": "No front matter, so no question.\n",
    "helpers/suggestions/unknown-state.md": suggestion({ title: "Unknown state?", state: "pending" }),
  };
  await closing(await startFakeHost({ app: APP, record: true, notes }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toEqual(["A contradiction?", "Stale, coming up?", "Stale?", "A gap?", "Snoozed and back?"]);
    expect(await frame.locator("#suggestions-note").innerText()).toBe("2 suggestion notes couldn't be read, so they aren't shown.");
    expect(await frame.locator("#empty").isVisible()).toBe(false);

    // Each shows its question, why, what would get better and its notes.
    const first = frame.locator("#suggestions > li").first();
    expect(await first.locator(".why").innerText()).toBe("Why: Why A contradiction?");
    expect(await first.locator(".better").innerText()).toBe("What would get better: Something would get better.");
    expect(await first.locator(".paths li").allInnerTexts()).toEqual(["people/someone.md"]);
    expect(await first.locator(".tag").allInnerTexts()).toEqual(["Contradiction", "Brain Check"]);
    expect(await frame.locator("#suggestions > li").nth(1).locator(".tag.soon").innerText()).toBe(`Coming up ${H.dayWords(inDays(10), WHERE)}`);
    expect(writes(host)).toEqual([]);
    // Nothing is called an Inbox: the shell has one.
    expect(await frame.locator("body").innerText()).not.toMatch(/inbox/i);
  });
});

test("when the only suggestion notes can't be read, it says so and gives no good news", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  const notes = {
    ...DONT_ASK,
    "helpers/runs/brain-check.md": runNote(new Date().toISOString(), 1, "One thing."),
    "helpers/suggestions/broken.md": "No front matter, so no question.\n",
  };
  await closing(await startFakeHost({ app: APP, record: true, notes }), async (host) => {
    await poll(() => host.frame.locator("#suggestions-note").innerText(), { timeout: 10_000 }).toBe("1 suggestion note couldn't be read, so it isn't shown.");
    expect(await host.frame.locator("#empty").isVisible()).toBe(false);
    expect(await host.frame.locator("body").innerText()).not.toContain("Nothing needs you");
  });
});

test("suggestions about dates to come show soonest first", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, poll } = await kit();
  const notes = {
    ...DONT_ASK,
    "helpers/runs/brain-check.md": runNote("2026-12-20T05:04:00Z", 4, "Four things."),
    "helpers/suggestions/march.md": suggestion({ title: "In thirty days?", about: inDays(30) }),
    "helpers/suggestions/none.md": suggestion({ title: "No day?" }),
    "helpers/suggestions/past.md": suggestion({ title: "Last week?", about: inDays(-7) }),
    "helpers/suggestions/soon.md": suggestion({ title: "In two days?", about: inDays(2) }),
    "helpers/suggestions/today.md": suggestion({ title: "Today?", about: DAY }),
  };
  await closing(await startFakeHost({ app: APP, record: true, notes }), async (host) => {
    await poll(() => questions(host.frame), { timeout: 10_000 }).toEqual(["Today?", "In two days?", "In thirty days?", "Last week?", "No day?"]);
  });
});

test("ran and found nothing: good news, with the real time it checked; the Helpers page says what it found", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  const ran = new Date(Date.now() - 60_000).toISOString();
  const notes = {
    ...DONT_ASK,
    "helpers/runs/brain-check.md": runNote(ran, 0, "Nothing that needs you: what's coming up is in the brain, and it agrees."),
    "helpers/suggestions/answered.md": suggestion({ title: "Answered?", state: "answered" }),
  };
  await closing(await startFakeHost({ app: APP, record: true, notes }), async (host) => {
    const frame = host.frame;
    const said = H.emptyWords([H.runFrom("helpers/runs/brain-check.md", notes["helpers/runs/brain-check.md"])], new Date(), WHERE).text;
    expect(said).toMatch(/^Checked (this morning|this afternoon|this evening) at \d{1,2}:\d{2}\. Nothing needs you\.$/);
    await poll(() => frame.locator("#empty-text").innerText(), { timeout: 10_000 }).toBe(said);
    expect(await frame.locator("#suggestions > li").count()).toBe(0);

    await frame.getByRole("button", { name: "Helpers" }).click();
    await poll(() => frame.locator("#helpers .found").innerText()).toBe("Found: Nothing that needs you: what's coming up is in the brain, and it agrees.");
    expect(await frame.locator("#helpers .ran").innerText()).toMatch(/^Last ran (this morning|this afternoon|this evening) at \d{1,2}:\d{2}\.$/);
  });
});

test("the examples on a phone and a wide screen: no sideways scrolling, every waiting suggestion shown", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true }), async (host) => {
    for (const size of [{ width: 390, height: 800 }, { width: 1280, height: 900 }]) {
      await host.page.setViewportSize(size);
      await poll(() => questions(host.frame), { timeout: 10_000 }).toHaveLength(3);
      const overflow = await host.frame.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${size.width} wide`).toBeLessThanOrEqual(0);
    }
    expect(writes(host)).toEqual([]);
  });
});
