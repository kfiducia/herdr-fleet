// What the status bar says, and where a click goes. No host calls.
import { machineTitle, parseOr, oneLine, memoryFree, plural, tellsSomething } from "./pure.js";

export const MEMORY_MS = 60_000;
// A now.json older than three minutes is not a current fact (the guard's own rule).
export const MEMORY_STALE_MS = 3 * 60_000;
export const NEEDS_COMMAND = "fleet-spaces.needs-you.next";
export const MEMORY_COMMAND = "fleet-tabs.memory";
export const STATUS_COMMAND = "fleet-spaces.view-agents";
export const PALETTE_COMMAND = "app.palette";

const clean = (text) => (text ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
const sameName = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function questionOf({ msg, title, name, program } = {}) {
  const said = oneLine(msg);
  if (said) return said;
  if (!name) return null;
  const live = clean(title), raw = String(title ?? "").trim();
  return tellsSomething(live, raw, program) && !sameName(live, name) ? live : null;
}

const waiting = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => row?.status === "blocked" && row.address && row.pane);

const tipLine = (row, question) => [row.name || "Agent", row.project, question].filter(Boolean).join(" · ");

export function waitingItem(rows, questions = {}) {
  const list = waiting(rows);
  if (!list.length) return null;
  const ask = (row) => questions[row.address] || null;
  return {
    name: list[0].name || "Agent",
    question: ask(list[0]),
    more: list.length - 1,
    command: NEEDS_COMMAND,
    tooltip: list.map((row) => tipLine(row, ask(row))).join("\n"),
  };
}

// The Computer item's props, and where its Refresh goes when the computer can't be reached.
export function computerOf(space, layouts, alias = "") {
  const remote = space?.machine ? String(space.machine) : "";
  const name = machineTitle(remote, "", alias);
  const layout = remote ? (layouts ?? []).find((row) => row?.name === remote)?.layout : null;
  if (remote && layout === "unavailable") {
    const words = `Can't reach ${name}`;
    return { name, remote: true, state: "unreachable", detail: words, command: `fleet-spaces.retry-machine:${remote}` };
  }
  return { name, remote: Boolean(remote), state: layout === "loading" ? "pending" : "on", detail: null, command: null };
}

// A stand-in for the sidebar's computer row: only while that row is out of sight, or the computer can't be reached.
export const computerShown = (computer, collapsed) => Boolean(computer) && (collapsed === true || computer.state === "unreachable");

export function workingItem(agents) {
  const count = (Array.isArray(agents) ? agents : []).filter((agent) => agent?.status === "working").length;
  return { count, mark: count > 0 ? "working" : "idle", words: String(count), command: STATUS_COMMAND, tooltip: `${plural(count, "agent", "agents")} working` };
}

// Claude plan limits. The status line writes what Claude Code reports with each answer
// (`rate_limits`: the 5-hour and weekly windows) to this file on every computer it runs on.
export const LIMITS_FILE = [".cache", "claude-limits", "now.json"];
export const LIMITS_MS = 60_000;
// This computer's reading older than this: ask the other computers, at most this often.
export const LIMITS_FRESH_MS = 10 * 60_000;
export const LIMITS_REMOTE_MS = 5 * 60_000;
// Older than this: still shown, but as old.
export const LIMITS_STALE_MS = 60 * 60_000;
const LIMITS_WARN = 75, LIMITS_HIGH = 90;

const windowOf = (raw, now) => {
  const used = Number(raw?.used_percentage), resets = Number(raw?.resets_at);
  if (!Number.isFinite(used)) return null;
  // resets_at is in seconds. A window that reset since the reading starts again at nothing.
  const at = Number.isFinite(resets) && resets > 0 ? resets * 1000 : null;
  return { used: at !== null && at <= now ? 0 : Math.max(0, Math.min(100, Math.round(used))), resets: at !== null && at > now ? at : null };
};

