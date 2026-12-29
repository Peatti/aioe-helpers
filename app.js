// Helpers: the home for the AIOE's helpers, which look after it and suggest what could be better. Three pages: the
// Suggestions waiting on the user, most useful first, to answer, snooze or dismiss; History, what was decided, with
// each changed note's old and new text and Put it back; and the Helpers, each with what it does and its last run. The
// notes are in the `helpers` branch, laid out as DATA.md says; helpers.js reads them, and writes the messages to the
// chat. The first time it is opened it writes the empty "Don't ask about" note, so the brain holds the `helpers` branch
// before a helper's first run.
// It speaks the host protocol of the apps spec 0.7: ui/initialize first, ui/notifications/initialized once answered,
// then aioe/brain.*. Snooze and Dismiss write the suggestion's note itself. Each suggestion's Send, and Put it back, go
// through a chat beside the app (`post`, ui/message), whose agent changes the notes, as the app can write only in
// `helpers`; and the app is told the chat's events (`events`), reading its notes again as the agent works, and taking a
// failed or stopped turn as the answer not filed. "Work through it with me", on the Suggestions page and beside Brain
// Check, asks that chat to work with the user, one question at a time, with the brain-check skill; the page keeps up as
// it goes. With `chats`, that chat is always one Helpers started itself, as its chats note lists them, never a helper's
// run chat, whose persona may not write where the answers go: Helpers puts its newest open one beside it, or none, so
// the host starts one with the persona picked in the chat column. A Send while that chat's turn runs waits for the turn.

const VERSION = "0.4.0";
const {
  BRANCH,
  SUGGESTIONS_PATH,
  RUNS_PATH,
  DONT_ASK_PATH,
  DONT_ASK_NOTE,
  CHATS_PATH,
  chatsFrom,
  withChat,
  filingChat,
  today,
  dayWords,
  helperOf,
  kindWords,
  suggestionFrom,
  comingUp,
  shownSuggestions,
  historyShown,
  snoozed,
  dismissed,
  topicFrom,
  topicLine,
  withTopic,
  answersMessage,
  putBackMessage,
  workThroughMessage,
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

/** A failed call: its JSON-RPC error, with the brain's or host's code from `data` when there is one. */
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
  if (message.method === "aioe/notifications/chat-shown") state.chat = typeof message.params?.chat === "string" ? message.params.chat : null;
  if (message.method === "aioe/notifications/chat-event") chatEvent(message.params?.event);
  if (message.method === "aioe/notifications/chats-changed" && state.queue.size) void pump();
});

// ---- State.

