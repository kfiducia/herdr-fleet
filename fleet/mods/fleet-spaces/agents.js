import { paths } from "./platform-paths.js";
import { folderWord } from "./folder-word.js";
// Added by José Gutiérrez (minimalistic): agents nested under their space. Pure drawing helpers; the
// fold state lives in main.js.
import { div } from "gpui-kit";
import { run, openOverlay } from "herdr";
import { NAME_LABEL } from "./marks.js";
import { tellsSomething } from "./pure.js";
import { parseProcesses, etimeMs } from "./procs.js";
import { oneLine } from "./since-left-model.js";
import { G, GLIDE, H, R, DIALOG, SIDEBAR, sidebarSides } from "./ui.js";
import { mark, MARK_SIZES } from "./ui-mark.js";
import { sessionRow } from "./session-row.js";
import { blockedKind } from "./ask.js";

export { NAME_LABEL };


// Native GPUI motion, no per-frame script; fold and pill share the pace so they move together.
export const FOLD_MS = GLIDE.duration + 40; // rows stay drawn this long after a fold, so the close is seen

// Drawn before the rows so they sit on top, where a row's ground is: the gutter less the row's own padding from each side seen.
const GROUND = SIDEBAR.gutter - G.sm;
export function pill(id, y, h, color) {
  return sidebarSides(div().id(id).absolute(), GROUND, ["left", "right"]).top(y).h(h).rounded(R.control).bg(color)
    .transition("top", GLIDE).transition("height", GLIDE);
}

// The height the session row draws: lists sum these to place the pill.
// `more.oneLine`: a narrow sidebar keeps the first line only. A second line only when there is something to say.
// Fleet: `cache`, a cache about to run out (cache-expiry.js), takes the second line as a file shared does.
const twoLines = (more) => !more.oneLine && Boolean(more.activity || more.shared || more.cache);
export const sessionHeight = (more = {}) => (twoLines(more) ? H.two : H.line);

// Asleep is one more status: its own section, after the awake ones.
const RANK = { blocked: 4, done: 3, working: 2, limited: 1.5, idle: 1, asleep: 0.5 };

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

// Fleet's per-terminal data lives as herdr-core labels: survives restarts, shared by every mod.
export const PIN_LABEL = "fleet.pin";
// Values: unread "1", thread a title; settled and snooze are in term-labels.js.
import { SETTLED_LABEL, SNOOZE_LABEL, PARK_LABEL, CLOSABLE_LABEL, CLOSABLE_TEXT, closableNow } from "./term-labels.js";
export { SETTLED_LABEL, SNOOZE_LABEL, PARK_LABEL, CLOSABLE_LABEL };
export const UNREAD_LABEL = "fleet.unread";
export const THREAD_LABEL = "fleet.thread";

// `seq` is Herdr's "changed more recently" counter.
export const ORDERS = {
  updated: "Last update",
  attention: "Needs you first",
  type: "By kind",
  screen: "As on screen",
  custom: "Your order (drag)",
};
export const DEFAULT_ORDER = "updated";
const KIND = (a) => (a.program?.agent || a.app ? 0 : a.program?.shell ? 1 : 2);
const kindName = (a) => (a.app || a.program?.name || "").toLowerCase();

// `list` arrives in screen order; its index is the stable tiebreak.
export function orderSessions(list, mode, custom = []) {
  const by = (cmp) => list.map((a, i) => [a, i]).toSorted((x, y) => cmp(x[0], y[0]) || x[1] - y[1]).map(([a]) => a);
  const fresh = (x, y) => (y.seq ?? 0) - (x.seq ?? 0);
  const rest = mode === "attention" ? by((x, y) => (RANK[y.status] ?? 0) - (RANK[x.status] ?? 0) || fresh(x, y))
    : mode === "type" ? by((x, y) => KIND(x) - KIND(y) || kindName(x).localeCompare(kindName(y)) || fresh(x, y))
    : mode === "screen" ? list
    : mode === "custom" ? by((x, y) => { const i = custom.indexOf(x.address), j = custom.indexOf(y.address); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j) || fresh(x, y); })
    : by(fresh);
  const pinned = rest.filter((a) => a.pin != null).toSorted((x, y) => x.pin - y.pin);
  return [...pinned, ...rest.filter((a) => a.pin == null)];
}

