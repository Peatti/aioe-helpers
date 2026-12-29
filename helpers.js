// Helpers' reading and writing, as DATA.md lays it out: the suggestion notes in `helpers/suggestions/`, the record of
// each helper's last run in `helpers/runs/`, and the "Don't ask about" note. Every reader is lenient: it never throws,
// and what it can't read is left out. Which waiting suggestions show, in what order, and what the page says when there
// are none are decided here too. No host protocol and no screen here, so Node can test it (test/helpers.test.js).
// A classic script, not a module: the app's frame has an origin of its own, and module scripts would need CORS from
// the host.

(function (root) {
  const FRONT = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
  const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const ITEM = /^\s*[-*]\s+(.*?)\s*$/;

  const BRANCH = "helpers";
  const SUGGESTIONS_PATH = "helpers/suggestions";
  const RUNS_PATH = "helpers/runs";
  const DONT_ASK_PATH = "helpers/dont-ask-about";

  /** The states a suggestion can be in. */
  const STATES = ["waiting", "snoozed", "answered", "dismissed"];

  /**
   * The helpers there are, each with what it does. A helper's description lives here, in the app's own code, until a
   * package type for helpers gives it a field of its own. A record or a suggestion from a helper not listed here is
   * still shown, under its id.
   */
  const HELPERS = [
    {
      id: "brain-check",
      name: "Brain Check",
      does:
        "Looks through your brain and your calendar for gaps, stale facts and contradictions about what's going on now, and asks you about the few that would make a difference. It reads everything, writes only here, and never changes a note unasked.",
      kinds: { contradiction: "Contradiction", stale: "Maybe out of date", gap: "Gap" },
    },
  ];

  /** The "Don't ask about" note as the app writes it the first time it is opened: empty, for the user to fill. */
  const DONT_ASK_NOTE = [
    "---",
    'title: "Don\'t ask about"',
    "---",
    "# Don't ask about",
    "",
    "Topics no helper asks you about. Put each on a line of its own, starting with a dash, such as `- my old flat`. Take one out to be asked about it again. Only you add to this list: a helper never does.",
    "",
  ].join("\n");

  // ---- Notes in general.

  /** A front-matter scalar with its quotes taken off: JSON-style for double quotes, YAML-style for single. */
  function unquote(value) {
    const text = value.trim();
    if (/^".*"$/.test(text)) {
      try {
        return JSON.parse(text);
      } catch {
        return text.slice(1, -1);
      }
    }
    if (/^'.*'$/.test(text)) return text.slice(1, -1).replace(/''/g, "'");
    return text;
  }

  /** A flow list, `[a, "b, c"]`, as strings; commas inside quotes kept. */
  function flowList(value) {
    const inner = value.trim().slice(1, -1);
    const items = [];
    let current = "";
    let quote = null;
    for (let i = 0; i < inner.length; i++) {
      const char = inner[i];
      if (quote) {
        current += char;
        if (char === "\\" && quote === '"' && i + 1 < inner.length) current += inner[++i];
        else if (char === quote) quote = null;
      } else if (char === '"' || char === "'") {
        quote = char;
        current += char;
      } else if (char === ",") {
        items.push(current);
        current = "";
      } else current += char;
    }
    items.push(current);
    return items.map(unquote).filter((item) => item !== "");
  }

  /**
   * A note's front matter and body. Each top-level `key: value` line is a field: a scalar, unquoted, or a list,
   * written `[a, b]` or as `- item` lines under a key with no value. Anything else in the front matter is ignored.
   */
  function parseNote(content) {
    const text = typeof content === "string" ? content : "";
    const match = FRONT.exec(text);
    if (!match) return { fields: {}, body: text, hasFront: false };
    const fields = {};
    let listKey = null;
    for (const line of match[1].split(/\r?\n/)) {
      const pair = /^([\w-]+):(?:\s+(.*?))?\s*$/.exec(line);
      if (pair) {
        const value = pair[2] ?? "";
        listKey = null;
        if (value === "") {
          fields[pair[1]] = [];
          listKey = pair[1];
        } else if (/^\[.*\]$/.test(value)) fields[pair[1]] = flowList(value);
        else fields[pair[1]] = unquote(value);
        continue;
      }
      const item = listKey && ITEM.exec(line);
      if (item && /^\s*-/.test(line)) fields[listKey].push(unquote(item[1]));
      else if (listKey && line.trim() !== "") listKey = null;
    }
    return { fields, body: text.slice(match[0].length), hasFront: true };
  }

  /** The body's `## ` sections, by heading in lower case, each its text trimmed; the first of a heading counts. */
  function sections(body) {
    const found = {};
    let heading = null;
    let lines = [];
    const close = () => {
      if (heading !== null && !(heading in found)) found[heading] = lines.join("\n").trim();
    };
    for (const line of String(body).split(/\r?\n/)) {
      const head = /^##\s+(.*?)\s*#*\s*$/.exec(line);
      if (head) {
        close();
        heading = head[1].toLowerCase();
        lines = [];
      } else if (/^#\s/.test(line)) {
        close();
        heading = null;
      } else if (heading !== null) lines.push(line);
    }
    close();
    return found;
  }

  /** A section's list items, as text. */
  function listItems(text) {
    return String(text ?? "")
      .split(/\r?\n/)
      .map((line) => ITEM.exec(line))
      .filter(Boolean)
      .map((match) => match[1].replace(/^`(.*)`$/, "$1"))
      .filter((item) => item !== "");
  }

  /** Text, its runs of spaces made one, or "" for none. */
  function tidy(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }

  // ---- Days and times.

  /** Whether `text` is a real day, `YYYY-MM-DD`. */
  function isDate(text) {
    const match = DATE.exec(String(text));
    if (!match) return false;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.toISOString().slice(0, 10) === text;
  }

  /** Today's date, `YYYY-MM-DD`, in the time zone given (the browser's when it isn't one). */
  function today(timeZone, now = new Date()) {
    const parts = (zone) =>
      Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map((part) => [part.type, part.value]));
    let p;
    try {
      p = parts(timeZone || undefined);
    } catch {
      p = parts(undefined);
    }
    return `${p.year}-${p.month}-${p.day}`;
  }

  /** A time, ISO 8601 with its offset or `Z`, as milliseconds, or null. A bare day isn't a time. */
  function instant(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }

  /** The day before `day`. */
  function dayBefore(day) {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  }

  /** The hour (0 to 23) of `ms` in the time zone given. */
  function hourIn(ms, timeZone) {
    const options = { hour: "numeric", hourCycle: "h23" };
    try {
      return Number(new Intl.DateTimeFormat("en", { ...options, timeZone: timeZone || undefined }).format(ms));
    } catch {
      return Number(new Intl.DateTimeFormat("en", options).format(ms));
    }
  }

  function formatIn(ms, options, { timeZone, locale } = {}) {
    try {
      return new Intl.DateTimeFormat(locale || undefined, { ...options, timeZone: timeZone || undefined }).format(ms);
    } catch {
      return new Intl.DateTimeFormat("en", options).format(ms);
    }
  }

  /** A time of day, such as "5:02", or "05:02" where the locale writes it so. */
  function clock(ms, where) {
    return formatIn(ms, { hour: "numeric", minute: "2-digit" }, where);
  }

  /** A day, `YYYY-MM-DD`, in words, such as "Sunday 14 March". */
  function dayWords(day, where = {}) {
    const [y, m, d] = day.split("-").map(Number);
    return formatIn(Date.UTC(y, m - 1, d, 12), { weekday: "long", day: "numeric", month: "long" }, { locale: where.locale, timeZone: "UTC" });
  }

  /**
   * When a check was, in words, from now: "this morning at 5:02", "this afternoon at 2:10", "this evening at 9:00",
   * "yesterday at 5:02", or "on Sunday 27 December at 5:02".
   */
  function whenWords(ms, now = new Date(), where = {}) {
    const day = today(where.timeZone, new Date(ms));
    const nowDay = today(where.timeZone, now);
    const at = `at ${clock(ms, where)}`;
    if (day === nowDay) {
      const hour = hourIn(ms, where.timeZone);
      return `${hour < 12 ? "this morning" : hour < 18 ? "this afternoon" : "this evening"} ${at}`;
    }
    if (day === dayBefore(nowDay)) return `yesterday ${at}`;
    return `on ${dayWords(day, where)} ${at}`;
  }

  // ---- Helpers.

  /** The helper with this id: a known one, or one named by its id with nothing said of what it does. */
  function helperOf(id) {
    const known = HELPERS.find((helper) => helper.id === id);
    if (known) return known;
    const name = String(id ?? "")
      .split("-")
      .filter(Boolean)
      .map((word, i) => (i === 0 ? word[0].toUpperCase() + word.slice(1) : word))
      .join(" ");
    return { id, name: name || "A helper", does: null, kinds: {} };
  }

  /** What to call a suggestion's kind. */
  function kindWords(helper, kind) {
    const kinds = helperOf(helper).kinds;
    return (Object.hasOwn(kinds, kind) ? kinds[kind] : null) ?? (kind ? kind[0].toUpperCase() + kind.slice(1) : "");
  }

  /** The last part of a path, without `.md`. */
  function baseName(path) {
    return String(path).split("/").pop().replace(/\.md$/i, "");
  }

  // ---- Suggestions.

  /**
   * A suggestion note, read as DATA.md says, or null when it can't be: no front matter, no question (`title`), no
   * helper, or a state it doesn't know. Parts missing that aren't needed are empty; a `notes` or `replies` list in the
   * front matter or as a section both read.
   */
  function suggestionFrom(path, content) {
    const note = parseNote(content);
    if (!note.hasFront) return null;
    const f = note.fields;
    const question = tidy(f.title);
    const helper = tidy(f.helper);
    const state = tidy(f.state).toLowerCase();
    if (!question || !helper || !STATES.includes(state)) return null;
    const body = sections(note.body);
    const list = (field, heading) => (Array.isArray(f[field]) ? f[field].map(tidy).filter(Boolean) : listItems(body[heading]));
    const day = (value) => (typeof value === "string" && isDate(value.trim()) ? value.trim() : null);
    return {
      path,
      question,
      helper,
      kind: tidy(f.kind).toLowerCase(),
      state,
      until: day(f.until),
      about: day(f.about),
      made: instant(f.made),
      why: tidy(body["why"]),
      better: tidy(body["what would get better"]),
      notes: list("notes", "notes"),
      replies: list("replies", "replies"),
    };
  }

  /** Whether a suggestion waits on the user `day`: waiting, or snoozed and its `until` come (or never set). */
  function isWaiting(suggestion, day) {
    if (suggestion.state === "waiting") return true;
    return suggestion.state === "snoozed" && (suggestion.until === null || suggestion.until <= day);
  }

  /** Whether the day a suggestion is about is still to come (today counts). */
  function comingUp(suggestion, day) {
    return suggestion.about !== null && suggestion.about >= day;
  }

  /**
   * How useful a suggestion is, lower first: contradictions, then stale facts with something coming up, then other
   * stale facts, then gaps, then any other kind.
   */
  function rank(suggestion, day) {
    if (suggestion.kind === "contradiction") return 0;
    if (suggestion.kind === "stale") return comingUp(suggestion, day) ? 1 : 2;
    if (suggestion.kind === "gap") return 3;
    return 4;
  }

  /**
   * The suggestions to show on the Suggestions page, most useful first: those waiting `day` that say what would get
   * better (one that doesn't isn't shown), by rank; within a rank those about a day to come first, soonest first,
   * then the newest made.
   */
  function shownSuggestions(suggestions, day) {
    return suggestions
      .filter((s) => s && isWaiting(s, day) && s.better)
      .sort((a, b) => {
        const byRank = rank(a, day) - rank(b, day);
        if (byRank) return byRank;
        const aUp = comingUp(a, day);
        const bUp = comingUp(b, day);
        if (aUp !== bUp) return aUp ? -1 : 1;
        if (aUp && a.about !== b.about) return a.about < b.about ? -1 : 1;
        return (b.made ?? 0) - (a.made ?? 0) || a.question.localeCompare(b.question);
      });
  }

  // ---- Runs.

  /**
   * A helper's run record, read as DATA.md says, or null when it can't be: no front matter. `ran` is null when it
   * hasn't run, or the time can't be read; `asked` the new suggestions its last run made, or null; `found` what it
   * found, in its own words.
   */
  function runFrom(path, content) {
    const note = parseNote(content);
    if (!note.hasFront) return null;
    const f = note.fields;
    const helper = tidy(f.helper) || baseName(path);
    const asked = /^\d+$/.test(tidy(f.asked)) ? Number(tidy(f.asked)) : null;
    return { path, helper, ran: instant(f.ran), asked, found: tidy(sections(note.body)["found"]) };
  }

  /** The latest time any helper ran, or null when none has. */
  function lastRan(runs) {
    const times = runs.filter((run) => run && run.ran !== null).map((run) => run.ran);
    return times.length ? Math.max(...times) : null;
  }

  /**
   * What the Suggestions page says when none are shown: good news, with when it was checked, once a helper has run;
   * before that, only that none has. Never "all is well" when nothing has looked.
   */
  function emptyWords(runs, now = new Date(), where = {}) {
    const ran = lastRan(runs);
    if (ran === null) return { ran: false, text: "No helper has run yet, so nothing has been checked. Its questions will show here once it has." };
    const when = whenWords(ran, now, where);
    return { ran: true, text: `Checked ${when}. Nothing needs you.` };
  }

  /** What a helper found on its last run, in words, for the Helpers page. */
  function foundWords(run) {
    if (!run || run.ran === null) return "Hasn't run yet.";
    if (run.found) return run.found;
    if (run.asked === 0) return "Nothing that needs you.";
    if (run.asked !== null) return `${run.asked} new ${run.asked === 1 ? "question" : "questions"}.`;
    return "It didn't say what it found.";
  }

  /**
   * Every helper to show on the Helpers page: the known ones first, in order, then any other with a record or a
   * suggestion, each with its record (or null).
   */
  function helpersShown(runs, suggestions = []) {
    const ids = HELPERS.map((h) => h.id);
    for (const id of [...runs.filter(Boolean).map((r) => r.helper), ...suggestions.filter(Boolean).map((s) => s.helper)]) {
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids.map((id) => {
      const mine = runs.filter((run) => run && run.helper === id);
      const latest = mine.reduce((best, run) => (best === null || (run.ran ?? -Infinity) > (best.ran ?? -Infinity) ? run : best), null);
      return { helper: helperOf(id), run: latest };
    });
  }

  // ---- Don't ask about.

  /** The topics on the "Don't ask about" list: its list items, anywhere in the body. */
  function dontAskFrom(content) {
    return listItems(parseNote(content).body);
  }

  const api = {
    BRANCH,
    SUGGESTIONS_PATH,
    RUNS_PATH,
    DONT_ASK_PATH,
    DONT_ASK_NOTE,
    STATES,
    HELPERS,
    parseNote,
    sections,
    isDate,
    today,
    whenWords,
    dayWords,
    helperOf,
    kindWords,
    suggestionFrom,
    isWaiting,
    comingUp,
    shownSuggestions,
    runFrom,
    lastRan,
    emptyWords,
    foundWords,
    helpersShown,
    dontAskFrom,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Helpers = api;
})(typeof window === "undefined" ? globalThis : window);
