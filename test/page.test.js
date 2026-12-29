// Helpers in the AIOE apps test kit, from a local AIOE checkout (AIOE_HOME, else ../AIOE beside this repository, with
// its packages and Chromium installed): it passes the app checks, and in the kit's fake host, which runs its page in
// headless Chromium as the shell would, it shows the waiting suggestions most useful first and nothing else, says
// plainly when no helper has run and when one ran and found nothing, and writes the empty "Don't ask about" note the
// first time it is opened, never after. And the user's actions: each suggestion's own Send, to a chat Helpers started
// itself, never Brain Check's run chat, waiting while that chat's turn runs, filed only once the agent records them, kept when the chat couldn't change a note or its turn failed or was stopped;
// Snooze and Dismiss, with "Don't ask about this topic"; History, and Put it back on a note changed since; and writes
// held for review, declined or in conflict said so (A9, A18); and Work through it with me, on the Suggestions page and
// beside Brain Check, with a topic and without, its message naming the skill, and the page keeping up as the chat
// files. The tests play the chat's agent, writing its notes and sending its events. Made-up notes only. Without a
// checkout, or on a Node that can't run TypeScript (use Node 24), they are skipped. Run with `npm test`.

const { test } = require("node:test");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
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

function suggestion({ title, kind = "gap", state = "waiting", until, about, better = "Something would get better.", replies, answered, after = "" }) {
  const front = [
    `title: "${title}"`,
    "helper: brain-check",
    `kind: ${kind}`,
    `state: ${state}`,
    until && `until: ${until}`,
    about && `about: ${about}`,
    "made: 2026-12-20T05:00:00Z",
    answered && `answered: ${answered}`,
    "notes: [people/someone.md]",
    replies && `replies: ${JSON.stringify(replies)}`,
  ];
  const body = `## Why\n\nWhy ${title}\n\n${better ? `## What would get better\n\n${better}\n` : ""}${after}`;
  return `---\n${front.filter(Boolean).join("\n")}\n---\n# ${title}\n\n${body}`;
}
const runNote = (ran, asked, found) => `---\ntitle: "Brain Check"\nhelper: brain-check\nran: ${ran}\nasked: ${asked}\n---\n# Brain Check\n\n## Found\n\n${found}\n`;
const DONT_ASK = { "helpers/dont-ask-about.md": H.DONT_ASK_NOTE };

const questions = (frame) => frame.locator("#suggestions .question").allInnerTexts();
/** The app's writes, but for its chats note, which the tests about where a message goes look at on their own. */
const writes = (host) => host.brainCalls().filter((call) => call.tool === "write" && call.arguments.path !== H.CHATS_PATH);
const chatsNoted = (host) => (existsSync(join(host.notes, `${H.CHATS_PATH}.md`)) ? H.chatsFrom(readFileSync(join(host.notes, `${H.CHATS_PATH}.md`), "utf8")) : []);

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
  // It calls no connector: K8 has nothing to check.
  expect(rows.filter((row) => row.result !== "pass").map((row) => row.id)).toEqual(["K8"]);
});

