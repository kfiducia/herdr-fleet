// The guard's notices. Apache-2.0.
// The guard runs outside Herdr, so it can't post Herdr's own notifications: it queues them in
// data/fleet-guard/notices.json and the tab bar (always on screen) posts them, so they look like
// every other notification and a click opens Memory. The bar marks what it took in notices-seen.json.
// One nobody takes in time (the window is closed, or the bar isn't in the layout) the guard shows
// itself, the old way. Plain data in and out: the guard (Node) and the bar (Herdr) both load this.
// The source copy; `npm run sync:share` copies it into fleet-tabs.

export const NOTICES_FILE = "notices.json";
export const SEEN_FILE = "notices-seen.json";
export const FALLBACK_MS = 3 * 60_000;
/** Idle this long, Herdr no longer posts to the Mac (herdr-app's PRESENT_SECS), so the guard posts itself. */
export const AWAY_SECS = 10 * 60;
const KEEP = 20;

const listOf = (raw) => (Array.isArray(raw?.list) ? raw.list.filter((n) => n && Number.isFinite(n.id) && Number.isFinite(n.at) && typeof n.title === "string") : []);
export const seenUpTo = (seen) => (Number.isFinite(seen?.upTo) ? seen.upTo : 0);

/** The queue with one more notice. Ids only go up, past what the bar took, even when the clock goes back. */
export function queued(raw, seen, title, body, now) {
  const old = listOf(raw);
  const id = Math.max(now, (old.at(-1)?.id ?? 0) + 1, seenUpTo(seen) + 1);
  return { list: [...old, { id, at: now, title: String(title), body: String(body ?? "") }].slice(-KEEP) };
}

/** The guard's turn: notices nobody took in time are `late` (it shows them itself); `queue` keeps the rest. */
export function settle(raw, seen, now, wait = FALLBACK_MS) {
  const pending = listOf(raw).filter((n) => n.id > seenUpTo(seen));
  return { late: pending.filter((n) => now - n.at >= wait), queue: { list: pending.filter((n) => now - n.at < wait) } };
}

/** The bar's turn: what to post and the mark to save before posting it. Null: nothing new.
 *  Every one still queued is posted, late or not: the mark also tells the guard not to show it,
 *  so skipping one here would lose it. Both at once (a rare race) shows it twice, never not at all. */
export function toPost(raw, seen) {
  const post = listOf(raw).filter((n) => n.id > seenUpTo(seen));
  return post.length ? { post, seen: { upTo: Math.max(...post.map((n) => n.id)) } } : null;
}

/** As Herdr's notification: the Mac shows it when Herdr is behind other apps, and a click opens Memory. */
export const guardNotification = (n) => ({
  title: n.title, body: n.body, level: "warning",
  system: true, tag: `guard:${n.id}`, action: { name: "fleet-tabs.memory" },
});