const state = {
  context: { timeZone: undefined, locale: undefined },
  /** The branches the host lets Helpers write now. */
  branches: [],
  /** Which chat abilities it has now: `events`, `post` and `chats` are the ones it asks for. */
  abilities: { events: false, post: false, chats: false },
  /** The chat beside it, if any, as the last `chat-shown` said. */
  chat: null,
  page: "suggestions",
  /** Until the first load is done; later loads leave the page as it is until they are. */
  loading: true,
  /** Every suggestion note read, as helpers.js gives it, with its `version`; `unread` counts those that couldn't be. */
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
  /** The answers typed on the page, or a ready-made reply tapped, by suggestion path, until their Send. */
  drafts: new Map(),
  /**
   * What has been passed to the chat and not yet recorded, by suggestion path: `{ kind: "answer" | "put-back", answer,
   * chat, version }`, where `version` is the suggestion note's when it went, so the agent's word can be told from it.
   */
  filing: new Map(),
  /** What to say near a suggestion about what the user last did to it, by path: `{ text, kind }`. */
  said: new Map(),
  /** The suggestion whose Dismiss is open, and its "Don't ask about this topic" choice and line. */
  dismissing: null,
  /**
   * Answers whose Send was pressed and that haven't gone to the chat yet, by suggestion path, in the order pressed:
   * `{ path, question, answer, version }`. They go together, in one message, as soon as the chat can take one.
   */
  queue: new Map(),
  /** Whether a message for the queue is on its way; whether the last try found the chat in the middle of a turn. */
  posting: false,
  waitingForTurn: false,
  /**
   * "Work through it with me": the topic typed in its box, by where the box is (`suggestions` or `helpers`), whether
   * its message is on its way, and what to say about the last one, with where it was pressed.
   */
  topics: { suggestions: "", helpers: "" },
  working: false,
  workMessage: null,
  /** Paths with a write of the user's on its way to the brain, so a second tap doesn't send another. */
  busy: new Set(),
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

/**
 * What to say of a write of the user's (`what`, such as "Snoozed"), from the brain's outcome: `null` when it was kept,
 * else words saying it wasn't, or might not be (A9).
 */
function writeWords(outcome, what) {
  if (outcome?.outcome === "created" || outcome?.outcome === "updated") return null;
  const reason = outcome?.reason ? `: ${outcome.reason}` : "";
  if (outcome?.outcome === "staged") return `${what}, but your brain is holding the change for review${reason}. It isn't kept yet.`;
  if (outcome?.outcome === "declined") return `Your brain declined it${reason}, so it isn't ${what.toLowerCase()}.`;
  return `Your brain gave no answer Helpers knows, so it can't say whether it was ${what.toLowerCase()}.`;
}

/** What to say for a message to the chat that the host refused. */
function postProblem(error, what) {
  if (error.code === "busy") return `The chat beside Helpers is in the middle of a turn, so ${what} wasn't sent. It's still here: send it again once the turn is done.`;
  if (error.code === "unavailable") return `Helpers couldn't start a chat to send ${what} to just now. It's still here: try again.`;
  return `Couldn't send ${what} to the chat (${error.code}): ${error.message}. It's still here: try again.`;
}

/** The first outcome of a write's answer, or undefined when it gave none. */
const firstOutcome = (outcomes) => (Array.isArray(outcomes) ? outcomes[0] : undefined);

// ---- The screen.

function note(id, text, kind = "info") {
  const node = $(id);
  node.textContent = text ?? "";
  node.className = `note ${kind}`;
  node.hidden = !text;
}

const PAGES = ["suggestions", "history", "helpers"];

/**
 * Draws every page from the state. The text being typed keeps its focus and place: each field has a `data-key`, and
 * the one focused is focused again after.
 */
function render() {
  const active = document.activeElement;
  const key = active?.dataset?.key;
  const selection = key && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  for (const page of PAGES) {
    $(`${page}-page`).hidden = state.page !== page;
    $(`tab-${page}`).setAttribute("aria-pressed", String(state.page === page));
  }
  const status = state.loading ? "Reading your helpers' notes…" : state.dontAskMessage;
  note("status", status, state.dontAskMessage && !state.loading ? "warn" : "info");
  renderWork();
  renderSuggestions();
  renderHistory();
  renderHelpers();
  if (key) {
    const again = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (again && again !== document.activeElement) {
      again.focus();
      if (selection && typeof again.selectionStart === "number") again.setSelectionRange(...selection);
    }
  }
}

/** The answer waiting for Send on a suggestion: typed or tapped on the page, or else the one its note keeps. */
function draftOf(suggestion) {
  return state.drafts.has(suggestion.path) ? state.drafts.get(suggestion.path) : suggestion.answer;
}

function renderSuggestions() {
  const list = $("suggestions");
  list.replaceChildren();
  $("empty").hidden = true;
  note("send-note", "");
  if (state.loading) return note("suggestions-note", "");
  if (state.suggestionsProblem) return note("suggestions-note", state.suggestionsProblem, "warn");
  const day = today(state.context.timeZone);
  const shown = shownSuggestions(state.suggestions, day);
  note(
    "suggestions-note",
    state.unread ? `${state.unread} suggestion ${state.unread === 1 ? "note" : "notes"} couldn't be read, so ${state.unread === 1 ? "it isn't" : "they aren't"} shown.` : "",
    "warn",
  );
  if (shown.length) note("send-note", sendProblem(), "warn");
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

/** Why Send can't work as it should, when it can't: an ability not granted. */
function sendProblem() {
  if (!state.abilities.post) return "Helpers wasn't granted sending to its chats, so answers can't be sent. You can grant it on the Apps page.";
  if (!state.abilities.chats) {
    return "Helpers wasn't granted managing its chats, so it sends your answers to whichever chat is beside it, which may not be able to change your notes. You can grant it on the Apps page.";
  }
  return "";
}

/** What was said about what the user did to a suggestion, near it. */
function saidAbout(path) {
  const said = state.said.get(path);
  return said ? element("p", { className: `said note ${said.kind}`, role: "status", textContent: said.text }) : null;
}

function suggestionItem(suggestion, day) {
  const helper = helperOf(suggestion.helper);
  const tags = [kindWords(suggestion.helper, suggestion.kind), helper.name].filter(Boolean);
  const head = element("p", { className: "tags" }, ...tags.map((tag) => element("span", { className: "tag", textContent: tag })));
  if (comingUp(suggestion, day)) {
    head.append(element("span", { className: "tag soon", textContent: suggestion.about === day ? "Today" : `Coming up ${dayWords(suggestion.about, where())}` }));
  }
  const item = element("li", { className: `card suggestion kind-${suggestion.kind || "other"}` }, head, element("h2", { className: "question", textContent: suggestion.question }));
  item.dataset.path = suggestion.path;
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
  // The agent's word on an answer it couldn't file in full: the answer stays kept, to send again.
  if (suggestion.couldntChange.length) {
    item.append(
      element(
        "div",
        { className: "couldnt warn-box" },
        element("p", { textContent: "Your answer is kept, but the chat couldn't change everything it called for:" }),
        element("ul", {}, ...suggestion.couldntChange.map((text) => element("li", { textContent: text }))),
      ),
    );
  }
  const said = saidAbout(suggestion.path);
  const queued = state.queue.get(suggestion.path);
  if (queued) {
    const how = state.waitingForTurn && !state.posting ? "Waiting for the chat to finish its turn: " : "Sending: ";
    item.append(element("p", { className: "queued", role: "status" }, element("b", { textContent: how }), queued.answer));
    if (said) item.append(said);
    return item;
  }
  const filing = state.filing.get(suggestion.path);
  if (filing) {
    item.append(element("p", { className: "filing", role: "status" }, element("b", { textContent: "Being filed: " }), filing.answer));
    if (said) item.append(said);
    return item;
  }
  item.append(answerBox(suggestion));
  if (state.dismissing?.path === suggestion.path) item.append(dismissBox(suggestion));
  else item.append(actions(suggestion));
  if (said) item.append(said);
  return item;
}

/** Where the user answers: a ready-made reply to tap, or their own words. */
function answerBox(suggestion) {
  const path = suggestion.path;
  const draft = draftOf(suggestion);
  const box = element("div", { className: "answer" });
  if (suggestion.replies.length) {
    box.append(
      element(
        "div",
        { className: "replies" },
        ...suggestion.replies.map((reply) => {
          const button = element("button", { type: "button", className: "reply", textContent: reply });
          button.setAttribute("aria-pressed", String(draft === reply));
          button.addEventListener("click", () => {
            state.drafts.set(path, reply);
            state.said.delete(path);
            render();
          });
          return button;
        }),
      ),
    );
  }
  const field = element("textarea", { className: "answer-text", rows: 2, value: draft, placeholder: "Your answer" });
  field.dataset.key = `answer:${path}`;
  field.setAttribute("aria-label", `Your answer to: ${suggestion.question}`);
  field.addEventListener("input", () => {
    state.drafts.set(path, field.value);
    const send = field.closest(".suggestion")?.querySelector(".send");
    if (send) send.disabled = !canSend(suggestion);
  });
  box.append(field);
  return box;
}

/** Whether a suggestion's Send can be pressed now: an answer to send, and the chat to send it to. */
function canSend(suggestion) {
  return state.abilities.post && !state.busy.has(suggestion.path) && draftOf(suggestion).trim() !== "";
}

function actions(suggestion) {
  const busy = state.busy.has(suggestion.path);
  const send = element("button", { type: "button", className: "btn send", textContent: "Send", disabled: !canSend(suggestion) });
  send.setAttribute("aria-label", `Send your answer to: ${suggestion.question}`);
  send.addEventListener("click", () => sendAnswer(suggestion));
  const snooze = element("button", { type: "button", className: "btn ghost snooze", textContent: "Snooze a week", disabled: busy });
  snooze.addEventListener("click", () => snoozeIt(suggestion));
  const dismiss = element("button", { type: "button", className: "btn ghost dismiss", textContent: "Dismiss", disabled: busy });
  dismiss.addEventListener("click", () => {
    state.dismissing = { path: suggestion.path, topic: false, line: topicFrom(suggestion.question) };
    render();
  });
  return element("div", { className: "actions" }, send, snooze, dismiss);
}

/** Dismiss, open: never asked again, and "Don't ask about this topic" with its line shown first, to change. */
function dismissBox(suggestion) {
  const choice = state.dismissing;
  const box = element("div", { className: "dismiss-box" }, element("p", { textContent: "Dismiss it, and Helpers won't ask you this again." }));
  const check = element("input", { type: "checkbox", className: "topic-check", checked: choice.topic });
  check.dataset.key = `topic-check:${suggestion.path}`;
  check.addEventListener("change", () => {
    choice.topic = check.checked;
    render();
  });
  box.append(element("label", { className: "check" }, check, " Don't ask about this topic either"));
  if (choice.topic) {
    const line = element("input", { type: "text", className: "topic-line", value: choice.line });
    line.dataset.key = `topic-line:${suggestion.path}`;
    line.setAttribute("aria-label", `The line to add to "Don't ask about"`);
    line.addEventListener("input", () => (choice.line = line.value));
    box.append(element("p", { className: "muted", textContent: `This line goes on your "Don't ask about" list. Change it as you like:` }), line);
  }
  const yes = element("button", { type: "button", className: "btn confirm-dismiss", textContent: "Dismiss" });
  yes.addEventListener("click", () => dismissIt(suggestion, choice.topic ? topicLine(choice.line) : null));
  const no = element("button", { type: "button", className: "btn ghost cancel", textContent: "Cancel" });
  no.addEventListener("click", () => {
    state.dismissing = null;
    render();
  });
  box.append(element("div", { className: "actions" }, yes, no));
  return box;
}

function renderHistory() {
  const list = $("history");
  list.replaceChildren();
  $("history-empty").hidden = true;
  if (state.loading) return note("history-note", "");
  if (state.suggestionsProblem) return note("history-note", state.suggestionsProblem, "warn");
  note("history-note", "");
  const past = historyShown(state.suggestions);
  if (!past.length) {
    $("history-empty").hidden = false;
    return;
  }
  for (const suggestion of past) list.append(historyItem(suggestion));
}

/** A fenced text block of a note's text, before or after. */
function textBlock(label, text) {
  return element("div", { className: `text ${label.toLowerCase()}` }, element("span", { className: "muted", textContent: `${label}:` }), element("pre", {}, element("code", { textContent: text })));
}

function historyItem(suggestion) {
  const answered = suggestion.state === "answered";
  const at = answered ? suggestion.answeredAt : suggestion.dismissedAt;
  const decided = `${answered ? "Answered" : "Dismissed"}${at !== null ? ` ${whenWords(at, new Date(), where())}` : ""}`;
  const head = element("p", { className: "tags" }, element("span", { className: `tag ${suggestion.state}`, textContent: decided }), element("span", { className: "tag", textContent: helperOf(suggestion.helper).name }));
  if (suggestion.putBackAt !== null) head.append(element("span", { className: "tag put-back", textContent: "Put back" }));
  const item = element("li", { className: `card past ${suggestion.state}` }, head, element("h2", { className: "question", textContent: suggestion.question }));
  item.dataset.path = suggestion.path;
  if (suggestion.answer) item.append(element("p", { className: "given" }, element("b", { textContent: "Your answer: " }), suggestion.answer));
  if (suggestion.changes.length) {
    item.append(
      element(
        "ul",
        { className: "changes" },
        ...suggestion.changes.map((change) =>
          element(
            "li",
            { className: "change" },
            element("p", {}, element("code", { textContent: change.path }), change.before === null ? " (new)" : ""),
            ...(change.before === null ? [] : [textBlock("Before", change.before)]),
            ...(change.after === null ? [] : [textBlock("After", change.after)]),
          ),
        ),
      ),
    );
  } else if (answered) item.append(element("p", { className: "muted no-changes", textContent: "No note was changed." }));
  if (suggestion.couldntChange.length) {
    item.append(element("div", { className: "couldnt warn-box" }, element("p", { textContent: "Couldn't change:" }), element("ul", {}, ...suggestion.couldntChange.map((text) => element("li", { textContent: text })))));
  }
  if (suggestion.putBack.length) {
    item.append(element("div", { className: "put-back-list" }, element("p", { textContent: "Put back:" }), element("ul", {}, ...suggestion.putBack.map((text) => element("li", { textContent: text })))));
  }
  if (suggestion.couldntPutBack.length) {
    item.append(
      element("div", { className: "couldnt-put-back warn-box" }, element("p", { textContent: "Couldn't put back:" }), element("ul", {}, ...suggestion.couldntPutBack.map((text) => element("li", { textContent: text })))),
    );
  }
  const filing = state.filing.get(suggestion.path);
  if (filing) item.append(element("p", { className: "filing", role: "status", textContent: "Being put back…" }));
  else if (answered && suggestion.changes.length && suggestion.putBackAt === null) {
    const button = element("button", { type: "button", className: "btn ghost put-back-button", textContent: "Put it back", disabled: !state.abilities.post });
    button.addEventListener("click", () => putItBack(suggestion));
    item.append(element("div", { className: "actions" }, button));
    if (!state.abilities.post) item.append(element("p", { className: "note warn", textContent: "Helpers wasn't granted sending to its chats, so it can't put this back. You can grant it on the Apps page." }));
  }
  const said = saidAbout(suggestion.path);
  if (said) item.append(said);
  return item;
}

/**
 * "Work through it with me", with its optional topic: a box on the Suggestions page, and the same beside Brain Check
 * on the Helpers page (`where`). It says what happened to the last message near the box it was pressed in.
 */
function workBox(where) {
  const box = element("div", { className: "work" });
  box.dataset.where = where;
  const field = element("input", { type: "text", className: "work-topic", value: state.topics[where], placeholder: "A topic, such as my van (optional)" });
  field.dataset.key = `work-topic:${where}`;
  field.setAttribute("aria-label", "A topic to work through (optional)");
  field.addEventListener("input", () => (state.topics[where] = field.value));
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) workThrough(where);
  });
  const button = element("button", { type: "button", className: "btn work-button", textContent: state.working ? "Sending…" : "Work through it with me", disabled: state.working || !state.abilities.post });
  button.addEventListener("click", () => workThrough(where));
  box.append(
    element("p", { className: "work-what", textContent: "Brain Check asks you, in the chat beside Helpers, one question at a time, and updates your notes as you answer, for as long as you like. Name a topic, or leave it empty and it chooses." }),
    element("div", { className: "work-row" }, field, button),
  );
  if (!state.abilities.post) box.append(element("p", { className: "note warn", textContent: "Helpers wasn't granted sending to its chats, so it can't start one. You can grant it on the Apps page." }));
  else if (state.workMessage?.where === where) box.append(element("p", { className: `work-said note ${state.workMessage.kind}`, role: "status", textContent: state.workMessage.text }));
  return box;
}