test("no notes at all: no helper has run yet, said so, and the first open writes the empty 'Don't ask about' note", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: {} }), async (host) => {
    // What it asks for: its one branch, no other, and only the chat's events, posting and managing its own chats.
    expect(host.manifest).toMatchObject({ name: "helpers", title: "Helpers", branches: ["helpers"], chat: { events: {}, post: {}, chats: {} } });
    expect(host.manifest.reads ?? []).toEqual([]);
    expect(Object.keys(host.manifest.chat).sort()).toEqual(["chats", "events", "post"]);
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

// ---- Answering, Snooze, Dismiss and History.

const card = (frame, question) => frame.locator("#suggestions > li", { hasText: question });
const pastCard = (frame, question) => frame.locator("#history > li", { hasText: question });
const noteFile = (host, path) => join(host.notes, `${path.replace(/\.md$/, "")}.md`);
const noteNow = (host, path) => readFileSync(noteFile(host, path), "utf8");
/** The chat's agent writing a note, as the brain would keep it. */
const agentWrites = (host, path, content) => writeFileSync(noteFile(host, path), content);
const finished = (id = "call-1") => ({ kind: "tool_call", toolCallId: id, title: "aioe-brain: brain_write", toolKind: "edit", status: "completed", app: null });

const BOILER = "helpers/suggestions/boiler.md";
const PORTO = "helpers/suggestions/porto.md";
const MIRA = "helpers/suggestions/mira.md";
const answering = () => ({
  ...DONT_ASK,
  "helpers/runs/brain-check.md": runNote("2026-12-20T05:04:00Z", 3, "Three things."),
  [BOILER]: suggestion({ title: "Is the boiler service still due in February?", kind: "stale", replies: ["Yes, still February", "It moved"] }),
  [PORTO]: suggestion({ title: "Which day is the Porto flight?", kind: "contradiction" }),
  [MIRA]: suggestion({ title: "What does Mira like?" }),
});
const answeredNote = (title, answer, changes) =>
  suggestion({ title, state: "answered", answered: new Date().toISOString(), after: `\n## Answer\n\n${answer}\n\n## Changes\n\n${changes}` });

const sendOn = (frame, question) => card(frame, question).getByRole("button", { name: /^Send your answer/ });
/** The fake host's chats, with one's turn running or not, as the engine would list them. */
const turnRunning = (host, chat, running) => host.updateChats(host.chats().map((each) => ({ ...each, turnRunning: each.id === chat ? running : each.turnRunning })));

test("each suggestion has its own Send: one answer per press, filed only once the agent records it; one pressed mid-turn waits for the turn", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    // A Send on every card, pressed only once there is an answer to send.
    expect(await frame.locator("#suggestions .send").count()).toBe(3);
    expect(await sendOn(frame, "boiler").isDisabled()).toBe(true);

    await card(frame, "boiler").getByRole("button", { name: "It moved" }).click();
    expect(await card(frame, "boiler").locator("textarea").inputValue()).toBe("It moved");
    await card(frame, "boiler").locator("textarea").fill("It moved to March, with Hollis Heating.");
    await card(frame, "Porto").locator("textarea").fill("The 15th.");
    expect(await sendOn(frame, "boiler").isDisabled()).toBe(false);
    // Nothing is sent, or written, until Send.
    expect(host.record.posts).toEqual([]);
    expect(writes(host)).toEqual([]);

    await sendOn(frame, "boiler").click();
    await poll(() => host.record.posts.length).toBe(1);
    const [sent] = host.record.posts;
    // No chat was beside it, so the host started one, and the message went there, with only the boiler's answer.
    expect(host.record.started).toHaveLength(1);
    expect(sent.chat).toBe(host.record.started[0].chat);
    expect(sent.text).toBe(H.answersMessage([{ path: "helpers/suggestions/boiler", question: "Is the boiler service still due in February?", answer: "It moved to March, with Hollis Heating." }]));
    // Helpers notes the chat it started, to send to again; the app writes nothing else itself: the chat's agent does.
    await poll(() => chatsNoted(host)).toEqual([sent.chat]);
    expect(writes(host)).toEqual([]);
    await poll(() => card(frame, "boiler").locator(".filing").innerText()).toBe("Being filed: It moved to March, with Hollis Heating.");
    expect(await card(frame, "Porto").locator("textarea").inputValue()).toBe("The 15th.");

    // Porto's Send while the chat's turn runs: it waits, then goes to the same chat once the turn is over.
    await turnRunning(host, sent.chat, true);
    await sendOn(frame, "Porto").click();
    await poll(() => card(frame, "Porto").locator(".queued").innerText()).toBe("Waiting for the chat to finish its turn: The 15th.");
    expect(host.record.posts).toHaveLength(1);
    await turnRunning(host, sent.chat, false);
    await poll(() => host.record.posts.length).toBe(2);
    expect(host.record.posts[1].chat).toBe(sent.chat);
    expect(host.record.posts[1].text).toBe(H.answersMessage([{ path: "helpers/suggestions/porto", question: "Which day is the Porto flight?", answer: "The 15th." }]));
    expect(host.record.started).toHaveLength(1);
    await poll(() => card(frame, "Porto").locator(".filing").innerText()).toBe("Being filed: The 15th.");

    // The agent changes a note and records the boiler answer; a finished tool call has the page read it again.
    agentWrites(host, BOILER, answeredNote("Is the boiler service still due in February?", "It moved to March, with Hollis Heating.", "### `home/boiler.md`\n\nBefore:\n\n```markdown\nServiced each February.\n```\n\nAfter:\n\n```markdown\nServiced each March by Hollis Heating.\n```\n"));
    await host.sendChatEvent(finished());
    await poll(() => questions(frame)).toEqual(["Which day is the Porto flight?", "What does Mira like?"]);
    expect(await card(frame, "Porto").locator(".filing").count()).toBe(1);

    // The turn ends with Porto's not yet recorded: still being filed, never shown as answered.
    await host.sendChatEvent({ kind: "turn_ended", stopReason: "end_turn" });
    await poll(() => host.brainCalls().filter((call) => call.tool === "list").length).toBeGreaterThanOrEqual(3);
    await poll(() => card(frame, "Porto").locator(".filing").count()).toBe(1);

    await frame.getByRole("button", { name: "History" }).click();
    const past = pastCard(frame, "boiler");
    await poll(() => past.count()).toBe(1);
    expect(await past.locator(".given").innerText()).toBe("Your answer: It moved to March, with Hollis Heating.");
    expect(await past.locator(".before pre").innerText()).toBe("Serviced each February.");
    expect(await past.locator(".after pre").innerText()).toBe("Serviced each March by Hollis Heating.");
    expect(await past.locator(".tag").first().innerText()).toMatch(/^Answered (this morning|this afternoon|this evening) at/);
    expect(await frame.locator("#history > li").count()).toBe(1);
  });
});

