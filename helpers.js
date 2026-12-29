// Helpers' reading and writing, as DATA.md lays it out: the suggestion notes in `helpers/suggestions/`, the record of
// each helper's last run in `helpers/runs/`, and the "Don't ask about" note. Every reader is lenient: it never throws,
// and what it can't read is left out. Which waiting suggestions show, in what order, and what the page says when there
// are none are decided here too, as are History, the notes Snooze and Dismiss write, and the messages Send, Put it back
// and "Work through it with me" pass to the chat beside the app. No host protocol and no screen here, so Node can test
// it (test/helpers.test.js).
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
  const CHATS_PATH = "helpers/chats";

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

  /**
   * The chats Helpers started itself, to file answers in, by session ID, as its note keeps them: Helpers sends only to
   * one of these, never to a helper's run chat, whose persona may not write where the answers go.
   */
  const CHATS_NOTE_HEAD = [
    "---",
    'title: "Helpers\' chats"',
    "---",
    "# Helpers' chats",
    "",
    "The chats Helpers started to file your answers in, oldest first. Helpers sends to the newest of them that is still open, and starts a new one when none is. Helpers keeps this note: you needn't change it.",
    "",
  ].join("\n");
  /** How many of its chats Helpers remembers: the newest. */
  const CHATS_KEPT = 20;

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

  /**
   * Tracks fenced code blocks line by line: `fenced(line)` says whether the line opens, closes or is inside one, so a
   * heading in a fence (a note's old text under `## Changes`, say) isn't taken for one of the note's own.
   */
  function fenceTracker() {
    let open = null;
    return (line) => {
      const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (open) {
        if (fence && fence[1][0] === open[0] && fence[1].length >= open.length && fence[2].trim() === "") open = null;
        return true;
      }
      if (fence) {
        open = fence[1];
        return true;
      }
      return false;
    };
  }

  /**
   * The body's `## ` sections, by heading in lower case, each its text trimmed; the first of a heading counts. Lines in
   * a fenced block are never headings.
   */
  function sections(body) {
    const found = {};
    let heading = null;
    let lines = [];
    const fenced = fenceTracker();
    const close = () => {
      if (heading !== null && !(heading in found)) found[heading] = lines.join("\n").trim();
    };
    for (const line of String(body).split(/\r?\n/)) {
      if (fenced(line)) {
        if (heading !== null) lines.push(line);
        continue;
      }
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

  /**
   * A `## Changes` section's changed notes, in order, as DATA.md lays them out: a `### ` heading naming the note's path
   * in backticks, then `Before:` and `After:`, each followed by a fenced block. Each is `{ path, before, after }`, the
   * text inside its fence; `before` is null for a new note. A heading with no `After:` block is still listed, `after`
   * null, so no changed note is left out.
   */
  function changesFrom(text) {
    const changes = [];
    let current = null;
    let label = null;
    let block = null;
    let fence = null;
    for (const line of String(text ?? "").split(/\r?\n/)) {
      if (block !== null) {
        const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
        if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
          if (current && label) current[label] = block.join("\n");
          block = null;
          label = null;
        } else block.push(line);
        continue;
      }
      const head = /^###\s+(.*?)\s*$/.exec(line);
      if (head) {
        current = { path: head[1].replace(/^`(.*)`$/, "$1").trim(), before: null, after: null };
        changes.push(current);
        label = null;
        continue;
      }
      const said = /^\s*\**(before|after)\**\s*:\s*\**\s*$/i.exec(line);
      if (said) {
        label = said[1].toLowerCase();
        continue;
      }
      const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        fence = open[1];
        block = [];
      }
    }
    return changes.filter((change) => change.path !== "");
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

  /** The day `n` days after `day` (before it, for a negative `n`). */
  function addDays(day, n) {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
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
      // After it is answered, dismissed or put back: DATA.md's "After it is answered".
      answer: (body["answer"] ?? "").trim(),
      answeredAt: instant(f.answered),
      dismissedAt: instant(f.dismissed),
      changes: changesFrom(body["changes"]),
      couldntChange: listItems(body["couldn't change"] ?? body["couldnt change"]),
      putBackAt: instant(f["put-back"]),
      putBack: listItems(body["put back"]),
      couldntPutBack: listItems(body["couldn't put back"] ?? body["couldnt put back"]),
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

  /**
   * History: what was suggested and decided, newest first: every suggestion answered or dismissed, by when it was
   * (`answered` or `dismissed`, else when it was made).
   */
  function historyShown(suggestions) {
    const when = (s) => (s.state === "answered" ? s.answeredAt : s.dismissedAt) ?? s.made ?? 0;
    return suggestions
      .filter((s) => s && (s.state === "answered" || s.state === "dismissed"))
      .sort((a, b) => when(b) - when(a) || a.question.localeCompare(b.question));
  }

  // ---- Changing a note.

  /** A front-matter value as written: plain when YAML reads it back as the same text, else in JSON's double quotes. */
  function yamlValue(value) {
    const text = String(value);
    return /^[\w./+-][\w ./:+-]*$/.test(text) && !/:\s|\s$|^(true|false|null|yes|no|on|off|~)$/i.test(text) ? text : JSON.stringify(text);
  }

  /**
   * The note with these front-matter fields set (a `null` value takes the field out), every other line kept as it was:
   * a field there already is changed where it is, its `- item` lines with it; a new one goes at the end. A note with no
   * front matter is given one.
   */
  function setFields(content, fields) {
    const text = typeof content === "string" ? content : "";
    const match = FRONT.exec(text);
    const lines = match ? match[1].split(/\r?\n/) : [];
    const rest = match ? text.slice(match[0].length) : text;
    const out = [];
    const done = new Set();
    for (let i = 0; i < lines.length; i++) {
      const pair = /^([\w-]+):/.exec(lines[i]);
      if (!pair || !Object.hasOwn(fields, pair[1])) {
        out.push(lines[i]);
        continue;
      }
      // Its block list's lines, or a value's further lines, go with it.
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) i++;
      if (!done.has(pair[1]) && fields[pair[1]] !== null) out.push(`${pair[1]}: ${yamlValue(fields[pair[1]])}`);
      done.add(pair[1]);
    }
    for (const [key, value] of Object.entries(fields)) if (!done.has(key) && value !== null) out.push(`${key}: ${yamlValue(value)}`);
    return `---\n${out.join("\n")}\n---\n${rest}`;
  }

  /** How long Snooze puts a suggestion off, in days. */
  const SNOOZE_DAYS = 7;

  /** A suggestion's note snoozed on `day`: hidden for a week, and waiting again from the day after it. */
  function snoozed(content, day) {
    return setFields(content, { state: "snoozed", until: addDays(day, SNOOZE_DAYS) });
  }

  /** A suggestion's note dismissed at `now`: never asked again. */
  function dismissed(content, now = new Date()) {
    return setFields(content, { state: "dismissed", until: null, dismissed: now.toISOString().replace(/\.\d{3}Z$/, "Z") });
  }

  /**
   * The topic Dismiss offers to add to the "Don't ask about" list, for the user to change before it is added: the
   * question, without its question mark.
   */
  function topicFrom(question) {
    return tidy(question).replace(/[?？]+$/, "").trim();
  }

  /** A topic as one list line's text: one line, its spaces tidied, no leading dash. */
  function topicLine(topic) {
    return tidy(topic).replace(/^[-*]\s+/, "");
  }

  /** The "Don't ask about" note with `topic` added at its end, as a list item; the empty note when there was none. */
  function withTopic(content, topic) {
    const text = typeof content === "string" && content.trim() !== "" ? content : DONT_ASK_NOTE;
    return `${text.replace(/\s*$/, "")}\n${/\n\s*[-*]\s/.test(text) ? "" : "\n"}- ${topicLine(topic)}\n`;
  }

  // ---- What Helpers says to the chat beside it.

  /** The skill a chat of Helpers files answers with, and where the user adds it from. */
  const SKILL = "brain-check";
  const SKILL_FOLDER = "examples/library/skills/brain-check/";

  const NO_SKILL = `Use your ${SKILL} skill. If you don't have it, say so first, and tell me to add it to my AIOE library from the Helpers app's \`examples/library/\` (copy the folder \`${SKILL_FOLDER}\` into \`skills/\` in my library); then carry on as below all the same.`;

  /** Indents every line after the first, so a many-line answer stays inside its list item. */
  const indented = (text, by) => String(text).trim().split(/\r?\n/).join(`\n${by}`);

  /**
   * The message Send passes to the chat beside Helpers: every answer waiting on the page, `[{ path, question, answer }]`.
   * The answers are the user's approval, so the agent updates the notes with no second question, changes only what they
   * call for, and records on each suggestion's note what it changed, before and after, or what it couldn't, and why.
   */
  function answersMessage(answers) {
    const one = answers.length === 1;
    const listed = answers.map(({ path, question, answer }, i) => `${i + 1}. "${tidy(question)}" (\`${path}\`)\n   My answer: ${indented(answer, "   ")}`);
    return [
      `${one ? "My answer" : "My answers"} to Helpers' ${one ? "question" : "questions"}, to file in my brain. ${NO_SKILL}`,
      `${one ? "This answer is" : "These answers are"} my approval: update the notes now, without asking me again. Change only what ${one ? "the answer calls" : "each answer calls"} for, and nothing else.`,
      listed.join("\n\n"),
      [
        `Then, on each suggestion's note named above, as Helpers' DATA.md says:`,
        "",
        "- Set `state: answered` and `answered` to the time now. Add `## Answer` with my answer as I gave it, and `## Changes` with each note you changed: its path, and its text before and after. Leave none out: I see them in Helpers' History.",
        "- If you can't change a note an answer calls for, such as because this chat can't write there, leave that suggestion's `state: waiting`. Add `## Answer` with my answer, and under `## Couldn't change` the note's path and why. You can always write in `helpers`, as a chat of the Helpers app.",
        "- If an answer needs no note changed, mark it answered all the same, with no `## Changes`.",
        "- A write your brain holds for review (`staged`) or declines isn't a change: put that note under `## Couldn't change`, saying so, and not under `## Changes`.",
      ].join("\n"),
    ].join("\n\n");
  }

  /**
   * The message Put it back passes to the chat beside Helpers, for an answered suggestion: write each changed note's
   * text before back, but only over the text after, never over a change made since; and record on the suggestion's
   * note what was put back and what wasn't, and why.
   */
  function putBackMessage(suggestion) {
    const paths = suggestion.changes.map((change) => `- \`${change.path}\`${change.before === null ? " (it was new)" : ""}`);
    return [
      `Put back what my answer to "${tidy(suggestion.question)}" changed, from Helpers' History. ${NO_SKILL}`,
      "Putting it back is my approval: do it now, without asking me again.",
      `Each note's text before and after is under \`## Changes\` on the suggestion's note, \`${suggestion.path}\`. For each of these notes:\n\n${paths.join("\n")}`,
      [
        "- If the note still holds exactly its text after, write its text before back over it.",
        "- If it has changed since, don't write over it: leave it as it is.",
        "- If it was new (it has no text before), leave it: don't remove it.",
      ].join("\n"),
      "Then, on the suggestion's note, as Helpers' DATA.md says: set `put-back` to the time now, list under `## Put back` each note you put back, its path in backticks, and under `## Couldn't put back` each one you didn't, its path in backticks and why, such as that it has changed since, or that your brain held the write for review or declined it. Keep `state: answered`.",
    ].join("\n\n");
  }

  /**
   * The message "Work through it with me" passes to the chat beside Helpers: work with the user, in that chat, with the
   * `brain-check` skill, one question at a time, for as long as they like, on `topic` when they named one (such as "my
   * van"), else on what the helper picks. Helpers can't see the chat's persona or its skills, so the agent checks both:
   * without the skill it says so and where to add it from, and stops; unable to write in the user's notes, it says so
   * before asking anything.
   */
  function workThroughMessage(topic) {
    const about = tidy(topic);
    return [
      `Work through Brain Check's questions with me, here in this chat, from Helpers. Use your ${SKILL} skill, with me. If you don't have it, say so, and tell me to add it to my AIOE library from the Helpers app's \`examples/library/\` (copy the folder \`${SKILL_FOLDER}\` into \`skills/\` in my library), and stop there: don't start without it.`,
      about
        ? `Ask about this first: "${about}". Stay on it until you have nothing useful left to ask about it, then tell me, and ask whether I'd like to go on to something else.`
        : "I haven't named a topic: you choose, the most useful first.",
      [
        "- Before you ask anything, look at which branches your `brain_write` tool says you can write. If you can't write in my notes outside `helpers`, tell me so first: my answers can then be kept only on Helpers' suggestion notes, not put in the notes they are about, and a persona that can write there would file them.",
        "- Ask one question at a time, and wait for my answer before the next. There is no daily limit here: carry on for as long as I like.",
        "- My answer is my approval: update the notes it settles straight away, without asking me again, and tell me what you changed.",
        "- When an answer settles a waiting suggestion, mark it answered on its note, as Helpers' DATA.md says: `state: answered`, `answered`, `## Answer` and `## Changes`, each note's text before and after, or `## Couldn't change` for a note you couldn't change, and why.",
        "- When you have no useful questions left, say so plainly. Don't ask for the sake of it.",
      ].join("\n"),
    ].join("\n\n");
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

  /** The session IDs on Helpers' chats note, oldest first; none for no note. */
  function chatsFrom(content) {
    return typeof content === "string" ? listItems(parseNote(content).body) : [];
  }

  /** Helpers' chats note with `chat` added as the newest, once, keeping the newest CHATS_KEPT. */
  function withChat(content, chat) {
    const ids = [...chatsFrom(content).filter((id) => id !== chat), chat].slice(-CHATS_KEPT);
    return `${CHATS_NOTE_HEAD}\n${ids.map((id) => `- \`${id}\``).join("\n")}\n`;
  }

  /**
   * The chat Helpers should send to, from the chats `aioe/chats.list` gives and the IDs on its note: the newest of its
   * own that is open, or null to start one.
   */
  function filingChat(chats, ids) {
    const own = new Set(ids);
    const open = (Array.isArray(chats) ? chats : []).filter((chat) => chat && own.has(chat.id) && chat.status === "open");
    open.sort((a, b) => String(b.lastActiveAt ?? "").localeCompare(String(a.lastActiveAt ?? "")));
    return open[0]?.id ?? null;
  }

  const api = {
    BRANCH,
    SUGGESTIONS_PATH,
    RUNS_PATH,
    DONT_ASK_PATH,
    DONT_ASK_NOTE,
    CHATS_PATH,
    CHATS_KEPT,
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
    historyShown,
    changesFrom,
    addDays,
    setFields,
    SNOOZE_DAYS,
    snoozed,
    dismissed,
    topicFrom,
    topicLine,
    withTopic,
    answersMessage,
    putBackMessage,
    workThroughMessage,
    runFrom,
    lastRan,
    emptyWords,
    foundWords,
    helpersShown,
    dontAskFrom,
    chatsFrom,
    withChat,
    filingChat,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Helpers = api;
})(typeof window === "undefined" ? globalThis : window);