function renderWork() {
  const place = $("work");
  place.replaceChildren();
  place.hidden = state.loading || !state.branches.includes(BRANCH);
  if (!place.hidden) place.append(workBox("suggestions"));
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
    if (helper.id === "brain-check" && state.branches.includes(BRANCH)) item.append(workBox("helpers"));
    list.append(item);
  }
}

for (const page of PAGES) {
  $(`tab-${page}`).addEventListener("click", () => {
    state.page = page;
    render();
  });
}
$("refresh").addEventListener("click", () => loadAll());

// ---- What the user does.

/**
 * The suggestion's note written as `content`, at the version it was read at, never over a change since (A18). Gives
 * `"kept"`, `"staged"` (held for review), or `null` for not written; what to say of it is said near the suggestion.
 */
async function writeSuggestion(suggestion, content, what) {
  const path = suggestion.path;
  state.busy.add(path);
  state.said.delete(path);
  render();
  let result = null;
  try {
    const { outcomes } = await request("aioe/brain.write", { path, content, intent: "replace", expect: suggestion.version ?? null });
    const outcome = firstOutcome(outcomes);
    const words = writeWords(outcome, what);
    result = words === null ? "kept" : outcome?.outcome === "staged" ? "staged" : null;
    if (words) state.said.set(path, { text: words, kind: "warn" });
  } catch (error) {
    if (error.code === "conflict") state.said.set(path, { text: `This suggestion changed since Helpers read it, so it isn't ${what.toLowerCase()}. Here it is as it is now: try again if you still want to.`, kind: "warn" });
    else state.said.set(path, { text: `Couldn't save it (${error.code}): ${error.message}. It isn't ${what.toLowerCase()}.`, kind: "warn" });
  } finally {
    state.busy.delete(path);
  }
  if (result === "kept") state.drafts.delete(path);
  await loadAll();
  return result;
}