test("Send never goes to a chat Helpers didn't start, such as Brain Check's run: it puts its own beside it, or starts one", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  const at = (minute) => `2026-12-29T17:0${minute}:00.000Z`;
  const chat = (id, minute, status = "open") => ({ id, name: null, status, turnRunning: false, openRequests: 0, startedAt: at(minute), lastActiveAt: at(minute) });
  // Brain Check's run chat is beside it, and Helpers has started no chat: it puts none beside it, so the host starts one.
  await closing(await startFakeHost({ app: APP, record: true, notes: answering(), chat: { sessionId: "run-1" } }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await card(frame, "Mira").locator("textarea").fill("Gardening books.");
    await sendOn(frame, "Mira").click();
    await poll(() => host.record.posts.length).toBe(1);
    expect(host.record.shows.map((show) => show.chat)).toEqual([null]);
    expect(host.record.started).toHaveLength(1);
    expect(host.record.posts[0].chat).toBe(host.record.started[0].chat);
    expect(host.record.posts[0].chat).not.toBe("run-1");
    await poll(() => chatsNoted(host)).toEqual([host.record.started[0].chat]);
  });
  // A later open: its newest open chat on the note goes beside it, not the run, nor a closed one; no new chat.
  const noted = { ...answering(), [`${H.CHATS_PATH}.md`]: H.withChat(H.withChat(H.withChat(null, "helpers-old"), "helpers-1"), "helpers-2") };
  const chats = [chat("helpers-old", 1), chat("helpers-1", 2), chat("helpers-2", 3, "closed"), chat("run-1", 4)];
  await closing(await startFakeHost({ app: APP, record: true, notes: noted, chats, chat: { sessionId: "run-1" } }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await card(frame, "Porto").locator("textarea").fill("The 15th.");
    await sendOn(frame, "Porto").click();
    await poll(() => host.record.posts.length).toBe(1);
    expect(host.record.shows.map((show) => show.chat)).toEqual(["helpers-1"]);
    expect(host.record.started).toEqual([]);
    expect(host.record.posts[0].chat).toBe("helpers-1");
    // Already on the note: not written again.
    expect(host.brainCalls().filter((call) => call.tool === "write" && call.arguments.path === H.CHATS_PATH)).toEqual([]);

    // With it beside it already, the next Send goes straight there.
    await card(frame, "Mira").locator("textarea").fill("Gardening books.");
    await sendOn(frame, "Mira").click();
    await poll(() => host.record.posts.length).toBe(2);
    expect(host.record.posts[1].chat).toBe("helpers-1");
    expect(host.record.shows).toHaveLength(1);
  });
});

