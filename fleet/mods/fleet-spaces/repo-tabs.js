// Fleet: a session's tab lives in the space of the repo it works in now, so the sidebar groups sessions by repo.
// A space stands for the place most of its tabs are at; a tab whose live folder is at another place moves to the
// space there (tab.move keeps its terminals running), or to a new one. A place is a repo (its top), else the folder
// itself. Only folders inside home on this computer are read; the rest stay where they are, as do spaces you named,
// the tab you are looking at, a tab whose panes disagree and a tab you moved yourself.
import { commands, spaces, panes, run, hc } from "herdr";
import { exists } from "fs/promises";
import { paths } from "./platform-paths.js";
import { retry, tryOr } from "./pure.js";

// How long a tab must want the same place before it moves, and how long a moved tab then stays put.
export const STEADY_MS = 30_000;
export const SETTLE_MS = 120_000;
// How long a folder's repo is trusted before it is looked at again, and how many folders are looked at per look.
export const REPO_TTL_MS = 60_000;
const ASKS_PER_LOOK = 8;
// A new space's temporary name, and how long one may keep it before a later look cleans it up.
// Only names this code makes: six letters or digits after a marker a person would hardly type.
export const TEMP = /^fleet-repo-tmp-[a-z0-9]{6}$/;
export const LEFTOVER_MS = 60_000;
// On a terminal: you put its tab where it is, so it stays (kept across restarts).
export const STAY_LABEL = "fleet.stay";
// How long a move a Spaces view asked for is not taken for yours: long enough for a slow window to see it land.
export const OURS_MS = 5 * 60_000;

const trim = (path) => (String(path ?? "").length > 1 ? paths.normalize(path) : String(path ?? ""));
// A folder as a key: Windows folders ignore case, as Windows does.
const key = (path) => { const n = trim(path); return /^(?:[A-Za-z]:|\\\\)/.test(n) ? n.toLowerCase() : n; };
// One place: a repo (its top), else a folder outside any repo, on one machine.
export const placeOf = (on, repo, cwd) => JSON.stringify(repo ? [on ?? null, "repo", key(repo)] : [on ?? null, "folder", key(cwd)]);
const shownTab = (s, t) => Boolean(t?.active) && (Boolean(s?.active) || Boolean(s?.window));

// The tabs not at their space's place, or in a second space at a place, each with where it goes: `to` an open space
// at its place, or null for a new space at `folder`. `repoAt(on, cwd)`: the repo top, "" outside one, undefined when not known or not to be read.
// A tab is at a place when all its panes with a folder are; a space is at the place most of its tabs are (a tie:
// the earliest tab's). A space with a tab whose place isn't known moves nothing, but still takes tabs at the place
// most of its known tabs are, so a repo doesn't get a second space. `skip`: tab ids to leave alone.
export function misplacedTabs(sp, ps, repoAt, { skip = new Set() } = {}) {
  const placed = ps.filter((p) => p.cwd);
  const cwds = new Map([...new Set(placed.map((p) => p.tab))].map((tab) => [tab, placed.filter((p) => p.tab === tab).map((p) => p.cwd)]));
  const tabAt = (on, id) => {
    const at = (cwds.get(id) ?? []).map((cwd) => { const repo = repoAt(on, cwd); return repo === undefined ? undefined : { repo, cwd, place: placeOf(on, repo, cwd) }; });
    if (!at.length) return null;
    if (at.some((x) => x === undefined)) return undefined;
    return at.every((x) => x.place === at[0].place) ? at[0] : null;
  };
  const homes = sp.filter((s) => !s.named).map((s) => {
    const on = s.machine ?? null;
    const tabs = (s.tabs ?? []).map((t) => ({ t, at: tabAt(on, t.id) }));
    const movable = !tabs.some((x) => x.at === undefined);
    const all = tabs.filter((x) => x.at).map((x) => x.at.place);
    const counts = new Map(all.map((p) => [p, all.filter((q) => q === p).length]));
    const most = Math.max(0, ...counts.values());
    const place = tabs.find((x) => x.at && counts.get(x.at.place) === most)?.at.place ?? null;
    return { s, on, tabs, place, movable };
  });
  // The first space you didn't name at each place takes that place's tabs, and any later space at the same place
  // joins it: while the later one is not on screen in any window, and when the first's place is sure (all its
  // folders known). To keep two spaces at one repo, name one.
  const target = new Map(homes.filter((h) => h.place).toReversed().map((h) => [h.place, h.s.id]));
  const sure = new Set(homes.filter((h) => h.movable).map((h) => h.s.id));
  const second = (s, place) => target.get(place) !== s.id && sure.has(target.get(place)) && !s.active && !s.window;
  return homes.filter((h) => h.place && h.movable).flatMap(({ s, on, tabs, place }) => tabs
    .filter(({ t, at }) => at && (at.place !== place || second(s, place)) && !skip.has(t.id) && !shownTab(s, t))
    .map(({ t, at }) => ({ tab: t.id, from: s.id, to: target.get(at.place) ?? null, place: at.place, folder: at.repo || trim(at.cwd), machine: on })));
}