async function snoozeIt(suggestion) {
  if (state.busy.has(suggestion.path)) return;
  await writeSuggestion(suggestion, snoozed(suggestion.content, today(state.context.timeZone)), "Snoozed");
}

async function dismissIt(suggestion, topic) {
  if (state.busy.has(suggestion.path)) return;
  state.dismissing = null;
  const result = await writeSuggestion(suggestion, dismissed(suggestion.content), "Dismissed");
  // Added only once the dismissal is kept, or held for review: the user said yes to both.
  if (topic && result !== null) await addTopic(suggestion.path, topic);
}

/** Adds a line to the "Don't ask about" list, at its version now: read again and added to once more on a conflict. */
async function addTopic(path, topic) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let read;
    try {
      read = await readNote(DONT_ASK_PATH);
    } catch (error) {
      return sayTopic(path, `Couldn't read your "Don't ask about" list (${error.code}), so "${topic}" isn't on it. Add it yourself, or try again.`);
    }
    try {
      const { outcomes } = await request("aioe/brain.write", {
        path: DONT_ASK_PATH,
        content: withTopic(read?.content ?? DONT_ASK_NOTE, topic),
        intent: read ? "replace" : "create",
        expect: read ? read.version : null,
      });
      const outcome = firstOutcome(outcomes);
      if (outcome?.outcome === "created" || outcome?.outcome === "updated") return sayTopic(path, `Added "${topic}" to your "Don't ask about" list.`, "info");
      if (outcome?.outcome === "staged") return sayTopic(path, `Your brain is holding "${topic}" for your "Don't ask about" list for review. It isn't on the list yet.`);
      if (outcome?.outcome === "declined") return sayTopic(path, `Your brain declined adding "${topic}" to your "Don't ask about" list, so it isn't on it.`);
      return sayTopic(path, `Your brain gave no answer Helpers knows about adding "${topic}" to your "Don't ask about" list, so it can't say whether it's there.`);
    } catch (error) {
      if (error.code === "conflict" && attempt === 0) continue;
      return sayTopic(path, `Couldn't add "${topic}" to your "Don't ask about" list (${error.code}): ${error.message}.`);
    }
  }
  return sayTopic(path, `Your "Don't ask about" list kept changing, so "${topic}" isn't on it. Try again.`);
}