export function moved(order, address, target, side) {
  const out = order.filter((x) => x !== address);
  const at = out.indexOf(target);
  return out.toSpliced(side === "after" ? at + 1 : at, 0, address);
}

export function renameTerminal(terminal, shown, thread = false) {
  openOverlay({ mod: "fleet-prompt", kind: "dialog", width: DIALOG.prompt, props: {
    title: thread ? "Rename thread" : "Rename terminal", value: shown ?? "",
    hint: thread ? "Empty: the title its agent gives it" : "Empty: the name the program gives it",
    label: { terminal, key: thread ? THREAD_LABEL : NAME_LABEL } } });
}

export function agentLabel(a) {
  if (a.name) return a.name;
  const live = liveTitle(a);
  if (live) return live;
  // A terminal that isn't an agent says nothing about itself: name it by what runs in it and where, "zsh · ~".
  // A program in a tab you named keeps that name (a shell is named by its folder, as before).
  const namedTab = a.tab_name && !/^\d+$/.test(a.tab_name) && !a.program?.shell;
  const terminal = !a.program?.agent && !a.status && !namedTab ? terminalName(a) : null;
  if (terminal) return terminal;
  return /^\d+$/.test(a.tab_name ?? "") ? a.program?.name || a.tab_name : a.tab_name || a.program?.name || a.address;
}

const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "tcsh", "csh", "nu", "pwsh", "powershell", "cmd"]);
// A program's word from its path or login form: "/bin/zsh" and "-zsh" are zsh.
const word = (path) => (typeof path === "string" && path.trim() ? paths.basename(path.trim()).replace(/^-/, "").replace(/\.exe$/i, "") : null);

// What runs in a terminal and where, from the pane and the core's record of it (`fg`: what runs in front,
// `argv`: how it started, `coreCwd`): "zsh · herdr-fleet", or the command while one runs, "npm test · herdr-fleet".
export function terminalName(a) {
  // How it started (argv) names a shell; any other pane's own program is the truth about what runs now.
  const own = (a.program?.name || "").trim() || null;
  const shell = a.program?.shell ? word(a.argv?.[0]) || own : own || word(a.argv?.[0]);
  const fgArgv = Array.isArray(a.fg?.argv) ? a.fg.argv : [];
  const front = word(a.fg?.name) || word(fgArgv[0]);
  const running = front && !SHELLS.has(front) && front !== shell
    ? [front, ...fgArgv.slice(1, 2).filter((x) => typeof x === "string" && !x.startsWith("-") && !x.includes("/"))].join(" ")
    : null;
  const where = folderWord(a.fg?.cwd || a.cwd || a.coreCwd);
  return [running || shell, where].filter(Boolean).join(" \u00b7 ") || null;
}

// A title that is just a path, a user@host prompt or the program's name tells nothing.
export function liveTitle(a) {
  // Dots, or the terminal's own address (what a remote pane's title falls back to), say nothing either.
  const raw = (a.title ?? "").trim();
  if (/^\.+$/.test(raw) || (a.address && (raw === a.address || raw === a.address.split("/").at(-1)))) return null;
  const live = clean(a.title);
  return tellsSomething(live, (a.title ?? "").trim(), a.program) ? live : null;
}

export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Done and idle are one phase: viewing turns done into idle, but it still finished when it did.
const phase = (s) => (s === "done" || s === "idle" ? "rest" : s);

