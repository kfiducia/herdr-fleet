// Fleet: reading a session clears its herdr-ask, as opening an email marks it read. Ten seconds in front of
// you is a read; flicking past isn't. An ask that lands on the session already on screen may land on an empty
// desk, so its ten seconds start only once the keyboard or mouse was used after it.
export const READ_MS = 10000;
export const IDLE_EVERY_MS = 5000;

// How long since the keyboard or mouse was used, from macOS. Elsewhere nothing says, so such an ask waits until you leave and come back.
export const IDLE_COMMAND = "/usr/sbin/ioreg";
export const IDLE_ARGS = ["-r", "-d", "1", "-k", "HIDIdleTime"];
export function idleMs(stdout) {
  const ns = /"HIDIdleTime"\s*=\s*(\d+)/.exec(String(stdout ?? ""))?.[1];
  return ns === undefined ? null : Number(ns) / 1e6;
}

// One look at what's in front: `address` (null: Herdr is behind, or no agent) and `ask`, its standing ask's key (null: none).
// Returns { address, ask, landed, since }: `landed` is when the ask came up in front of a session already open,
// `since` when you began to read it (null: not yet). `was` null is the first look after a load, which proves nobody came.
export function readStep(was, { address = null, ask = null }, now) {
  if (!address || !ask) return { address, ask: null, landed: null, since: null };
  if (was && was.address === address && was.ask === ask) return was;
  const cameToIt = Boolean(was) && was.address !== address;
  return { address, ask, landed: now, since: cameToIt ? now : null };
}

// `idle` (ms, null: unknown) as of `now`: used since the ask landed, so someone is there to read it.
export const withInput = (state, idle, now) =>
  (state?.ask && state.since === null && idle !== null && now - idle > state.landed ? { ...state, since: now } : state);

export const awaitsInput = (state) => Boolean(state?.ask) && state.since === null;
export const isRead = (state, now) => Boolean(state?.ask) && state.since !== null && now - state.since >= READ_MS;
