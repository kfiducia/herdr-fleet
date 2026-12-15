// A remote machine turned off from the sidebar: what to store, the hc argv, and what the row should show.

// hc machine ls uses false and null when a plain ssh machine has no via or session.
const kept = (value) => {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text === "false" || text === "null" ? "" : text;
};

export function machineRecord(row) {
  if (!row || row.name == null || row.name === "") return null;
  const target = kept(row.target);
  const through = row.via === true || row.via === 1 || /\s/.test(target);
  return {
    name: String(row.name),
    target: through ? "" : target,
    via: through ? target : kept(row.via),
    session: kept(row.session),
    temporary: row.temporary === true || row.temporary === 1 || row.temporary === "1",
  };
}

// A name alone cannot be added back, so it is never removed.
export function canRestore(record) {
  return Boolean(record?.name && (record.target || record.via));
}

export function addArgs(record) {
  return ["machine", "add", ...(record.target ? [record.target] : []), "--name", record.name,
    ...(record.via ? ["--via", record.via] : []), ...(record.session ? ["--session", record.session] : []),
    ...(record.temporary ? ["--temp"] : []), "--json"];
}

export function rmArgs(name) {
  return ["machine", "rm", name];
}

export function hcError(result) {
  if (!result || result.code === 0) return null;
  const raw = String(result.stdout || result.stderr || "").trim();
  try {
    const parsed = JSON.parse(raw);
    return parsed.error ?? { message: raw };
  } catch {
    return { message: raw || "it didn't answer" };
  }
}

const LOGIN_KINDS = new Set(["login_needed", "auth_failed", "host_key"]);

export function needsLogin(error) {
  if (!error) return false;
  if (LOGIN_KINDS.has(error.kind)) return true;
  return /password|passphrase|host key|needs a login/i.test(String(error.message ?? ""));
}

// `hc machine ls --json`. A failed read is an empty list, so a saved off row stays off.
// Computers worth a direct check: hc calls them connected, yet none of their projects came in. A Mac that sleeps
// keeps its old connection looking alive for a long while, so without a check the sidebar offers "No projects
// on <it> yet" and New project for a computer that has projects and is simply asleep.
// One whose layout is still loading is left alone: its projects may simply not be in yet.
export const machinesToCheck = (live, sp, layouts = []) => (live ?? [])
  .filter((row) => row?.name && row.state === "connected" && !(sp ?? []).some((s) => s.machine === row.name))
  .filter((row) => (layouts ?? []).find((l) => l?.name === row.name)?.layout !== "loading")
  .map((row) => row.name);

// What a direct check says: any reply, even a failing one (no `true` on Windows), means it is there.
// Only no reply at all (a throw, a rejection, the time running out) counts as a miss.
export const answered = (result) => result != null;

// Misses in a row before a computer counts as asleep or offline: one slow reply never flips it.
export const QUIET_MISSES = 2;

// After a round of checks ([[name, answered]]): misses in a row by name. A computer that answered,
// or was not checked this round (its projects came in, hc no longer calls it connected), starts over.
export const quietAfter = (misses, checked) => Object.fromEntries((checked ?? [])
  .map(([name, ok]) => [name, ok ? 0 : (misses?.[name] ?? 0) + 1])
  .filter(([, n]) => n > 0));

export const isQuiet = (misses, name) => (misses?.[name] ?? 0) >= QUIET_MISSES;

export function listedMachines(result) {
  if (!result || result.code !== 0) return [];
  try {
    const rows = JSON.parse(String(result.stdout ?? "")).machines;
    return (Array.isArray(rows) ? rows : []).filter((row) => row && !row.temporary);
  } catch {
    return [];
  }
}

export function heldNames(stored = []) {
  return new Set((stored ?? []).map((row) => row?.name).filter(Boolean));
}

export function isOff(name, stored, live) {
  if (!name) return false;
  if (!heldNames(stored).has(name)) return false;
  const row = (live ?? []).find((item) => item.name === name);
  return !row || row.state !== "connected";
}

export function namesOff(stored = [], live = []) {
  return new Set([...(stored ?? [])].map((row) => row?.name).filter((name) => isOff(name, stored, live)));
}

export function connectedNames(stored, live) {
  const on = new Set((live ?? []).filter((row) => row.state === "connected").map((row) => row.name));
  return (stored ?? []).filter((row) => on.has(row.name)).map((row) => row.name);
}

// `live` is `hc machine ls`. `layout` is Herdr's own machines() state for this name.
export function machinePhase({ name, stored, live, layout, asking, login, failed }) {
  if (!name) return layout === "loading" ? "loading" : "connected";
  const row = (live ?? []).find((item) => item.name === name) ?? null;
  const parked = heldNames(stored).has(name);
  if (login || row?.state === "needs_login") return "login";
  if (asking) return "loading";
  if (failed) return "unavailable";
  if (parked) return "off";
  if (layout === "unavailable") return "unavailable";
  if (layout === "loading") return "loading";
  if (row?.state === "connected" || layout === "ready") return "connected";
  if (row) return "unavailable";
  return "loading";
}

const MACHINE_WORD = { off: "Disconnected", unavailable: "Asleep", login: "Needs login" };

export function machineState(phase) {
  return MACHINE_WORD[phase] ?? "";
}

export function machineTip(title, phase, hint = "") {
  const word = machineState(phase);
  const note = typeof hint === "string" ? hint.trim() : "";
  return word ? `${title}: ${note || word}` : title;
}

// The keyboard's stops on a computer: its row, `machine:<name>`, and each tool the row shows, `machine-<tool>:<name>`.
export const machineStop = (name, tool = "") => `machine${tool ? `-${tool}` : ""}:${name ?? "local"}`;

// Under the pointer, or with the keyboard on its row or one of its tools, a computer's tools show.
export function machineHot(name, hover, kbd, navKey) {
  const key = name ?? "local";
  if (hover === key) return true;
  if (!kbd || typeof navKey !== "string") return false;
  const at = navKey.indexOf(":");
  return /^machine(-|$)/.test(navKey.slice(0, at)) && navKey.slice(at + 1) === key;
}

export function machineInk(phase) {
  return phase === "connected" || phase === "loading" ? "foreground" : "muted";
}

export { machineTitle } from "./pure.js";

export function machineOf(address) {
  const text = String(address ?? "");
  const at = text.indexOf("/");
  return at < 0 ? null : text.slice(0, at);
}

export function visibleSpaces(list, off) {
  if (!off?.size) return list ?? [];
  return (list ?? []).filter((space) => !off.has(space?.machine));
}

export function visibleAgents(list, off) {
  if (!off?.size) return list ?? [];
  return (list ?? []).filter((agent) => !off.has(machineOf(agent?.address)));
}

export function pollKeys(keys, off) {
  const skip = off ?? new Set();
  if (!skip.size) return [...(keys ?? [])];
  return [...(keys ?? [])].filter((key) => {
    try { return !skip.has(JSON.parse(key)[0]); } catch { return true; }
  });
}