test("without chats granted, Send goes to the chat beside it, as before, and the page says it may not change the notes", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering(), chatAbilities: ["events", "post"], chat: { sessionId: "run-1" } }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await poll(() => frame.locator("#send-note").innerText()).toContain("wasn't granted managing its chats");
    await card(frame, "Mira").locator("textarea").fill("Gardening books.");
    await sendOn(frame, "Mira").click();
    await poll(() => host.record.posts.length).toBe(1);
    expect(host.record.posts[0].chat).toBe("run-1");
    expect(host.record.started).toEqual([]);
    expect(chatsNoted(host)).toEqual([]);
  });
});

test("a persona that can't write: the agent says why on the suggestion's note; it stays waiting, the answer kept, the why shown", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await card(frame, "Mira").locator("textarea").fill("Gardening books.");
    await sendOn(frame, "Mira").click();
    await poll(() => card(frame, "Mira").locator(".filing").count()).toBe(1);

    const why = "`people/mira.md`: this chat's persona can't write in `people`, so Mira's note doesn't say it yet.";
    agentWrites(host, MIRA, suggestion({ title: "What does Mira like?", after: `\n## Answer\n\nGardening books.\n\n## Couldn't change\n\n- ${why}\n` }));
    await host.sendChatEvent(finished());
    await host.sendChatEvent({ kind: "turn_ended", stopReason: "end_turn" });
    await poll(() => card(frame, "Mira").locator(".couldnt li").allInnerTexts()).toEqual([why]);
    expect(await card(frame, "Mira").locator(".filing").count()).toBe(0);
    expect(await card(frame, "Mira").locator("textarea").inputValue()).toBe("Gardening books.");
    expect(await sendOn(frame, "Mira").isDisabled()).toBe(false);
    expect(await questions(frame)).toContain("What does Mira like?");
    // Sent again, it goes as it was kept.
    await sendOn(frame, "Mira").click();
    await poll(() => host.record.posts.length).toBe(2);
    expect(host.record.posts[1].text).toContain("My answer: Gardening books.");
    // The persona still can't write: the agent writes the same why, which leaves the note as it was; once the turn
    // ends, that is its word, and the answer is kept again rather than shown as being filed.
    await poll(() => card(frame, "Mira").locator(".filing").count()).toBe(1);
    await host.sendChatEvent({ kind: "turn_ended", stopReason: "end_turn" });
    await poll(() => card(frame, "Mira").locator(".filing").count()).toBe(0);
    expect(await card(frame, "Mira").locator("textarea").inputValue()).toBe("Gardening books.");
    expect(await card(frame, "Mira").locator(".couldnt li").allInnerTexts()).toEqual([why]);
  });
});

test("a stopped turn, or a failed one, leaves the answer kept and able to be sent again", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await card(frame, "Porto").locator("textarea").fill("The 15th.");
    await sendOn(frame, "Porto").click();
    await poll(() => card(frame, "Porto").locator(".filing").count()).toBe(1);

    await host.sendChatEvent({ kind: "turn_ended", stopReason: "cancelled" });
    await poll(() => card(frame, "Porto").locator(".said").innerText()).toBe("The chat was stopped before your answer was filed. It's still here: send it again.");
    expect(await card(frame, "Porto").locator("textarea").inputValue()).toBe("The 15th.");
    expect(await card(frame, "Porto").locator(".filing").count()).toBe(0);

    await sendOn(frame, "Porto").click();
    await poll(() => card(frame, "Porto").locator(".filing").count()).toBe(1);
    await host.sendChatEvent({ kind: "turn_failed", reason: "the harness died" });
    await poll(() => card(frame, "Porto").locator(".said").innerText()).toBe("The chat's turn failed before your answer was filed. It's still here: send it again.");
    expect(await card(frame, "Porto").locator("textarea").inputValue()).toBe("The 15th.");
    expect(host.record.posts).toHaveLength(2);
    expect(noteNow(host, PORTO)).toBe(answering()[PORTO]);
  });
});

