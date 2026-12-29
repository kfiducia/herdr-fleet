// Fleet: reading a session clears its herdr-ask, as opening an email marks it read. Ten seconds in front of
// you is a read; flicking past isn't. A session on screen doesn't prove anyone is there (an empty desk, a
// connection that dropped and came back, a Mac that slept), so the ten seconds start at a key or the mouse.
export const READ_MS = 10000;
export const IDLE_EVERY_MS = 5000;
// Looks come every 2 s in front. A longer gap (the Mac slept) is time nobody read.
export const GAP_MS = 6000;

// How long since the keyboard or mouse was used, from macOS.
export const IDLE_COMMAND = "/usr/sbin/ioreg";
export const IDLE_ARGS = ["-r", "-d", "1", "-k", "HIDIdleTime"];
export function idleMs(stdout) {
  const ns = /"HIDIdleTime"\s*=\s*(\d+)/.exec(String(stdout ?? ""))?.[1];
  return ns === undefined ? null : Number(ns) / 1e6;
}

// One look at what's in front: `active` (Herdr has the keyboard), `address` (null: no agent, or not known now) and
// `ask`, its standing ask's key (null: none). What it returns, besides those and `at` (this look):
// `landed`: when the ask came in front; `from`: input after this proves someone is there (coming to a session is
// itself input, just before the look that saw it); `came`: you moved to it, as far as can be told without input;
// `since`: when you began to read it (null: not yet).
export function readStep(was, { active = false, address = null, ask = null }, now) {
  const none = { active, address, ask: null, at: now, landed: null, from: null, came: false, since: null };
  if (!active || !address || !ask) return none;
  const gap = !was || now - was.at > GAP_MS;
  if (!gap && was.address === address && was.ask === ask) return { ...was, at: now };
  const moved = Boolean(was) && was.address !== address;
  return { ...none, ask, landed: now, from: moved && !gap ? was.at : now,
    came: moved && !gap && (!was.active || was.address !== null) };
}

export const sameLook = (a, b) => Boolean(a && b) && a.address === b.address && a.ask === b.ask && a.landed === b.landed;

// `idle` (ms, null: unknown) as of `now`: the read starts at that input, or when the ask came in front if later.
export function withInput(state, idle, now) {
  if (!awaitsInput(state) || idle === null || now - idle <= state.from) return state;
  return { ...state, since: Math.max(state.landed, now - idle) };
}

// Where the system doesn't say when it was last used (Linux, Windows): moving to the session is all there is to go by.
export const withoutInput = (state) => (awaitsInput(state) && state.came ? { ...state, since: state.landed } : state);

export const awaitsInput = (state) => Boolean(state?.ask) && state.since === null;
export const isRead = (state, now) => Boolean(state?.ask) && state.since !== null && now - state.since >= READ_MS;