// The moves whose tab has wanted the same place for STEADY_MS and has not moved in the last SETTLE_MS.
export class Steady {
  constructor() { this.wants = new Map(); this.moved = new Map(); }
  due(list, now) {
    const next = new Map(list.map((m) => {
      const was = this.wants.get(m.tab);
      return [m.tab, was && was.place === m.place ? was : { place: m.place, since: now }];
    }));
    this.wants = next;
    for (const [tab, at] of this.moved) if (now - at >= SETTLE_MS) this.moved.delete(tab);
    return list.filter((m) => now - next.get(m.tab).since >= STEADY_MS && !this.moved.has(m.tab));
  }
  done(tab, now) { this.moved.set(tab, now); this.wants.delete(tab); }
  // Nothing to place: a wait starts over when there is again.
  reset() { this.wants = new Map(); }
}

// Each folder's repo top: the nearest folder with a .git (a directory, or a worktree's file), found with the
// runtime's own file checks, so the sidebar starts no process for it. Kept REPO_TTL_MS. Mods read inside home
// only: home itself is never a repo here, as Herdr names spaces (a dotfiles repo would pull every session started
// at home into it), and a folder outside home, or on another computer, is not known: its tab stays where it is.
export class Repos {
  constructor(home) { this.home = trim(home); this.known = new Map(); this.asking = new Set(); }
  inside(cwd) { return Boolean(this.home) && !paths.equal(cwd, this.home) && paths.within(cwd, this.home); }
  at(on, cwd) {
    if (on) return undefined;
    const c = trim(cwd);
    if (this.home && paths.equal(c, this.home)) return "";
    return this.inside(c) ? this.known.get(key(c))?.repo : undefined;
  }
  // Looks again at this computer's folders in `wanted` ([on, cwd]) not known, or known for longer than REPO_TTL_MS;
  // forgets folders no longer wanted.
  async ask(wanted, now = Date.now()) {
    const local = [...new Map(wanted.filter(([on]) => !on).map(([, cwd]) => [key(cwd), trim(cwd)])).values()].filter((c) => this.inside(c));
    const live = new Set(local.map(key));
    for (const c of this.known.keys()) if (!live.has(c)) this.known.delete(c);
    const due = local.filter((c) => !this.asking.has(key(c)) && !(now - (this.known.get(key(c))?.at ?? -Infinity) < REPO_TTL_MS)).slice(0, ASKS_PER_LOOK);
    await Promise.all(due.map(async (c) => {
      this.asking.add(key(c));
      try { this.known.set(key(c), { repo: await this.topOf(c), at: now }); } finally { this.asking.delete(key(c)); }
    }));
    return due.length;
  }
  // The repo top, "" for none, or undefined when a folder could not be read (a protected folder, a link the runtime
  // refuses): kept as not known, so its tab stays where it is, and asked again after REPO_TTL_MS.
  async topOf(dir) {
    if (!this.inside(dir)) return "";
    const there = await exists(paths.join(dir, ".git")).catch(() => undefined);
    if (there === undefined) return undefined;
    return there ? dir : this.topOf(paths.dirname(dir));
  }
}

// Whether this Herdr can take a tab to another space. The official one can't yet (0.1.21): its tab.move has no
// `space` and refuses one, so nothing is moved there and no space is made for a tab that would never arrive.
let movable;
export const canMoveTabs = () => (movable ??= tryOr(() => commands().some((c) => c.name === "tab.move" && c.args.some((a) => a.name === "space")), false));

// Whether a tab is still in space `from` and nobody is looking at it: asked again just before it moves, since
// you may have clicked it since the look that chose the move.
export function stillMovable(sp, tab, from) {
  const s = sp.find((x) => x.id === from);
  const t = s?.tabs?.find((x) => x.id === tab);
  return Boolean(t) && !shownTab(s, t);
}

// A tab into an open space, after the others. Whether it was asked to move; `moving()` is called just before.
export function moveInto(m, moving = () => {}) {
  if (!stillMovable(spaces(), m.tab, m.from)) return false;
  moving();
  run("tab.move", { id: m.tab, space: m.to });
  return true;
}

