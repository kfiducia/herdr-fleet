// Fleet's board: what is working or waiting on you, waiting first. Pure: no Herdr imports, so Node tests it.

export const MODES = ["cards", "list", "next"];
export const MODE_LABEL = { cards: "Cards", list: "List", next: "One at a time" };
export const nextMode = (mode) => MODES[(MODES.indexOf(mode) + 1) % MODES.length] ?? MODES[0];

// Unknown sits right under Needs you: a session that reports no status may be waiting on you, and nothing else would say so.
export const GROUPS = [
  { id: "blocked", label: "Needs you" },
  { id: "unknown", label: "Status unknown" },
  { id: "done", label: "Finished" },
  { id: "working", label: "Working" },
  // Parked stays on the board, last: set aside is not gone. It leaves Parked when it works, waits on you or takes a turn.
  { id: "parked", label: "Parked" },
];
const RANK = Object.fromEntries(GROUPS.map((g, i) => [g.id, i]));
export const SLOTS = 9;

import { SETTLED_LABEL, SNOOZE_LABEL, cleanTitle, parkedNow } from "./term-labels.js";
export { SETTLED_LABEL, SNOOZE_LABEL };
export const NAME_LABEL = "fleet.name";

// Claude Code puts ✳ (resting) or a braille spinner (working) before its title: a terminal titled so is Claude, whatever Herdr knows.
const CLAUDE_TITLE = /^[✳⠀-⣿]\s*/u;
export const looksLikeClaude = (title) => CLAUDE_TITLE.test(String(title ?? ""));

export const machineOf = (address) => (String(address).includes("/") ? String(address).split("/")[0] : "");

// Parked (settled by hand or snoozed): the board's last group until it works or waits on you again, as in the sidebar.
export const parked = parkedNow;

// A session with no status of its own takes the one its screen shows, and says it was not reported.
export const withScreenState = (list, screens) => list.map((a) => {
  if (a.status) return a;
  const seen = screenState(screens.get(a.address));
  // Its status time is from before it went quiet: the board times it from when it saw this state.
  return seen ? { ...a, status: seen, unreported: true, changed: null } : a;
});

export const groupOf = (status) => (status === "blocked" || status === "done" || status === "working" ? status : status ? null : "unknown");

// Terminals Herdr does not list as agents but that may be one: live, in a pane. The board reads their screens to tell.
export function unlisted(agents, terms, panes) {
  const listed = new Set((agents ?? []).map((a) => a.address));
  const shown = new Set((panes ?? []).map((p) => p.terminal).filter(Boolean));
  return (terms ?? []).filter((k) => !listed.has(k.address) && k.state === "live" && !k.status && shown.has(k.address)).map((k) => k.address);
}

// Every live agent worth a look: Herdr's agents with a pane, and terminals with no status that are Claude by their title or
// (`claude`, addresses whose screen read as Claude Code's) by their screen.
export function candidates(agents, terms, panes, claude = new Set()) {
  const byTerm = new Map((terms ?? []).map((k) => [k.address, k]));
  const listed = new Set((agents ?? []).map((a) => a.address));
  const paneOf = new Map((panes ?? []).filter((p) => p.terminal).map((p) => [p.terminal, p]));
  const fromAgents = (agents ?? []).filter((a) => a.pane).map((a) => {
    const k = byTerm.get(a.address);
    return { address: a.address, pane: a.pane, status: a.status ?? null, labels: k?.labels ?? {}, turn: k?.turn ?? 0, live: !k || k.state === "live",
      name: k?.labels?.[NAME_LABEL] || a.name || cleanTitle(a.title) || a.program?.name || a.address, program: a.program ?? null,
      place: a.space_name ?? "", tab: a.tab_name ?? "", changed: a.ask?.at || (k?.status_ms ?? null), ask: a.ask ?? null };
  });
  const quiet = (terms ?? []).filter((k) => !listed.has(k.address) && k.state === "live" && !k.status && (looksLikeClaude(k.title) || claude.has(k.address)) && paneOf.has(k.address))
    .map((k) => ({ address: k.address, pane: paneOf.get(k.address).pane, status: null, labels: k.labels ?? {}, turn: k.turn ?? 0, live: true,
      name: k.labels?.[NAME_LABEL] || cleanTitle(k.title) || k.address, program: null, place: "", tab: "", changed: k.status_ms ?? null }));
  return [...fromAgents, ...quiet].filter((a) => a.live);
}

// The board's rows in order: by group, then the longest waiting first. `since` keeps when each row entered its group, so a row
// keeps its place while it stays there; the returned `since` is the next call's.
export function boardRows(list, since = {}, now = Date.now()) {
  const rows = list.map((a) => ({ ...a, group: parked(a.labels, a.status, a.turn, now) ? "parked" : groupOf(a.status) }))
    .filter((a) => a.group);
  const next = Object.fromEntries(rows.map((a) => {
    const was = since[a.address];
    return [a.address, was && was.group === a.group ? was : { group: a.group, at: a.changed ?? now }];
  }));
  const sorted = rows.map((a) => ({ ...a, at: next[a.address].at }))
    .toSorted((x, y) => RANK[x.group] - RANK[y.group] || x.at - y.at || x.address.localeCompare(y.address));
  return { rows: sorted.map((a, i) => ({ ...a, slot: i < SLOTS ? i + 1 : null })), since: next };
}

