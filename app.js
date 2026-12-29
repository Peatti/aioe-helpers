// Helpers: the home for the AIOE's helpers, which look after it and suggest what could be better. Two pages: the
// Suggestions waiting on the user, most useful first, and the Helpers, each with what it does and its last run. The
// notes are in the `helpers` branch, laid out as DATA.md says; helpers.js reads them. The first time it is opened it
// writes the empty "Don't ask about" note, so the brain holds the `helpers` branch before a helper's first run.
// It speaks the host protocol of the apps spec 0.7: ui/initialize first, ui/notifications/initialized once answered,
// then aioe/brain.*. Its chat abilities (`events` and `post`) are for answering, which comes later: this page only shows.

const VERSION = "0.1.0";
const {
  BRANCH,
  SUGGESTIONS_PATH,
  RUNS_PATH,
  DONT_ASK_PATH,
  DONT_ASK_NOTE,
  today,
  dayWords,
  helperOf,
  kindWords,
  suggestionFrom,
  comingUp,
  shownSuggestions,
  runFrom,
  emptyWords,
  foundWords,
  helpersShown,
  whenWords,
} = Helpers;

// ---- The host protocol: JSON-RPC 2.0 over postMessage with the parent frame.

let nextId = 1;
const pending = new Map();

function request(method, params) {
  const id = nextId++;
  window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

function notify(method, params) {
  window.parent.postMessage({ jsonrpc: "2.0", method, params }, "*");
}

/** A failed call: its JSON-RPC error, with the brain's code from `data` when there is one. */
class CallError extends Error {
  constructor(error) {
    super(error?.message ?? "unknown error");
    this.code = error?.data?.code ?? String(error?.code ?? "error");
  }
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (!message || message.jsonrpc !== "2.0") return;
  if (message.method === undefined && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new CallError(message.error));
    else resolve(message.result);
    return;
  }
  if ((message.method === "ui/resource-teardown" || message.method === "ping") && message.id !== undefined) {
    window.parent.postMessage({ jsonrpc: "2.0", id: message.id, result: {} }, "*");
    return;
  }
  if (message.method === "ui/notifications/host-context-changed") applyContext(message.params ?? {});
});

// ---- State.

const state = {
  context: { timeZone: undefined, locale: undefined },
  /** The branches the host lets Helpers write now. */
  branches: [],
  page: "suggestions",
  loading: true,
  /** Every suggestion note read, as helpers.js gives it; `unread` counts those that couldn't be. */
  suggestions: [],
  unread: 0,
  /** Every helper's run record. */
  runs: [],
  /** Why the suggestions, or the runs, couldn't be read, if they couldn't. */
  suggestionsProblem: null,
  runsProblem: null,
  /** What to tell the user about the "Don't ask about" note, when there is something. */
  dontAskMessage: null,
  /** Whether this open has written the "Don't ask about" note, whatever the brain answered. */
  dontAskWritten: false,
};
const $ = (id) => document.getElementById(id);
const where = () => state.context;

function applyContext(context) {
  if (typeof context.timeZone === "string") state.context.timeZone = context.timeZone;
  if (typeof context.locale === "string") state.context.locale = context.locale;
  const variables = context.styles?.variables;
  if (variables && typeof variables === "object") {
    for (const [name, value] of Object.entries(variables)) {
      if (name.startsWith("--") && typeof value === "string") document.documentElement.style.setProperty(name, value);
    }
  }
  if (context.theme === "dark" || context.theme === "light") document.documentElement.style.colorScheme = context.theme;
  render();
}

// ---- Words.

function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

/** What to say for a brain call that failed. */
function brainProblem(error, what) {
  if (error.code === "unavailable") return `Can't reach your brain just now, so ${what} can't be read.`;
  if (error.code === "outside_scope") return `Helpers isn't allowed to read ${what}.`;
  return `Couldn't read ${what} (${error.code}): ${error.message}`;
}

/** What to tell the user about the "Don't ask about" note's write, or `null` when it was kept. Never says kept when it wasn't (A9). */
function describeOutcome(outcome) {
  if (outcome?.outcome === "created" || outcome?.outcome === "updated") return null;
  const reason = outcome?.reason ? `: ${outcome.reason}` : "";
  const after = "Until it is, Brain Check can't run, as your brain has no helpers branch yet.";
  if (outcome?.outcome === "staged") return `Your brain is holding the new "Don't ask about" note for review${reason}. It isn't kept yet. ${after}`;
  if (outcome?.outcome === "declined") return `Your brain declined the new "Don't ask about" note${reason}, so it wasn't kept. ${after}`;
  if (!outcome?.outcome) return `Your brain gave no answer about the new "Don't ask about" note, so Helpers can't say whether it was kept.`;
  return `Your brain answered "${outcome.outcome}" to the new "Don't ask about" note, which Helpers doesn't know, so it can't say whether it was kept.`;
}