function sayTopic(path, text, kind = "warn") {
  const before = state.said.get(path);
  state.said.set(path, { text: before ? `${before.text} ${text}` : text, kind: before?.kind === "warn" ? "warn" : kind });
  render();
}

/**
 * Whether the agent has had its word on what was sent, from the suggestion's note as it is now: an answer once the
 * note is no longer waiting, or the agent wrote it again saying what it couldn't change (the same why as before counts,
 * as it is a new write); a put-back once the note says it was put back, or written again saying what wasn't.
 */
function recorded(filing, s) {
  if (filing.kind === "answer") return s.state !== "waiting" || (s.version !== filing.version && s.couldntChange.length > 0);
  return s.putBackAt !== null || (s.version !== filing.version && s.couldntPutBack.length > 0);
}

/**
 * A suggestion's Send: its answer joins the queue, which goes to Helpers' chat as soon as that chat can take a message,
 * with any other answers pressed meanwhile.
 */
function sendAnswer(suggestion) {
  if (!canSend(suggestion) || state.queue.has(suggestion.path) || state.filing.has(suggestion.path)) return;
  const answer = draftOf(suggestion).trim();
  state.queue.set(suggestion.path, { path: suggestion.path, question: suggestion.question, answer, version: suggestion.version });
  state.drafts.delete(suggestion.path);
  state.said.delete(suggestion.path);
  render();
  void pump();
}