// A tab into a new space at its place: the space is made with a shell (Herdr makes none empty), the tab goes
// first, and the shell closes only once the tab has landed beside it and while the shell is provably untouched.
// Whatever happens, the space gives up its temporary name, so it is called after where its first terminal is.
// `sleep(ms)`: the caller's timer; `moving(space)`: called just before the tab is asked to move there.
export async function moveIntoNew(m, sleep, { moving = () => {} } = {}) {
  const tmp = `fleet-repo-tmp-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
  const had = new Set(spaces().map((s) => s.id));
  const ours = () => spaces().find((s) => !had.has(s.id) && s.name === tmp) ?? null;
  run("space.new", { name: tmp, folder: m.folder, machine: m.machine ?? "", focus: false });
  const r = await steps(m, sleep, moving, ours);
  const left = ours();
  if (left) run("space.rename", { id: left.id, name: "" });
  // Only the starter, only beside the tab that landed: a space you can't tell apart keeps every tab.
  const space = spaces().find((s) => s.id === r.made?.id);
  const ids = (space?.tabs ?? []).map((t) => t.id).toSorted();
  const pair = [m.tab, r.starter].toSorted();
  if (r.landed && r.starter && ids.length === 2 && ids[0] === pair[0] && ids[1] === pair[1] && (await untouched(space.id, r.starter, m.folder))) {
    run("tab.close", { id: r.starter });
  }
  if (r.error) throw r.error;
  return r.made.id;
}

// moveIntoNew's steps, which never throw: how far they got ({made, starter, landed}) and what stopped them.
async function steps(m, sleep, moving, ours) {
  const made = await retry(50, async () => { await sleep(100); return ours(); }, { done: Boolean }).catch(() => null);
  if (!made) return { error: new Error("Herdr did not make the space") };
  // The shell Herdr made the space with: the only tab of the space before ours is asked in.
  const starter = made.tabs?.length === 1 ? made.tabs[0].id : null;
  if (!stillMovable(spaces(), m.tab, m.from)) return { made, starter, error: new Error("the tab moved, closed or is shown now") };
  try {
    moving(made.id);
    run("tab.move", { id: m.tab, space: made.id, index: 1 });
  } catch (error) { return { made, starter, error }; }
  const landed = await retry(30, async () => { await sleep(100); return spaces().find((s) => s.id === made.id)?.tabs?.some((t) => t.id === m.tab) ?? false; }, { done: Boolean }).catch(() => false);
  return { made, starter, landed, error: landed ? null : new Error("the tab did not move") };
}

// Spaces still called by a temporary name LEFTOVER_MS after first seen (Herdr made one late, or a step failed):
// renamed, once each. Never closes a tab: a leftover space can't tell its shell from one of yours.
export class Leftovers {
  constructor() { this.seen = new Map(); this.renamed = new Set(); }
  // `busy`: a move is making one now. How many were renamed.
  sweep(sp, now, busy) {
    const temp = sp.filter((s) => TEMP.test(s.name ?? "") && s.named && !this.renamed.has(s.id));
    this.seen = new Map(temp.map((s) => [s.id, this.seen.get(s.id) ?? now]));
    if (busy) return 0;
    const due = temp.filter((s) => now - this.seen.get(s.id) >= LEFTOVER_MS);
    // A rename that fails (the space closed meanwhile) never stops the look, and is tried again next time.
    const done = due.filter((s) => tryOr(() => { run("space.rename", { id: s.id, name: "" }); return true; }, false)).map((s) => s.id);
    this.renamed = new Set([...this.renamed, ...done].filter((id) => sp.some((s) => s.id === id)));
    return done.length;
  }
}

// A tab nobody has used: one pane, its shell in front with no turn run, still in the folder it started in, in a
// space nobody is looking at. Read again after asking the core, as you may have come to it meanwhile. Anything
// not known counts as used, the folder it started in too.
async function untouched(spaceId, tabId, folder) {
  const ps = panes().filter((q) => q.tab === tabId);
  if (!folder || ps.length !== 1 || !ps[0].terminal) return false;
  const got = await hc(["get", ps[0].terminal, "--json"]).catch(() => null);
  const x = got?.code === 0 ? tryOr(() => JSON.parse(got.stdout)) : null;
  if (!x || x.state !== "live" || !x.pid || x.foreground?.pid !== x.pid || x.turn) return false;
  if (!paths.equal(x.foreground?.cwd ?? "", folder)) return false;
  const s = spaces().find((w) => w.id === spaceId);
  return Boolean(s?.tabs?.some((t) => t.id === tabId)) && !s.active && !s.window;
}

// Tabs you moved to another space yourself (Herdr's own tab move, a drag): a tab seen in one space and later in
// another that no Spaces view moved. `ours` is shared by every window's Spaces view ({get, set}: tab id to when it
// was asked to move), so one window's move is not taken for yours by another. Returns the tabs newly seen moved.
export class ByHand {
  constructor(ours) { this.at = new Map(); this.ours = ours; }
  // A Spaces view is about to ask `tab` into space `to`. Each tab has its own entry, so two windows writing at
  // once never lose one another's.
  mine(tab, now, to) { this.ours.set(tab, { at: now, to }); }
  look(sp, now) {
    const where = new Map(sp.flatMap((s) => (s.tabs ?? []).map((t) => [t.id, s.id])));
    // Ours only when it went where it was asked to, lately: you dragging it back meanwhile is yours.
    const asked = (tab, space) => { const x = this.ours.get(tab); return Boolean(x) && x.to === space && now - (x.at ?? -Infinity) < OURS_MS; };
    const moved = [...where].filter(([tab, space]) => this.at.has(tab) && this.at.get(tab) !== space && !asked(tab, space)).map(([tab]) => tab);
    // A closed tab's entry goes.
    for (const tab of this.at.keys()) if (!where.has(tab) && this.ours.get(tab)) this.ours.set(tab, null);
    this.at = where;
    return moved;
  }
}