test("Snooze: written on the suggestion's note at the version read, hidden for a week", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await card(frame, "Mira").getByRole("button", { name: "Snooze a week" }).click();
    await poll(() => questions(frame)).toEqual(["Which day is the Porto flight?", "Is the boiler service still due in February?"]);
    const [write] = writes(host);
    expect(write.arguments).toMatchObject({ path: MIRA.replace(/\.md$/, ""), intent: "replace" });
    expect(host.record.conflicts).toEqual([]);
    const snoozedNote = H.suggestionFrom(MIRA, noteNow(host, MIRA));
    expect(snoozedNote).toMatchObject({ state: "snoozed", until: inDays(7), better: "Something would get better." });
    expect(H.isWaiting(snoozedNote, inDays(6))).toBe(false);
    expect(H.isWaiting(snoozedNote, inDays(7))).toBe(true);
  });
});

test("Dismiss: never asked again, and 'Don't ask about this topic' shows its line first, for the user to change", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    // Dismissed alone: only its note written.
    await card(frame, "Mira").getByRole("button", { name: "Dismiss" }).click();
    expect(await card(frame, "Mira").locator(".topic-line").count()).toBe(0);
    await card(frame, "Mira").getByRole("button", { name: "Dismiss" }).click();
    await poll(() => questions(frame)).toHaveLength(2);
    expect(H.suggestionFrom(MIRA, noteNow(host, MIRA)).state).toBe("dismissed");
    expect(writes(host).map((call) => call.arguments.path)).toEqual([MIRA.replace(/\.md$/, "")]);

    // With the topic: its line shown, changed, then added to the list.
    await card(frame, "boiler").getByRole("button", { name: "Dismiss" }).click();
    await card(frame, "boiler").getByLabel("Don't ask about this topic either").check();
    const line = card(frame, "boiler").locator(".topic-line");
    expect(await line.inputValue()).toBe("Is the boiler service still due in February");
    await line.fill("the boiler");
    await card(frame, "boiler").getByRole("button", { name: "Dismiss" }).click();
    await poll(() => questions(frame)).toEqual(["Which day is the Porto flight?"]);
    await poll(() => H.dontAskFrom(noteNow(host, H.DONT_ASK_PATH))).toEqual(["the boiler"]);
    expect(H.suggestionFrom(BOILER, noteNow(host, BOILER)).state).toBe("dismissed");

    // Cancel leaves it as it was.
    await card(frame, "Porto").getByRole("button", { name: "Dismiss" }).click();
    await card(frame, "Porto").getByRole("button", { name: "Cancel" }).click();
    expect(await card(frame, "Porto").getByRole("button", { name: "Snooze a week" }).count()).toBe(1);
    expect(await questions(frame)).toContain("Which day is the Porto flight?");

    // Both are in History, newest first.
    await frame.getByRole("button", { name: "History" }).click();
    await poll(() => frame.locator("#history .question").allInnerTexts()).toEqual(["Is the boiler service still due in February?", "What does Mira like?"]);
    expect(await pastCard(frame, "boiler").locator(".said").innerText()).toBe(`Added "the boiler" to your "Don't ask about" list.`);
  });
});

test("writes held for review, declined or in conflict are said so near the suggestion, never as done (A9, A18)", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  for (const outcome of ["staged", "declined"]) {
    await closing(await startFakeHost({ app: APP, record: true, notes: answering(), brainScript: { rules: [{ tool: "write", do: "outcome", outcome }] } }), async (host) => {
      const frame = host.frame;
      await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
      await card(frame, "Mira").getByRole("button", { name: "Snooze a week" }).click();
      const said = outcome === "staged" ? /^Snoozed, but your brain is holding the change for review: .*\. It isn't kept yet\.$/ : /^Your brain declined it: .*, so it isn't snoozed\.$/;
      await poll(() => card(frame, "Mira").locator(".said").innerText()).toMatch(said);
      expect(await questions(frame)).toHaveLength(3);
    });
  }
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    // The note changes after the page read it: the snooze isn't written over it, and the page shows it as it is now.
    agentWrites(host, MIRA, suggestion({ title: "What does Mira like?", better: "She'd get a present she likes." }));
    await card(frame, "Mira").getByRole("button", { name: "Snooze a week" }).click();
    await poll(() => card(frame, "Mira").locator(".said").innerText()).toBe("This suggestion changed since Helpers read it, so it isn't snoozed. Here it is as it is now: try again if you still want to.");
    expect(host.record.conflicts).toHaveLength(1);
    await poll(() => card(frame, "Mira").locator(".better").innerText()).toBe("What would get better: She'd get a present she likes.");
    expect(H.suggestionFrom(MIRA, noteNow(host, MIRA)).state).toBe("waiting");
    // Tried again, at the version now, it's kept.
    await card(frame, "Mira").getByRole("button", { name: "Snooze a week" }).click();
    await poll(() => questions(frame)).toHaveLength(2);
  });
});