// An agent seen for the first time takes its tab's times, not now, rather than show a made-up "<1m".
export function track(since, list, now, tabOf = () => null) {
  const changed = list.flatMap((a) => {
    if (!a.status) return [];
    const s = phase(a.status), was = since[a.address];
    if (was?.s === s) return [];
    const tab = was ? null : tabOf(a.tab);
    const at = was ? now : (s === "working" ? tab?.working_since : tab?.changed_at) ?? null;
    return [[a.address, { s, at }]];
  });
  const listed = new Set(list.map((a) => a.address));
  const gone = new Set(Object.entries(since).filter(([k, v]) => !(listed.has(k) || (v?.at && now - v.at < 30 * 86400000))).map(([k]) => k));
  if (!changed.length && !gone.size) return null;
  const next = { ...since, ...Object.fromEntries(changed) };
  return gone.size ? Object.fromEntries(Object.entries(next).filter(([k]) => !gone.has(k))) : next;
}

// Idle too: a finished agent you have looked at still says how long it has been quiet, so a stale one shows at a glance.
export function elapsed(a, since, now) {
  if (!["working", "blocked", "done", "idle"].includes(a.status)) return null;
  const at = since?.[a.address]?.at;
  return at == null ? null : duration(Math.max(0, now - at));
}

// Fleet: an agent finished and quiet this long greys out, so the ones you have been working with stand out.
export const STALE_MS = 3 * 3600000;
// Settings' choices for it (pieces.js `sidebar.stale`); never is 0, which greys nothing.
export const STALE_AFTER = { "1h": 3600000, "3h": STALE_MS, "8h": 8 * 3600000, "1d": 86400000, never: 0 };
// Only one you have seen (idle): a done one you have not looked at is news, however old. Never the one you are
// looking at, an unread or parked one (parking has its own look), or a sub-agent (it follows its parent).
// The stamp must be the rest phase: for a moment after a long run ends it is still the run's start.
export function staleOf(a, since, now, after = STALE_MS) {
  if (!after || a.status !== "idle" || a.focused || a.sub || a.parkedHere || isUnread(a.labels) || (a.labels && isParked(a, now))) return false;
  const was = since?.[a.address];
  return was?.s === "rest" && was.at != null && now - was.at >= after;
}

// `msg` is OSC 7501: Claude Code sends the step it is on while it works, its last words when it finishes.
export const said = (a) => oneLine(a.msg);

// `now` (ms): a session session-close parked says it's safe to close, not its last message.
export function activityOf(a, now = Date.now()) {
  if (closableNow(a.labels, a.status, a.turn, now)) return CLOSABLE_TEXT;
  const msg = said(a);
  if (msg) return msg;
  if (a.status === "working" || a.status === "blocked") {
    // The title only when it says more than the name: "fury" under "Fury" says nothing.
    const live = a.name ? liveTitle(a) : null;
    const same = (x, y) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") === y.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    return live && !same(live, a.name) ? live : null;
  }
  return null;
}

// The record's `status_ms` is not the step's time, so steps are stamped here when `msg` changes.
export function trackSteps(steps, list, now) {
  const live = list.filter((a) => a.status);
  const listed = new Set(live.map((a) => a.address));
  const changed = live.flatMap((a) => {
    const msg = said(a), was = steps[a.address];
    return was && was.msg === msg ? [] : [[a.address, { msg, at: now }]];
  });
  const gone = Object.keys(steps).some((k) => !listed.has(k));
  if (!changed.length && !gone) return null;
  const next = { ...steps, ...Object.fromEntries(changed) };
  return gone ? Object.fromEntries(Object.entries(next).filter(([k]) => listed.has(k))) : next;
}

export const LONG_STEP = 3 * 60000, STUCK = 15 * 60000;
export function stepOf(a, steps, now) {
  if (a.status !== "working") return null;
  const s = steps?.[a.address];
  if (!s?.msg || s.at == null) return null;
  const ms = now - s.at;
  return ms >= LONG_STEP ? { time: duration(ms), stuck: ms >= STUCK } : null;
}