export const grouped = (rows) => GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.id) })).filter((g) => g.rows.length);

export function age(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "<1m";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// ---- Reading Claude Code's screen ----

const RULE = /^[\s─━]{20,}$/;
// The prompt box's top rule; Claude writes the session's name into it ("──── Yak PR backlog ─").
const TOP_RULE = /^\s*─{3,}(?: .+ ─+)?\s*$/;
const DASHED = /^\s*[╌┄]{10,}\s*$/;
const NOISE = /^\s*(Esc to cancel|settings\.json to update hooks|\(ctrl\+[a-z] to|⎿\s+Tip:)/;
const tidy = (line) => line.replace(/^\s*│ ?/, "").trimEnd();

const linesOf = (text) => String(text ?? "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd());

// The screen without Claude Code's own furniture: the prompt box and the status lines under it.
function body(lines) {
  const prompt = lines.findLastIndex((l, i) => i > 0 && /^❯/.test(l.trim()) && TOP_RULE.test(lines[i - 1]));
  const above = prompt > 0 ? lines.slice(0, prompt - 1) : lines;
  // A tip under the spinner wraps onto indented lines, and the context meter sits right-aligned below it: neither is what it said.
  const tip = above.findLastIndex((l) => /^\s*⎿\s+Tip:/.test(l));
  const kept = tip >= 0 && above.slice(tip + 1).every((l) => !l.trim() || /^\s{3,}/.test(l)) ? above.slice(0, tip) : above;
  return kept.filter((l) => !/^\s*\d+% until auto-compact\s*$/.test(l));
}

// A choice Claude is waiting on: from the rule above it down to its options, without the hints.
export function question(text) {
  const lines = linesOf(text);
  const ask = lines.findLastIndex((l) => /^\s*(❯\s*)?1\.\s/.test(l));
  if (ask < 0) return null;
  const top = lines.slice(0, ask).findLastIndex((l) => RULE.test(l) && !/[A-Za-z]/.test(l));
  const end = lines.findIndex((l, i) => i > ask && (NOISE.test(l) || RULE.test(l) || /─ .+ ─$/.test(l)));
  const block = lines.slice(top + 1, end < 0 ? undefined : end).filter((l) => !DASHED.test(l) && !NOISE.test(l)).map(tidy);
  const trimmed = block.slice(block.findIndex((l) => l.trim()));
  return trimmed.length ? trimmed : null;
}

// ---- Answering a choice from the board ----

const OPTION = /^\s*(❯\s*)?(\d)\.\s+(.+?)\s*$/;
// Options that open a text box rather than answer: a key alone can't finish them.
const NEEDS_TYPING = /^(Type something|Chat about this)\b/i;
// A form a single key can't answer: several questions behind a Submit tab, or checkboxes.
const MULTI = /(←|→).*Submit|Submit.*(←|→)|✔ Submit|^\s*(❯\s*)?\d\.\s*\[[ x✔✓]\]/;
// A guard hook asked for this one on purpose: the board answers it only by a click on what it shows.
const GUARDED = /\bHook \S+ requires confirmation\b/;
// A permission prompt: only its plain Yes is a default the hotkey may give.
const PERMISSION = /\bDo you want to /;

// The choice Claude waits on, as the keys that answer it: each option's number and label, which one is the
// default (the one marked Recommended, else a permission prompt's plain Yes), where the cursor is, and `key`, the
// question in words, so a press can check it still answers the same question. Null when no single key answers it.
export function choices(text) {
  const q = question(text);
  if (!q || q.some((l) => MULTI.test(l))) return null;
  const opts = q.map((l) => OPTION.exec(l)).filter(Boolean).map((m) => ({ n: Number(m[2]), label: m[3], at: Boolean(m[1]) }));
  // A menu has its cursor on one option; numbered prose with none is not one. On a text box, a digit would be typed.
  const at = opts.find((o) => o.at);
  if (!at || NEEDS_TYPING.test(at.label)) return null;
  // Wrapped to the pane's width, a sentence can span lines: look for these in the whole question.
  const all = q.join(" ").replace(/\s+/g, " "), permission = PERMISSION.test(all);
  const options = opts.filter((o) => !NEEDS_TYPING.test(o.label)).map((o) => ({ n: o.n, label: o.label.replace(/\s*\(Recommended\)\s*$/i, ""), recommended: /\(Recommended\)\s*$/i.test(o.label) }));
  if (!options.length) return null;
  const marked = options.find((o) => o.recommended);
  // Only a permission prompt's bare Yes is a default: "Yes, clear context…" and a question's Yes are not.
  const pick = marked ? marked.n : permission && options[0].n === 1 && /^Yes$/.test(options[0].label) ? 1 : null;
  const key = q.map((l) => l.replace(/^\s*❯\s*/, "").trim()).filter(Boolean).join("\n");
  return { options, pick, cursor: at.n, guarded: GUARDED.test(all), permission, key };
}

// The hotkey's answer is held back until the card it answers has been on screen this long, so a card that
// just popped up in front can't take a press meant for the one before it.
export const SETTLE_MS = 800;

// Whether a row waits on you (its answers come from its screen) and its screen hasn't been asked for since it began to.
// `readFor`: address → the `at` its screen was last asked for under. Matched, never compared: `at` can come from another Mac's clock.
export const unreadWaiting = (rows, readFor) => rows.some((r) => (r.group === "blocked" || r.group === "unknown") && readFor.get(r.address) !== r.at);
// A gap between draws longer than this means the board was off screen (hidden, or the window was): start over.
export const SEEN_GAP_MS = 2500;

// The front card as last drawn: `key` names it and its question, `since` when it first showed so, `last` its latest draw.
export const seen = (was, key, now) => (was && was.key === key && now - was.last <= SEEN_GAP_MS ? { key, since: was.since, last: now } : { key, since: now, last: now });

// Whether the hotkey may answer the front card now: the same card and question, drawn without a gap for SETTLE_MS.
export const settled = (front, key, now) => Boolean(front && key && front.key === key && now - front.last <= SEEN_GAP_MS && now - front.since >= SETTLE_MS);

// The recap Claude writes when it stops ("※ recap: …"), as one paragraph.
export function recap(text) {
  const lines = body(linesOf(text));
  const at = lines.findLastIndex((l) => /^\s*※ recap:/.test(l));
  if (at < 0) return null;
  const end = lines.findIndex((l, i) => i > at && !l.trim());
  return lines.slice(at, end < 0 ? undefined : end).map((l) => l.trim()).join(" ").replace(/^※ recap:\s*/, "").replace(/\s*\(disable recaps in \/config\)$/, "") || null;
}

// What it is on now: its last step (⏺ a tool or a message) and its spinner line.
export function doing(text) {
  const lines = body(linesOf(text));
  const step = lines.findLast((l) => /^⏺\s/.test(l));
  const spin = lines.findLast((l) => /^[✻✽✶✳✢✺·*]\s+\S.*…/.test(l.trim()));
  return { step: step ? step.replace(/^⏺\s+/, "").trim() : null, spin: spin ? spin.trim() : null };
}

const hasPrompt = (lines) => lines.some((l, i) => i > 0 && /^❯/.test(l.trim()) && TOP_RULE.test(lines[i - 1]));

// Claude Code's screen: its prompt box, a choice it waits on, or its recap.
export function isClaudeScreen(text) {
  const lines = linesOf(text);
  return hasPrompt(lines) || lines.some((l) => /^\s*❯\s*1\.\s/.test(l) || /^\s*※ recap:/.test(l));
}

// The state a screen shows, for a session that reports none: a choice waits on you, a running spinner ("✶ Thinking… (3m · …)") works,
// a recap or "Worked for 3m" has finished. Null when it can't tell.
export function screenState(text) {
  if (!text) return null;
  if (question(text)) return "blocked";
  const lines = body(linesOf(text)).filter((l) => l.trim());
  const last = lines.findLastIndex((l) => /^\s*\S\s+\S.*(…\s*\(|\bfor \d)/.test(l) || /^\s*※ recap:/.test(l));
  if (last < 0) return null;
  return /…\s*\(/.test(lines[last]) ? "working" : "done";
}

// The last lines of what it said, without the prompt box, tips or blank lines.
export function tail(text, n = 6) {
  return body(linesOf(text)).filter((l) => l.trim() && !NOISE.test(l) && !DASHED.test(l) && !RULE.test(l)).slice(-n).map((l) => l.replace(/^ {2}/, ""));
}

// The one sentence a row says, from the screen when it was read.
export function sentence(row, screen) {
  if (row.ask) return row.ask.text;
  if (!screen) return { blocked: "Waiting for you", unknown: "No status reported", done: "Finished", working: "Working" }[row.group];
  if (row.group === "blocked" || row.group === "unknown") {
    const q = question(screen);
    if (q) return q.filter((l) => !/^\s*(❯\s*)?\d\.\s/.test(l) && !/Do you want to proceed\?/.test(l)).slice(0, 2).map((l) => l.trim()).join(" · ");
  }
  if (row.group === "working") { const d = doing(screen); return d.step ?? d.spin ?? "Working"; }
  return recap(screen) ?? tail(screen, 1)[0] ?? "Finished";
}

// What a card shows under its name: the question when there is one, else the recap, else the last lines.
export function excerpt(row, screen, n) {
  if (row.ask) return [row.ask.text];
  if (!screen) return [];
  const q = row.group === "blocked" || row.group === "unknown" ? question(screen) : null;
  if (q) return q.slice(0, n);
  if (row.group === "working") { const d = doing(screen); return [d.step, d.spin].filter(Boolean); }
  const r = recap(screen);
  return r ? [r] : tail(screen, n);
}