/**
 * Sends every queued answer, in one message, to Helpers' chat. While a turn runs there the answers wait, and go when it
 * ends (`turn_ended`, `turn_failed` or `chats-changed`). Any other refusal hands them back to send again.
 */
async function pump() {
  if (state.posting || !state.queue.size) return;
  state.posting = true;
  const items = [...state.queue.values()];
  render();
  try {
    await placeChat();
    await post(answersMessage(items.map(({ path, question, answer }) => ({ path, question, answer }))));
    state.waitingForTurn = false;
    const refresh = state.abilities.events ? null : { text: "Helpers isn't told what the chat does, so press Refresh to see what it filed.", kind: "info" };
    for (const item of items) {
      state.queue.delete(item.path);
      state.filing.set(item.path, { kind: "answer", answer: item.answer, chat: state.chat, version: item.version });
      if (refresh) state.said.set(item.path, refresh);
    }
    await rememberChat(state.chat);
  } catch (error) {
    if (error.code === "busy") state.waitingForTurn = true;
    else {
      state.waitingForTurn = false;
      for (const item of items) {
        state.queue.delete(item.path);
        state.drafts.set(item.path, item.answer);
        state.said.set(item.path, { text: postProblem(error, "your answer"), kind: "warn" });
      }
    }
  } finally {
    state.posting = false;
  }
  render();
  // Answers pressed while this one was on its way.
  if (!state.waitingForTurn && state.queue.size) void pump();
}