// With `fg` false, `pid` is the terminal's shell and the agent is its one child.
// `table`: procs.js parseProcesses' index, read once for every terminal (the text itself is read on the spot).
const HELPER = /\bmcp\b|^caffeinate\b/i;
export function tasksOf(table, pid, fg = true) {
  const { byParent } = typeof table === "string" ? parseProcesses(table) : table;
  const kid = fg ? null : byParent.get(pid)?.[0];
  if (!fg && !kid) return [];
  return (byParent.get(fg ? pid : kid.pid) ?? []).filter((r) => !HELPER.test(r.command))
    .map((r) => ({ pid: r.pid, ms: etimeMs(r.etime), command: unwrap(r.command) }));
}

// Claude Code runs each command as `zsh -c … eval '<command>' …`; this recovers what was typed.
export function unwrap(command) {
  const ev = command.match(/\beval '((?:[^']|'\\'')*)'/);
  const inner = ev ? ev[1].replace(/'\\''/g, "'") : command.replace(/^(?:\/\S*\/)?(?:zsh|bash|sh)\s+-l?c\s+/, "");
  return inner.replace(/\s+/g, " ").trim();
}

// Never done: a sub-agent reports to its parent, and the parent's done is the news.
export const subStatus = (s) => (s === "error" ? "blocked" : s === "done" ? "idle" : ["working", "blocked", "idle"].includes(s) ? s : null);

export function nest(rows, all = []) {
  const listed = new Set(rows.map((a) => a.address));
  const sub = (k) => ({ address: k.address, pane: null, tab: null, sub: true, status: subStatus(k.status),
    program: k.program, title: k.name || k.template || k.program?.name || k.address, name: k.labels?.[NAME_LABEL] || undefined, seq: 0 });
  const pairs = [
    ...rows.filter((a) => a.parent).map((a) => [a.parent, a]),
    ...all.filter((k) => k.parent && k.state === "live" && !listed.has(k.address)).map((k) => [k.parent, sub(k)]),
  ];
  const children = new Map([...Map.groupBy(pairs, ([p]) => p)].map(([p, list]) => [p, list.map(([, k]) => k)]));
  // `path` cuts parent loops; should an address still show twice, only its first place stays.
  const tree = (a, lines, lead, path, first = false) => {
    const kids = (children.get(a.address) ?? []).filter((k) => !path.has(k.address));
    const below = new Set([...path, a.address]);
    return [{ a, lines, first }, ...kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return tree(k, [...lead, last ? "└" : "├"], [...lead, last ? "" : "│"], below, i === 0);
    })];
  };
  const placed = rows.filter((a) => !(a.parent && listed.has(a.parent))).flatMap((a) => tree(a, [], [], new Set()));
  const first = new Map(placed.map((x, i) => [x.a.address, i]).toReversed());
  return placed.filter((x, i) => first.get(x.a.address) === i);
}

// `held`: a done agent you are looking at stays in Done until you leave it, rather than drop away under you.
export const SECTIONS = [
  { id: "blocked", label: "Needs you" },
  { id: "working", label: "Working" },
  { id: "limited", label: "Limited" },
  { id: "done", label: "Done" },
  { id: "idle", label: "Idle" },
  { id: "asleep", label: "Asleep" },
  { id: "other", label: "Terminals" },
  { id: "parked", label: "Parked" },
];
// Fleet: `now` puts parked agents (see isParked) in Parked, whatever their status.
export function bySection(entries, since = {}, held = null, order = "latest", now = Date.now()) {
  // A row and the sub-agents under it are one block; lines before the first row belong to none.
  const starts = entries.flatMap((e, i) => (e.lines.length ? [] : [i]));
  const blocks = starts.map((i, k) => entries.slice(i, starts[k + 1] ?? entries.length));
  const rankOf = (a) => (a.address === held && a.status === "idle" ? RANK.done : RANK[a.status] ?? 0);
  const at = (a) => since[a.address]?.at ?? 0;
  const sectionOf = (b) => {
    if (!b[0].a.asleep && isParked(b[0].a, now)) return "parked";
    const top = Math.max(...b.map((e) => rankOf(e.a)));
    return top ? Object.keys(RANK).find((k) => RANK[k] === top) : "other";
  };
  const ids = blocks.map(sectionOf);
  const cmp = order === "longest" ? (x, y) => (at(x[0].a) || Infinity) - (at(y[0].a) || Infinity)
    : order === "project" ? (x, y) => String(x[0].a.space_name ?? "").localeCompare(String(y[0].a.space_name ?? "")) || at(y[0].a) - at(x[0].a)
    : (x, y) => at(y[0].a) - at(x[0].a);
  return SECTIONS.map((s) => ({ ...s, blocks: blocks.filter((_, i) => ids[i] === s.id).toSorted((x, y) => cmp(x, y) || (y[0].a.seq ?? 0) - (x[0].a.seq ?? 0)) }))
    .filter((s) => s.blocks.length).map((s) => ({ id: s.id, label: s.label, entries: s.blocks.flat() }));
}

