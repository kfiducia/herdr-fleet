// Fleet: a Claude Code session whose prompt cache is about to run out. While an agent sits idle its conversation stays
// in Anthropic's prompt cache for a while (an hour for Claude Code), and each message reads it back cheaply. Once the
// cache expires, the next message sends the whole conversation again at the full price: for a big session that is the
// costliest message of all. Compacting it before then is cheap (the summary reads the cache), so the row warns and a
// toast says so while there is still time. Pure: the transcript reading is platform-transcripts.js `cache`.

// Big enough to be worth a warning: re-sending less than this costs little.
export const CACHE_BIG = 100_000;
// How long before the cache runs out the warning starts.
export const CACHE_WARN_MS = 10 * 60000;
export const TTL_MS = { "1h": 3600000, "5m": 300000 };
// Shared value: the toasts already shown (cacheKey), so each idle spell toasts once.
export const CACHE_TOLD = "fleet.cache.told";

const num = (chunk, key) => Number(chunk.match(new RegExp(`"${key}":(\\d+)`))?.[1] ?? 0);
const stamp = (s) => { const n = Date.parse(s); return Number.isNaN(n) ? null : n; };

// `text`: what platform-transcripts.js `cache` prints, in the file's order, one match a line: `{"` where each
// transcript line (an API reply or a compaction) starts, then that line's `"usage":{…` head, its cache writes by
// lifetime, `"subtype":"compact_boundary"` and its timestamps.
const records = (text) => String(text ?? "").split("\n").reduce((out, m) => (m === '{"' ? [...out, []] : out.length ? [...out.slice(0, -1), [...out.at(-1), m]] : out), []);

const write = (rec, ttl) => Number(rec.find((m) => m.startsWith(`"ephemeral_${ttl}_input_tokens":`))?.split(":")[1] ?? 0);

// One transcript line onto what is known so far. A reply's own time is its line's last timestamp (the top-level
// field comes after `message`); its usage is the first (the message's own, before any nested copy).
const step = (s, rec) => {
  if (rec.includes('"subtype":"compact_boundary"') && !rec.some((m) => m.startsWith('"usage":{'))) return s.last ? { ...s, last: { ...s.last, compacted: true } } : s;
  const usage = rec.find((m) => m.startsWith('"usage":{') && m.includes('"input_tokens":'));
  const at = stamp(rec.findLast((m) => m.startsWith('"timestamp":"'))?.slice(13, -1));
  if (!usage || at == null) return s;
  const tokens = num(usage, "input_tokens") + num(usage, "cache_creation_input_tokens") + num(usage, "cache_read_input_tokens");
  // A reply that only read the cache says nothing of its lifetime: the last one that wrote it does.
  const ttl = write(rec, "1h") > 0 ? "1h" : write(rec, "5m") > 0 ? "5m" : s.ttl;
  return { ttl, last: { tokens, at, compacted: false } };
};

// Returns { tokens, ttl, at, compacted }: the context the last reply was sent (input + cache read + cache write),
// the cache lifetime last written (null when none shows), when that reply came, and whether a compaction came after.
export function cacheIn(text) {
  const { last, ttl } = records(text).reduce(step, { last: null, ttl: null });
  return last?.tokens ? { tokens: last.tokens, ttl, at: last.at, compacted: last.compacted } : null;
}

// `a`: the agent row; `th`: its thread (threads.js), with `cache` from cacheIn. When the warning is due: how long
// is left and how big it is. Not while it works (each request renews the cache), not after a compaction, not for
// a five-minute cache (gone before anyone could act), and not once it has run out (nothing left to save).
export function cacheDue(a, th, now, { big = CACHE_BIG, warn = CACHE_WARN_MS } = {}) {
  const c = th?.cache;
  if (!c || th.kind !== "claude" || a?.sub || a?.dozing || !a?.status || a.status === "working") return null;
  if (c.compacted || c.tokens < big || c.ttl !== "1h") return null;
  const left = c.at + TTL_MS[c.ttl] - now;
  return left > 0 && left <= warn ? { left, tokens: c.tokens, until: c.at + TTL_MS[c.ttl], at: c.at } : null;
}

export const kTokens = (n) => `${Math.round(n / 1000)}k`;
const minutes = (ms) => Math.max(1, Math.ceil(ms / 60000));

// The row's second line, in the warning tone.
export const cacheWarning = (due) => (due ? {
  text: `Cache expires in ${minutes(due.left)}m · ${kTokens(due.tokens)} tokens`,
  tip: `Its prompt cache runs out in about ${minutes(due.left)} minutes. Run /compact now while it is cheap, or close it if you are done. After it runs out, the next message sends all ${kTokens(due.tokens)} tokens again at the full price.`,
} : null);

// Once per idle spell: the key is the agent and when its cache was last used.
export const cacheKey = (address, due) => `${address}@${due.at}`;

export function cacheToast(address, name, due) {
  return {
    title: `Cache expiring: ${name || "a Claude session"}`,
    body: `${kTokens(due.tokens)} tokens of context, cache gone in about ${minutes(due.left)}m. /compact it now while that is cheap, or close it if you are done.`,
    level: "warning",
    timeout: 20000,
    action: { name: "pane.focus", args: { terminal: address, label: "Go there" } },
  };
}

// What the rows show now (`sig`: a redraw when it changes, each minute the count goes down), and the toasts not yet
// shown. `told` keeps a key until that cache would have run out, so a moment of work or a missed read in between
// does not toast the same idle spell twice, and no longer, so it stays small.
const liveKey = (key, now) => Number(String(key).split("@").at(-1)) + TTL_MS["1h"] > now;
export function cacheCheck(list, threads, now, told = [], nameOf = (a) => a.name) {
  const due = list.flatMap((a) => { const d = cacheDue(a, threads?.[a.address], now); return d ? [[a, d]] : []; });
  const kept = told.filter((k) => liveKey(k, now));
  const fresh = due.filter(([a, d]) => !kept.includes(cacheKey(a.address, d)));
  return {
    sig: due.map(([a, d]) => `${a.address}:${minutes(d.left)}`).toSorted().join(" "),
    toasts: fresh.map(([a, d]) => cacheToast(a.address, nameOf(a), d)),
    told: [...kept, ...fresh.map(([a, d]) => cacheKey(a.address, d))],
  };
}