/**
 * With `chats`: puts Helpers' own chat beside it before a message, its newest open one on its chats note, or none, so
 * the host starts one (S20). Never a helper's run chat, or one the user started, whose persona may not write the notes.
 * Without `chats`, the message goes to whichever chat is beside it, as before.
 */
async function placeChat() {
  if (!state.abilities.chats) return;
  const [{ chats }, mine] = await Promise.all([request("aioe/chats.list", {}), readNote(CHATS_PATH).catch(() => null)]);
  const chat = filingChat(chats, chatsFrom(mine?.content));
  if (chat !== state.chat) await request("aioe/chats.show", { chat });
}

/** Adds the chat a message just went to to Helpers' chats note, when it is new there. A failure only loses the reuse. */
async function rememberChat(chat) {
  if (!state.abilities.chats || typeof chat !== "string") return;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const read = await readNote(CHATS_PATH);
      if (chatsFrom(read?.content).includes(chat)) return;
      await request("aioe/brain.write", { path: CHATS_PATH, content: withChat(read?.content, chat), intent: read ? "replace" : "create", expect: read ? read.version : null });
      return;
    } catch (error) {
      if (error.code !== "conflict") return;
    }
  }
}

/** Put it back: an answered suggestion's changes, undone through the chat, never over a change since. */
async function putItBack(suggestion) {
  if (state.filing.has(suggestion.path)) return;
  state.said.delete(suggestion.path);
  state.filing.set(suggestion.path, { kind: "put-back", answer: suggestion.answer, chat: state.chat, version: suggestion.version });
  render();
  try {
    await placeChat();
    await post(putBackMessage(suggestion));
    const filing = state.filing.get(suggestion.path);
    if (filing) filing.chat = state.chat;
    await rememberChat(state.chat);
  } catch (error) {
    state.filing.delete(suggestion.path);
    state.said.set(suggestion.path, { text: postProblem(error, "it"), kind: "warn" });
  }
  render();
}

/**
 * "Work through it with me": one message to the chat beside Helpers, which the host starts when none is there, asking
 * its agent to work through Brain Check's questions with the user, on the topic typed, if any. The page then keeps up
 * through the chat's events, as for Send: an answer it files takes its suggestion off the page, into History.
 */
async function workThrough(where) {
  if (state.working || !state.abilities.post) return;
  state.working = true;
  state.workMessage = null;
  render();
  const topic = state.topics[where].trim();
  try {
    await placeChat();
    await post(workThroughMessage(topic));
    await rememberChat(state.chat);
    state.topics[where] = "";
    const keepUp = state.abilities.events ? "This page keeps up as it updates your notes." : "Helpers isn't told what the chat does, so press Refresh to see what it filed.";
    state.workMessage = { where, kind: "info", text: `Sent to the chat beside Helpers${topic ? `, about "${topic}"` : ""}. Brain Check asks you there, one question at a time. ${keepUp}` };
  } catch (error) {
    state.workMessage = { where, kind: "warn", text: postProblem(error, "it") };
  } finally {
    state.working = false;
  }
  render();
}

/** A message to the chat beside Helpers; with `chats`, naming it, so it never lands in another (S24). */
async function post(text) {
  const named = state.abilities.chats && typeof state.chat === "string" ? { _meta: { "aioe/chat": state.chat } } : {};
  await request("ui/message", { role: "user", content: [{ type: "text", text }], ...named });
}