export const settledOf = (labels) => {
  const [at, turn] = String(labels?.[SETTLED_LABEL] ?? "").split(":").map(Number);
  return at ? { at, turn: turn || 0 } : null;
};
export const snoozedUntil = (labels) => Number(labels?.[SNOOZE_LABEL]) || 0;
export const isUnread = (labels) => labels?.[UNREAD_LABEL] === "1";
const busy = (a) => a.status === "working" || a.status === "blocked";
export const backFromSettled = (a) => { const s = settledOf(a.labels); return Boolean(s) && (busy(a) || (a.turn ?? 0) > s.turn); };
export const woke = (a, now) => { const u = snoozedUntil(a.labels); return u > 0 && u <= now; };

export function shelfOf(a, now) {
  if (a.pin != null) return "pinned";
  if (snoozedUntil(a.labels) > now && a.status !== "blocked") return "snoozed";
  if (settledOf(a.labels) && !backFromSettled(a)) return "settled";
  return "active";
}

// Fleet: parked is out of view until it works, waits on you or runs a turn: settled (by hand or after idling) or snoozed.
export const isParked = (a, now) => { const s = shelfOf(a, now); return s === "settled" || s === "snoozed"; };

// Fleet: an agent left idle or done this long parks itself. One at work, waiting on you, pinned, focused or
// snoozed never does. `k` is its terminal (labels, status_ms: when its status last changed).
export const AUTO_PARK = { "4h": { label: "After 4 hours idle", ms: 4 * 3600000 }, "1d": { label: "After a day idle", ms: 86400000 }, never: { label: "Never", ms: 0 } };
// Fleet: parking is asked for (/park, Park), never assumed: off unless chosen.
export const AUTO_PARK_DEFAULT = "never";
export function autoParkDue(a, k, now, after) {
  if (!after || a.pinned || a.pin != null || a.focused || a.sub) return false;
  if (a.status !== "idle" && a.status !== "done") return false;
  const labels = k?.labels ?? {};
  if (settledOf(labels) || snoozedUntil(labels) > now) return false;
  return Number(k?.status_ms) > 0 && now - Number(k.status_ms) >= after;
}

export const THREAD_ORDERS = { said: "Your last message", started: "When it started" };
export const STATUS_ORDERS = { latest: "Latest change first", longest: "Longest in its state", project: "Project" };

export function threadSections(rows, { order = "said", group = false, now = Date.now(), since = {} } = {}) {
  const key = (r) => (order === "started" ? r.th?.began : r.th?.said ?? r.th?.at) ?? since[r.a.address]?.at ?? 0;
  const by = (f) => (x, y) => f(y) - f(x) || (y.a.seq ?? 0) - (x.a.seq ?? 0);
  const shelves = rows.map((r) => shelfOf(r.a, now));
  const on = (name) => rows.filter((_, i) => shelves[i] === name);
  const pinned = on("pinned").toSorted((x, y) => x.a.pin - y.a.pin);
  const active = on("active").toSorted((x, y) => Number(woke(y.a, now)) - Number(woke(x.a, now)) || by(key)(x, y));
  const snoozed = on("snoozed").toSorted((x, y) => snoozedUntil(x.a.labels) - snoozedUntil(y.a.labels));
  const settled = on("settled").toSorted(by((r) => settledOf(r.a.labels)?.at ?? 0));
  const projects = () => [...new Set(active.map((r) => r.a.space))].map((space) => ({ id: `project-${space}`, project: space, rows: active.filter((r) => r.a.space === space) }));
  return [
    ...(pinned.length ? [{ id: "pinned", label: "Pinned", rows: pinned }] : []),
    ...(group ? projects() : active.length ? [{ id: "active", label: null, rows: active }] : []),
    ...(snoozed.length ? [{ id: "snoozed", label: "Snoozed", rows: snoozed, folds: true }] : []),
    ...(settled.length ? [{ id: "settled", label: "Parked", rows: settled, folds: true }] : []),
  ];
}