test("History: Put it back goes through the chat; a note changed since isn't written over, and the page says so", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  const DENTIST = "helpers/suggestions/dentist.md";
  const notes = {
    ...DONT_ASK,
    [DENTIST]: answeredNote("Who is the new dentist?", "Bramble Lane Dental.", "### `health/dentist.md`\n\nBefore:\n\n```\nRiverside Dental.\n```\n\nAfter:\n\n```\nBramble Lane Dental.\n```\n"),
  };
  await closing(await startFakeHost({ app: APP, record: true, notes }), async (host) => {
    const frame = host.frame;
    await frame.getByRole("button", { name: "History" }).click();
    const past = pastCard(frame, "dentist");
    await poll(() => past.count(), { timeout: 10_000 }).toBe(1);
    await past.getByRole("button", { name: "Put it back" }).click();
    await poll(() => host.record.posts.length).toBe(1);
    const read = H.suggestionFrom(DENTIST.replace(/\.md$/, ""), notes[DENTIST]);
    expect(host.record.posts[0].text).toBe(H.putBackMessage(read));
    expect(host.record.posts[0].text).toContain("If it has changed since, don't write over it");
    await poll(() => past.locator(".filing").innerText()).toBe("Being put back…");
    expect(writes(host)).toEqual([]);

    // The dentist note was changed since: the agent leaves it, and says so.
    const why = "`health/dentist.md`: it has changed since, so it was left as it is.";
    agentWrites(host, DENTIST, `${notes[DENTIST].replace("state: answered", "state: answered\nput-back: 2026-12-29T10:00:00Z")}\n## Couldn't put back\n\n- ${why}\n`);
    await host.sendChatEvent({ kind: "turn_ended", stopReason: "end_turn" });
    await poll(() => past.locator(".couldnt-put-back li").allInnerTexts()).toEqual([why]);
    expect(await past.locator(".filing").count()).toBe(0);
    expect(await past.getByRole("button", { name: "Put it back" }).count()).toBe(0);
    expect(await past.locator(".tag.put-back").innerText()).toBe("Put back");
  });
});

test("without post granted, Send can't be pressed, and says why", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering(), chatAbilities: ["events"] }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    await card(frame, "Mira").locator("textarea").fill("Books.");
    await poll(() => frame.locator("#send-note").innerText()).toContain("wasn't granted sending to its chats");
    expect(await sendOn(frame, "Mira").isDisabled()).toBe(true);
    // Nor can Work through it with me, here or beside Brain Check.
    expect(await frame.locator("#work .work-button").isDisabled()).toBe(true);
    expect(await frame.locator("#work .note.warn").innerText()).toContain("wasn't granted sending to its chats");
    await frame.getByRole("button", { name: "Helpers" }).click();
    await poll(() => frame.locator("#helpers .work-button").isDisabled()).toBe(true);
    expect(host.record.posts).toEqual([]);
  });
});

// ---- Work through it with me.