// ---- The chat beside it: its events keep the page up to date.

/**
 * One of the chat's events. A tool call that finishes, or a turn's end, may have changed the notes: read them again.
 * A turn that failed or was stopped ends what was being filed in that chat unrecorded, the answers kept to send again.
 */
function chatEvent(event) {
  if (!event || typeof event !== "object") return;
  if (event.kind === "tool_call" && (event.status === "completed" || event.status === "failed")) return void loadAll();
  if (event.kind === "turn_failed" || (event.kind === "turn_ended" && event.stopReason === "cancelled")) {
    const why = event.kind === "turn_failed" ? "The chat's turn failed" : "The chat was stopped";
    for (const [path, filing] of state.filing) {
      if (filing.chat !== null && filing.chat !== state.chat) continue;
      state.filing.delete(path);
      if (filing.kind === "answer") {
        state.drafts.set(path, filing.answer);
        state.said.set(path, { text: `${why} before your answer was filed. It's still here: send it again.`, kind: "warn" });
      } else state.said.set(path, { text: `${why} before this was put back. Nothing was recorded: try again.`, kind: "warn" });
    }
    void pump();
    return void loadAll();
  }
  if (event.kind === "turn_ended") {
    void pump();
    // The turn is over: an answer whose note says what couldn't be changed has had the agent's word, even when it
    // wrote the same why as before, which leaves the note as it was.
    void loadAll().then(() => {
      for (const [path, filing] of state.filing) {
        const s = state.suggestions.find((each) => each.path === path);
        if (filing.kind === "answer" && (filing.chat === null || filing.chat === state.chat) && s?.couldntChange.length) state.filing.delete(path);
      }
      render();
    });
  }
}

/**
 * What was being filed that the notes now record: an answer once its suggestion is answered, or the agent wrote why it
 * couldn't change a note; a put-back once the note says it was put back, or why not.
 */
function settleFiling() {
  for (const [path, filing] of state.filing) {
    const s = state.suggestions.find((each) => each.path === path);
    if (!s) continue;
    if (recorded(filing, s)) state.filing.delete(path);
  }
}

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

/** Reads a note, giving `{ content, version }`, or null when there is none. Throws any other failure. */
async function readNote(path) {
  try {
    const { note: read } = await request("aioe/brain.read", { path });
    return { content: typeof read?.content === "string" ? read.content : "", version: typeof read?.version === "string" ? read.version : null };
  } catch (error) {
    if (error.code === "not_found") return null;
    throw error;
  }
}

/**
 * Every note one level under `path`, read with `from`, each with the `version` and `content` it was read at:
 * `{ items, unread }`. No folder there is no notes. Throws a failed list.
 */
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
        const note = await readNote(entry.path);
        const read = from(entry.path, note?.content ?? null);
        if (!read) unread++;
        else Object.assign(read, { version: note.version, content: note.content });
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
  let read;
  try {
    read = await readNote(DONT_ASK_PATH);
  } catch {
    return; // Unreadable just now: the suggestions can't be read either, and say why. Tried again on the next load.
  }
  if (read !== null) {
    state.dontAskMessage = null;
    return;
  }
  if (state.dontAskWritten) return;
  try {
    const { outcomes } = await request("aioe/brain.write", { path: DONT_ASK_PATH, content: DONT_ASK_NOTE, intent: "create", expect: null });
    state.dontAskWritten = true;
    state.dontAskMessage = describeOutcome(firstOutcome(outcomes));
  } catch (error) {
    if (error.code === "conflict") return;
    state.dontAskMessage = `Couldn't make the "Don't ask about" note (${error.code}): ${error.message}. Brain Check can't run until your brain has a helpers branch.`;
  }
}

/** Reads every note again. One asked for while one runs runs once more after it, so no change is missed. */
let loading = null;
let again = false;
function loadAll() {
  if (loading) {
    again = true;
    return loading;
  }
  loading = (async () => {
    do {
      again = false;
      await loadOnce();
    } while (again);
  })().finally(() => (loading = null));
  return loading;
}

async function loadOnce() {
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
      settleFiling();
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
  state.abilities = { events: apps.chat?.events === true, post: apps.chat?.post === true, chats: apps.chat?.chats === true };
  applyContext(result?.hostContext ?? {});
  await loadAll();
}

render();
start();