export function snoozePresets(now) {
  const d = new Date(now);
  const at = (days, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, 0, 0, 0).getTime();
  const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5).replace(/^0/, "");
  const toMonday = ((8 - d.getDay()) % 7) || 7;
  const out = [
    { id: "1h", label: "In 1 hour", until: now + 3600000 },
    { id: "3h", label: "In 3 hours", until: now + 3 * 3600000 },
    ...(at(0, 18) > now + 3600000 ? [{ id: "evening", label: "This evening", until: at(0, 18) }] : []),
    { id: "tomorrow", label: "Tomorrow", until: at(1, 9) },
    { id: "monday", label: "Monday", until: at(toMonday, 9) },
  ];
  const day = (ms) => `${new Date(ms).toDateString().slice(0, 3)} ${hhmm(ms)}`;
  return out.map((p) => ({ ...p, when: p.id === "tomorrow" || p.id === "monday" ? day(p.until) : hhmm(p.until) }));
}

// With no status, a blank of the same width so the rows line up.
export function statusMark(c, status) {
  return mark(c, { status, size: "lg" }) ?? div().size(MARK_SIZES.lg).flex_none();
}

// Herdr's agents() lists only programs that report a status; this adds every other terminal.
export function withTerminals(list, ps, ss) {
  const known = new Set(list.map((a) => a.pane));
  const where = Object.fromEntries(ss.flatMap((s) => (s.tabs ?? []).map((tb, i) => [tb.id, { space: s.id, space_name: s.name, tab_index: i, tab_name: tb.name }])));
  const rest = ps.filter((p) => p.terminal && !known.has(p.pane) && where[p.tab])
    .map((p) => ({ address: p.terminal, pane: p.pane, tab: p.tab, ...where[p.tab], status: null, app: null, program: p.program, title: p.title, cwd: p.cwd, seq: 0, focused: p.focused }));
  return rest.length ? [...list, ...rest] : list;
}

export const mostUrgent = (list) => list.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);

const GUIDE_KIND = { "├": "tee", "└": "end", "│": "pass" };
// The program's own art, or the terminal's icon for a terminal or an unknown program.
export const programOf = (a) => (a.program?.icon ? { icon: a.program.icon, tint: a.program.tint } : "terminal");
const TASK_TIP = 90;
const tasksTip = (tasks) => tasks.map((x) => `${x.command.length > TASK_TIP ? `${x.command.slice(0, TASK_TIP - 1)}\u2026` : x.command} \u00b7 ${x.time}`).join("\n");

// A sub-agent's tree lines (├ └ │), one per depth below `base`, as the row's guides.
const guidesOf = (base, lines) => (lines.length ? [...Array.from({ length: base }, () => null), ...lines.map((l) => GUIDE_KIND[l] ?? null)] : []);

// A percentage only while it works and its program says one.
export const progressOf = (a) => (a.status === "working" && Number.isFinite(a.progress) ? `${Math.round(Math.min(100, Math.max(0, a.progress)))}%` : null);

