// Fleet: an agent that needs you to do something says so with `herdr-ask`, which labels its terminal
// `fleet.ask=<turn>|<epoch ms>|<kind>|<text>`. Claude Code reports only "done" when a turn ends, the same
// for "all finished" as for "run this for me": the label is how Fleet tells them apart.
// It stands while the terminal is on the turn it was made in (your reply moves the turn), the agent
// is not at work again and you haven't read it (ask-read.js takes the label off). Shared: the sidebar and the board read it the same way.
export const ASK_LABEL = "fleet.ask";
export const ASK_KINDS = { action: "Needs you to act", decide: "Asks you to decide", login: "Needs you to log in" };

export function parseAsk(value) {
  const parts = String(value ?? "").split("|");
  if (parts.length < 4 || !/^\d+$/.test(parts[0])) return null;
  return { turn: Number(parts[0]), at: Number(parts[1]) || 0, kind: parts[2] in ASK_KINDS ? parts[2] : "action", text: parts.slice(3).join("|") };
}

export function activeAsk(labels, turn, status) {
  const ask = parseAsk(labels?.[ASK_LABEL]);
  return ask && ask.turn === (turn ?? 0) && status !== "working" ? ask : null;
}

// Why a blocked one waits, for its mark: what it asked for with herdr-ask, else what its program reports (OSC 7501).
const MARK_KIND = { decide: "question", login: "auth" };
export const blockedKind = (a) => (a.status === "blocked" ? (a.ask ? MARK_KIND[a.ask.kind] : a.kind) ?? null : null);

// Agents as Herdr lists them, with an asking one turned to blocked and its request as what it says; `kind`: what a blocked one reports.
export function withAsks(list, terms) {
  const byTerm = new Map((terms ?? []).map((k) => [k.address, k]));
  return (list ?? []).map((a) => {
    const k = byTerm.get(a.address), ask = activeAsk(k?.labels, k?.turn, a.status);
    if (ask) return { ...a, status: "blocked", ask };
    return a.status === "blocked" && k?.report?.kind ? { ...a, kind: k.report.kind } : a;
  });
}

// The queue's rows carry the ask flat (askText, askKind, askAt), so a row compares by its values.
export const askFields = (ask) => (ask ? { askText: ask.text, askKind: ask.kind, askAt: ask.at } : { askText: null, askKind: null, askAt: 0 });

// One ask, by terminal and time: a remade ask has a new time, so it's a new key.
export const askKey = (r) => `${r.address}@${r.askAt}`;

// The asks already alerted, as askKeys in shared state: it outlives a mod reload and is the same for
// every Spaces view, so an ask that leaves the queue and comes back, or a second view, stays silent.
export const ASKS_ALERTED = "fleet.asks-alerted";
const ALERTED_KEPT = 200;

// The asks in `next` that weren't alerted yet: each one alerts once. `before` is the previous
// queue; `alerted` (askKeys, an array or a Set) is every ask already rung.
const keys = (v) => (Array.isArray(v) || v instanceof Set ? [...v] : []); // anything else in the store reads as nothing
export const newAsks = (next, before, alerted = []) => {
  const seen = new Set([...(before ?? []).filter((r) => r.askAt).map(askKey), ...keys(alerted)]);
  return (next ?? []).filter((r) => r.askAt && !seen.has(askKey(r)));
};

// `alerted` with `rows` added, newest last, the oldest dropped past ALERTED_KEPT.
export const withAlerted = (alerted, rows, max = ALERTED_KEPT) => [...new Set([...keys(alerted), ...(rows ?? []).map(askKey)])].slice(-max);