// ---- The screen.

function note(id, text, kind = "info") {
  const node = $(id);
  node.textContent = text ?? "";
  node.className = `note ${kind}`;
  node.hidden = !text;
}

function render() {
  for (const page of ["suggestions", "helpers"]) {
    $(`${page}-page`).hidden = state.page !== page;
    $(`tab-${page}`).setAttribute("aria-pressed", String(state.page === page));
  }
  const status = state.loading ? "Reading your helpers' notes…" : state.dontAskMessage;
  note("status", status, state.dontAskMessage && !state.loading ? "warn" : "info");
  renderSuggestions();
  renderHelpers();
}

function renderSuggestions() {
  const list = $("suggestions");
  list.replaceChildren();
  $("empty").hidden = true;
  if (state.loading) return note("suggestions-note", "");
  if (state.suggestionsProblem) return note("suggestions-note", state.suggestionsProblem, "warn");
  const day = today(state.context.timeZone);
  const shown = shownSuggestions(state.suggestions, day);
  note(
    "suggestions-note",
    state.unread ? `${state.unread} suggestion ${state.unread === 1 ? "note" : "notes"} couldn't be read, so ${state.unread === 1 ? "it isn't" : "they aren't"} shown.` : "",
    "warn",
  );
  if (!shown.length) {
    // Notes that couldn't be read may be waiting on the user: no good news then, only the warning above.
    if (state.unread) return;
    if (state.runsProblem) return note("suggestions-note", `Nothing is waiting on you. ${state.runsProblem}`, "warn");
    const empty = emptyWords(state.runs, new Date(), where());
    $("empty").hidden = false;
    $("empty").className = `empty${empty.ran ? " good" : ""}`;
    $("empty-text").textContent = empty.text;
    return;
  }
  for (const suggestion of shown) list.append(suggestionItem(suggestion, day));
}

function suggestionItem(suggestion, day) {
  const helper = helperOf(suggestion.helper);
  const tags = [kindWords(suggestion.helper, suggestion.kind), helper.name].filter(Boolean);
  const head = element("p", { className: "tags" }, ...tags.map((tag) => element("span", { className: "tag", textContent: tag })));
  if (comingUp(suggestion, day)) {
    head.append(element("span", { className: "tag soon", textContent: suggestion.about === day ? "Today" : `Coming up ${dayWords(suggestion.about, where())}` }));
  }
  const item = element("li", { className: `card suggestion kind-${suggestion.kind || "other"}` }, head, element("h2", { className: "question", textContent: suggestion.question }));
  if (suggestion.why) item.append(element("p", { className: "why" }, element("b", { textContent: "Why: " }), suggestion.why));
  item.append(element("p", { className: "better" }, element("b", { textContent: "What would get better: " }), suggestion.better));
  if (suggestion.notes.length) {
    item.append(
      element(
        "div",
        { className: "from" },
        element("span", { className: "muted", textContent: suggestion.notes.length === 1 ? "From the note" : "From the notes" }),
        element("ul", { className: "paths" }, ...suggestion.notes.map((path) => element("li", {}, element("code", { textContent: path })))),
      ),
    );
  }
  return item;
}

function renderHelpers() {
  const list = $("helpers");
  list.replaceChildren();
  if (state.loading) return note("helpers-note", "");
  note("helpers-note", state.runsProblem ?? "", "warn");
  for (const { helper, run } of helpersShown(state.runs, state.suggestions)) {
    const ran = run && run.ran !== null ? `Last ran ${whenWords(run.ran, new Date(), where())}.` : "Hasn't run yet.";
    const item = element("li", { className: "card helper" }, element("h2", { textContent: helper.name }));
    if (helper.does) item.append(element("p", { className: "does", textContent: helper.does }));
    item.append(element("p", { className: "ran muted", textContent: ran }));
    if (run && run.ran !== null) item.append(element("p", { className: "found" }, element("b", { textContent: "Found: " }), foundWords(run)));
    list.append(item);
  }
}

for (const page of ["suggestions", "helpers"]) {
  $(`tab-${page}`).addEventListener("click", () => {
    state.page = page;
    render();
  });
}
$("refresh").addEventListener("click", () => loadAll());

// ---- The frame's size: the host sizes the frame to the page, so the page itself never scrolls. The height is
// rounded up, and sent again whenever the page changes size.