// The pull request the pane's header found (fleet.digest), never read for this: its number, in the colour of its checks.
// The header reads it again only once the agent stops, so while it works the colour may be from before a push: none then.
const CHECK_TONE = { failing: "blocked", running: "working", passing: "done" };
export function prBadge(digest, working = false) {
  const pr = digest?.pr;
  return pr?.number ? { text: `#${pr.number}`, tone: working ? null : CHECK_TONE[pr.checks] ?? null, tip: pr.checks ? `Its pull request, checks ${pr.checks}` : "Its pull request" } : null;
}

// What the session row shows: `base` is the depth of a top-level row in this list, each sub-agent one deeper.
export function sessionProps(a, base, row, more = {}) {
  const lines = more.lines ?? [];
  const two = twoLines(more);
  const tasks = a.status === "working" ? [] : more.tasks ?? [];
  return {
    program: programOf(a),
    name: more.label ?? agentLabel(a),
    // Parked in any list (Projects, Status): violet, by the same rule the board and pane header use.
    status: a.dozing ? "asleep" : a.parkedHere || (a.labels && isParked(a, Date.now())) ? "parked" : a.status,
    ...(more.glow ? { glow: more.glow } : {}),
    activity: two ? more.activity : null,
    step: two ? more.step ?? null : null,
    time: more.time ?? null,
    place: more.directory ?? null,
    placeTip: more.wordTip ?? null,
    depth: base + lines.length,
    guides: guidesOf(base, lines),
    // The list's pill is the focused row's ground, and it glides there.
    current: Boolean(a.focused),
    ground: false,
    pinned: a.pin != null,
    pinnable: Boolean(row?.pin),
    menu: Boolean(row?.menu),
    commands: tasks.length,
    commandsTip: tasks.length ? tasksTip(tasks) : null,
    tools: (row?.actions ?? []).map((x) => ({ icon: x.icon, label: x.tip })),
    ...(row?.close ? { close: { onClick: row.close, armed: Boolean(row.closeArmed), verb: row.closeVerb ?? "close" } } : {}),
    refresh: Boolean(more.refresh),
    drop: row?.drag?.target ?? null,
    hover: Boolean(row?.hovered),
    selected: Boolean(row?.kbd),
    dimmed: Boolean(more.quiet || a.dozing),
    kind: blockedKind(a),
    progress: progressOf(a),
    pr: more.pr ?? null,
    ...(more.hint ? { hint: more.hint } : {}),
    ...(row?.failure ? { failure: row.failure } : {}),
    // Files two agents changed come first: losing work outweighs a dearer next message.
    ...(two && (more.shared || more.cache) ? { warning: more.shared ?? more.cache } : {}),
    ...(!two && (more.shared || more.cache) ? { place: (more.shared ?? more.cache).text, placeTip: (more.shared ?? more.cache).tip } : {}),
  };
}

// What the app does with it: each tool by name, the click, the drag, a double-click to rename and the right-click menu.
export function sessionHandlers(a, row, more = {}) {
  const drag = row?.drag;
  return {
    on: {
      ...(row?.pin ? { pin: (cx) => row.pin(cx) } : {}),
      ...(row?.menu ? { ellipsis: (cx) => row.menu(cx) } : {}),
      ...(more.refresh ? { "refresh-cw": more.refresh } : {}),
      ...(row?.undo ? { Undo: row.undo } : {}),
      ...Object.fromEntries((row?.actions ?? []).map((x) => [x.icon, x.act])),
    },
    onClick: () => (a.pane ? run("pane.focus", { pane: a.pane }) : run("terminal.peek", { terminal: a.address })),
    onHover: row?.hover,
    onPress: (e) => (e.click_count === 2 ? renameTerminal(a.address, more.label ?? agentLabel(a)) : drag?.down()),
    onRelease: drag ? (_e, cx) => drag.up(cx) : undefined,
    onMenu: row?.menu ? (_e, cx) => { cx.stop_propagation(); row.menu(cx); } : undefined,
  };
}

export const agentSession = (a, base, c, row, more = {}) => sessionRow(sessionProps(a, base, row, more))(`space-agent-${a.address}`, c, sessionHandlers(a, row, more));