// Every computer's file (text or parsed) into one reading per account: the newest wins, since a
// plan's limits are the account's, whichever computer last heard them.
const readingsOf = (file, now) => {
  const raw = typeof file?.text === "string" ? parseOr(file.text, null) : file?.text;
  if (!raw || raw.v !== 1 || !raw.accounts || typeof raw.accounts !== "object") return [];
  return Object.entries(raw.accounts).flatMap(([id, entry]) => {
    const at = Number(entry?.at);
    if (!Number.isFinite(at) || at > now + 60_000) return [];
    const five = windowOf(entry?.five_hour, now), week = windowOf(entry?.seven_day, now);
    if (!five && !week) return [];
    return [{ id, label: typeof entry.label === "string" ? entry.label : "", at, from: file?.from ?? "", five, week }];
  });
};

export function limitsOf(files, now = Date.now()) {
  const all = (Array.isArray(files) ? files : []).flatMap((file) => readingsOf(file, now));
  const newest = all.reduce((acc, r) => (acc[r.id] && acc[r.id].at >= r.at ? acc : { ...acc, [r.id]: r }), {});
  return Object.values(newest).toSorted((a, b) => a.label.localeCompare(b.label));
}

const pct = (w) => (w ? `${w.used}%` : "–");
const ago = (ms) => (ms < 90_000 ? "just now" : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} min ago` : `${Math.round(ms / 3_600_000)} h ago`);
const resetText = (at, now) => {
  if (!at) return "";
  const left = at - now;
  if (left < 90 * 60_000) return `, resets in ${Math.max(1, Math.round(left / 60_000))} min`;
  if (left < 24 * 3_600_000) return `, resets in ${Math.round(left / 3_600_000)} h`;
  return `, resets in ${Math.round(left / 86_400_000)} d`;
};
const shortName = (label) => (label.split("@")[0] || "account").slice(0, 12);

// The status bar's limits item: "5h 34% · wk 19%" (one per account when there are several), its
// tone by the fuller window, and a tooltip with resets and how old the reading is. Null: nothing known.
export function limitsItem(accounts, now = Date.now()) {
  const list = Array.isArray(accounts) ? accounts : [];
  if (!list.length) return null;
  const many = list.length > 1;
  const words = list.map((a) => `${many ? `${shortName(a.label)} ` : ""}5h ${pct(a.five)} · wk ${pct(a.week)}`).join("  ");
  const top = Math.max(...list.flatMap((a) => [a.five?.used ?? 0, a.week?.used ?? 0]));
  const old = list.every((a) => now - a.at > LIMITS_STALE_MS);
  const tone = old ? "" : top >= LIMITS_HIGH ? "blocked" : top >= LIMITS_WARN ? "working" : "";
  const tooltip = list.map((a) => [
    many ? a.label || "Account" : "Claude plan limits",
    `5-hour: ${pct(a.five)} used${resetText(a.five?.resets, now)}`,
    `Weekly: ${pct(a.week)} used${resetText(a.week?.resets, now)}`,
    `As of ${ago(now - a.at)}${a.from ? ` (from ${a.from})` : ""}`,
  ].join("\n")).join("\n\n");
  return { words: old ? `${words} (old)` : words, tone, tooltip, top };
}

export function memoryLow(text, now = Date.now()) {
  const raw = typeof text === "string" ? parseOr(text, null) : text;
  if (!raw || raw.v !== 1 || typeof raw.at !== "number" || now - raw.at > MEMORY_STALE_MS) return null;
  const free = raw.machine?.freePct, floor = raw.limits?.lowFreePct;
  if (typeof free !== "number" || !Number.isFinite(free)) return null;
  if (typeof floor !== "number" || !Number.isFinite(floor) || !(free < floor)) return null;
  const words = memoryFree(free);
  return { words, tone: "blocked", command: MEMORY_COMMAND, tooltip: words };
}