test("Work through it with me, no topic: one message naming the skill starts a chat; suggestions it answers leave the page as it goes", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    const box = frame.locator("#work");
    expect(await box.locator(".work-topic").inputValue()).toBe("");
    await box.getByRole("button", { name: "Work through it with me" }).click();
    await poll(() => host.record.posts.length).toBe(1);
    // No chat was beside it, so the host started one; the message names the skill, and no topic.
    expect(host.record.started).toHaveLength(1);
    expect(host.record.posts[0].chat).toBe(host.record.started[0].chat);
    expect(host.record.posts[0].text).toBe(H.workThroughMessage(""));
    expect(host.record.posts[0].text).toContain("Use your brain-check skill");
    expect(host.record.posts[0].text).toContain("examples/library/");
    await poll(() => box.locator(".work-said").innerText()).toBe("Sent to the chat beside Helpers. Brain Check asks you there, one question at a time. This page keeps up as it updates your notes.");
    // The app writes nothing itself, and nothing shows as being filed: the chat asks, and files what it is told.
    expect(writes(host)).toEqual([]);
    expect(await frame.locator("#suggestions .filing").count()).toBe(0);

    // The chat asks about the Porto flight and files the answer: the page reads its notes again on the tool call.
    agentWrites(host, PORTO, answeredNote("Which day is the Porto flight?", "The 15th.", "### `travel/porto.md`\n\nBefore:\n\n```\nFlying out on the 14th.\n```\n\nAfter:\n\n```\nFlying out on the 15th.\n```\n"));
    await host.sendChatEvent(finished("call-1"));
    await poll(() => questions(frame)).toEqual(["Is the boiler service still due in February?", "What does Mira like?"]);
    await host.sendChatEvent({ kind: "turn_ended", stopReason: "end_turn" });

    // A later turn, the next question: the boiler, and the page keeps up again.
    agentWrites(host, BOILER, answeredNote("Is the boiler service still due in February?", "Still February.", ""));
    await host.sendChatEvent(finished("call-2"));
    await poll(() => questions(frame)).toEqual(["What does Mira like?"]);
    await host.sendChatEvent({ kind: "turn_ended", stopReason: "end_turn" });

    // Both are in History, with the old and new text of the note changed.
    await frame.getByRole("button", { name: "History" }).click();
    await poll(() => frame.locator("#history > li").count()).toBe(2);
    expect(await pastCard(frame, "Porto").locator(".before pre").innerText()).toBe("Flying out on the 14th.");
    expect(await pastCard(frame, "Porto").locator(".after pre").innerText()).toBe("Flying out on the 15th.");
    expect(host.record.posts).toHaveLength(1);
  });
});

test("Work through it with me, beside Brain Check with a topic: the topic goes in the message, into the chat already beside it", { skip, timeout: 60_000 }, async () => {
  const { startFakeHost, expect, poll } = await kit();
  await closing(await startFakeHost({ app: APP, record: true, notes: answering() }), async (host) => {
    const frame = host.frame;
    await poll(() => questions(frame), { timeout: 10_000 }).toHaveLength(3);
    // Something sent first opens a chat beside it; the next message goes there, without another.
    await card(frame, "Mira").locator("textarea").fill("Gardening books.");
    await sendOn(frame, "Mira").click();
    await poll(() => host.record.posts.length).toBe(1);

    await frame.getByRole("button", { name: "Helpers" }).click();
    const box = frame.locator("#helpers .helper", { hasText: "Brain Check" }).locator(".work");
    await poll(() => box.count()).toBe(1);
    await box.locator(".work-topic").fill("my van");
    await box.getByRole("button", { name: "Work through it with me" }).click();
    await poll(() => host.record.posts.length).toBe(2);
    expect(host.record.started).toHaveLength(1);
    expect(host.record.posts[1].chat).toBe(host.record.posts[0].chat);
    expect(host.record.posts[1].text).toBe(H.workThroughMessage("my van"));
    expect(host.record.posts[1].text).toContain('Ask about this first: "my van".');
    await poll(() => box.locator(".work-said").innerText()).toBe('Sent to the chat beside Helpers, about "my van". Brain Check asks you there, one question at a time. This page keeps up as it updates your notes.');
    expect(await box.locator(".work-topic").inputValue()).toBe("");
    // Said only where it was pressed.
    await frame.getByRole("button", { name: "Suggestions" }).click();
    expect(await frame.locator("#work .work-said").count()).toBe(0);
  });
});