let sentSize = "";
function sendSize() {
  const box = document.body.getBoundingClientRect();
  const size = { width: Math.ceil(box.width), height: Math.ceil(box.height) };
  if (`${size.width}x${size.height}` === sentSize) return;
  sentSize = `${size.width}x${size.height}`;
  notify("ui/notifications/size-changed", size);
}
new ResizeObserver(sendSize).observe(document.body);

// ---- Loading.

/** Reads a note, giving its content, or null when there is none. Throws any other failure. */
async function readNote(path) {
  try {
    const { note: read } = await request("aioe/brain.read", { path });
    return typeof read?.content === "string" ? read.content : "";
  } catch (error) {
    if (error.code === "not_found") return null;
    throw error;
  }
}

/** Every note one level under `path`, read with `from`: `{ items, unread }`. No folder there is no notes. Throws a failed list. */
async function readFolder(path, from) {
  let entries;
  try {
    ({ entries } = await request("aioe/brain.list", { path }));
  } catch (error) {
    if (error.code === "not_found") return { items: [], unread: 0 };
    throw error;
  }
  const notes = (Array.isArray(entries) ? entries : []).filter((entry) => entry?.kind === "note" && typeof entry.path === "string");
  let unread = 0;
  const items = await Promise.all(
    notes.map(async (entry) => {
      try {
        const read = from(entry.path, await readNote(entry.path));
        if (!read) unread++;
        return read;
      } catch {
        unread++;
        return null;
      }
    }),
  );
  return { items: items.filter(Boolean), unread };
}

/**
 * Makes sure the "Don't ask about" note is there, writing it empty when it isn't, at most once each time the app is
 * opened. `expect: null` so it is never written over: a `conflict` means it is there already, which is what is wanted.
 * Read again on each load, so a note held for review and then kept clears what was said about it.
 */
async function ensureDontAsk() {
  let content;
  try {
    content = await readNote(DONT_ASK_PATH);
  } catch {
    return; // Unreadable just now: the suggestions can't be read either, and say why. Tried again on the next load.
  }
  if (content !== null) {
    state.dontAskMessage = null;
    return;
  }
  if (state.dontAskWritten) return;
  try {
    const { outcomes } = await request("aioe/brain.write", { path: DONT_ASK_PATH, content: DONT_ASK_NOTE, intent: "create", expect: null });
    state.dontAskWritten = true;
    state.dontAskMessage = describeOutcome(Array.isArray(outcomes) ? outcomes[0] : undefined);
  } catch (error) {
    if (error.code === "conflict") return;
    state.dontAskMessage = `Couldn't make the "Don't ask about" note (${error.code}): ${error.message}. Brain Check can't run until your brain has a helpers branch.`;
  }
}

let loading = null;
function loadAll() {
  loading ??= (async () => {
    state.loading = true;
    render();
    if (!state.branches.includes(BRANCH)) {
      state.suggestions = [];
      state.runs = [];
      state.unread = 0;
      state.suggestionsProblem = state.runsProblem = "Helpers wasn't granted its helpers branch, so it can't read or keep anything. You can grant it on the Apps page.";
    } else {
      await ensureDontAsk();
      const [suggestions, runs] = await Promise.allSettled([readFolder(SUGGESTIONS_PATH, suggestionFrom), readFolder(RUNS_PATH, runFrom)]);
      if (suggestions.status === "fulfilled") {
        state.suggestions = suggestions.value.items;
        state.unread = suggestions.value.unread;
        state.suggestionsProblem = null;
      } else {
        state.suggestions = [];
        state.unread = 0;
        state.suggestionsProblem = brainProblem(suggestions.reason, "the suggestions");
      }
      if (runs.status === "fulfilled") {
        state.runs = runs.value.items;
        state.runsProblem = null;
      } else {
        state.runs = [];
        state.runsProblem = brainProblem(runs.reason, "when the helpers last ran");
      }
    }
    state.loading = false;
    render();
  })().finally(() => (loading = null));
  return loading;
}

// ---- Start: the handshake, then the notes.

async function start() {
  let result;
  try {
    result = await request("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "helpers", version: VERSION },
      appCapabilities: {},
    });
  } catch (error) {
    state.loading = false;
    render();
    note("status", `The host did not start Helpers: ${error.message}.`, "warn");
    return;
  }
  notify("ui/notifications/initialized", {});
  const apps = result?.hostCapabilities?.experimental?.["aioe/apps"] ?? {};
  state.branches = Array.isArray(apps.branches) ? apps.branches : [];
  applyContext(result?.hostContext ?? {});
  await loadAll();
}

render();
start();
