// Claude Code sessions too old to report a status. Herdr only knows an agent from its own OSC 7501
// reports, and Claude Code before 2.1.308 sends none: its pane shows as a plain terminal, with no
// working or waiting dot and no toast when it needs you. A session started before an upgrade keeps
// running the old binary, so a current install is no proof. No host calls.

// A current Claude Code reports within a moment of starting; this long without one is an old one.
export const GRACE_MS = 20_000;
export const WARNED = "fleet.old-claude.warned";
export const PS_ARGS = ["-A", "-o", "pid=,ppid=,comm="];

// One terminal, one run of it: an address can be reused once its terminal is gone.
export const keyOf = (t) => `${t.address}:${t.created_ms ?? ""}`;
export const addressMachine = (address) => (String(address).includes("/") ? String(address).split("/")[0] : "");

const quiet = (t) => t?.state === "live" && !t.status;
// Claude Code in front, by Herdr's own program table.
const plainClaude = (t) => quiet(t) && t.program?.key === "claude";
// Something else in front that may run Claude Code under it (Kiro's shell wrapper shows as a program):
// worth a look at its process tree, once per foreground process.
export const worthALook = (t) => quiet(t) && !plainClaude(t) && !t.program?.shell && Number.isInteger(t.foreground?.pid);

// `ps -A -o pid=,ppid=,comm=` text: is a `claude` process at `pid` or anywhere under it?
export function claudeUnder(text, pid) {
  const rows = String(text ?? "").split("\n").map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
    .map(([, p, pp, comm]) => ({ p: +p, pp: +pp, name: comm.split("/").at(-1) }));
  const names = new Map(rows.map((r) => [r.p, r.name]));
  // Down the tree from `p`; `met` (the path so far) stops a loop in bad `ps` text.
  const under = (p, met) => !met.has(p) && (names.get(p) === "claude" || rows.some((r) => r.pp === p && under(r.p, new Set([...met, p]))));
  return under(pid, new Set());
}

// `looked`: key -> { pid, claude } from process-tree looks. Silent Claude Code terminals, by either route.
export const silentClaude = (terms, looked = {}) => (Array.isArray(terms) ? terms : [])
  .filter((t) => plainClaude(t) || (worthALook(t) && looked[keyOf(t)]?.pid === t.foreground.pid && looked[keyOf(t)].claude));

// `seen`: key -> when it was first seen silent. Returns the next `seen` (only terminals still silent),
// those to warn about now (silent past the grace, not yet warned), and the warned list kept to live ones.
export function oldClaude(seen, terms, warned, now, looked = {}) {
  const live = silentClaude(terms, looked);
  const next = Object.fromEntries(live.map((t) => [keyOf(t), seen?.[keyOf(t)] ?? now]));
  const keys = new Set((Array.isArray(terms) ? terms : []).map(keyOf));
  const told = (Array.isArray(warned) ? warned : []).filter((k) => keys.has(k));
  const warn = live.filter((t) => now - next[keyOf(t)] >= GRACE_MS && !told.includes(keyOf(t)));
  return { seen: next, warn, warned: [...told, ...warn.map(keyOf)] };
}

// The toast for one: a warning, and a click goes there.
export function oldClaudeToast(t) {
  const where = [String(t?.title ?? "").trim() || "A Claude session", addressMachine(t.address)].filter(Boolean).join(" · ");
  return {
    title: `Old Claude Code: ${where}`,
    body: "It reports no status, so Herdr shows no working or waiting dot and won't tell you when it needs you. Run brew upgrade --cask claude-code, then restart it with claude --resume.",
    level: "warning",
    timeout: 15000,
    action: { name: "pane.focus", args: { terminal: t.address, label: "Go there" } },
  };
}
