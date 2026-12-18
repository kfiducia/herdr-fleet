// Fleet: a session's tab lives in the space of the repo it works in now, so the sidebar groups sessions by repo.
// A space stands for the place of its first tab with a folder (placesOf); any other tab whose live folder is in
// another repo moves to the space at that repo (tab.move keeps its terminals running), or to a new one. Outside a
// repo the folder itself is the place. Spaces you named, the tab you are looking at and a session you moved by hand
// stay where they are.
import { spaces, panes, run, hc } from "herdr";
import { exists } from "fs/promises";
import { paths } from "./platform-paths.js";
import { retry, tryOr } from "./pure.js";

// How long a tab must want the same place before it moves, and how long a moved tab then stays put.
export const STEADY_MS = 30_000;
export const SETTLE_MS = 120_000;
// How long a folder's repo is trusted before git is asked again, and how many folders are asked per look.
export const REPO_TTL_MS = 60_000;
const ASKS_PER_LOOK = 8;

const trim = (path) => (String(path ?? "").length > 1 ? paths.normalize(path) : String(path ?? ""));
// One place: a repo (its top), else a folder outside any repo, on one machine.
export const placeOf = (on, repo, cwd) => JSON.stringify(repo ? [on ?? null, "repo", trim(repo)] : [on ?? null, "folder", trim(cwd)]);

// Each tab's live folder: its first pane with one (as placesOf reads it).
export function tabFolders(ps) {
  return new Map(ps.filter((p) => p.cwd).toReversed().map((p) => [p.tab, p.cwd]));
}

// The tabs in a space that is not their place's, each with where it goes: `to` an open space at its place, or
// null for a new space at `folder`. `repoAt(on, cwd)`: the repo top, "" outside one, undefined while not known
// (that tab, or a space whose own place is not known, is left for a later look). `skip`: tab ids to leave alone.
export function misplacedTabs(sp, ps, repoAt, { skip = new Set() } = {}) {
  const cwdOf = tabFolders(ps);
  const known = (on, cwd) => { const repo = repoAt(on, cwd); return repo === undefined ? null : { repo, place: placeOf(on, repo, cwd) }; };
  const homes = sp.map((s) => {
    const on = s.machine ?? null;
    const anchor = (s.tabs ?? []).find((t) => cwdOf.get(t.id));
    const at = anchor ? known(on, cwdOf.get(anchor.id)) : null;
    return { s, on, anchor: anchor?.id ?? null, place: at?.place ?? null };
  });
  // The first space you didn't name at each place takes that place's tabs.
  const target = new Map(homes.filter((h) => h.place && !h.s.named).toReversed().map((h) => [h.place, h.s.id]));
  // Looking at it: the shown tab of a space a window shows.
  const shown = (s, t) => t.active && (s.active || Boolean(s.window));
  return homes.filter((h) => h.place && !h.s.named).flatMap(({ s, on, anchor, place }) => (s.tabs ?? [])
    .filter((t) => t.id !== anchor && !skip.has(t.id) && !shown(s, t) && cwdOf.get(t.id))
    .flatMap((t) => {
      const cwd = cwdOf.get(t.id), at = known(on, cwd);
      if (!at || at.place === place) return [];
      const to = target.get(at.place) ?? null;
      return [{ tab: t.id, from: s.id, to, place: at.place, folder: at.repo || trim(cwd), machine: on }];
    }));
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
}

// Each folder's repo top: the nearest folder with a .git (a directory, or a worktree's file), found with the
// runtime's own file checks, so the sidebar starts no process for it. Kept REPO_TTL_MS. Mods read inside home
// only: home itself is never a repo here, as Herdr names spaces (a dotfiles repo would pull every session started
// at home into it), and a folder outside home is a place of its own. Another computer's folders can't be read
// from here: their tabs stay where they are.
export class Repos {
  constructor(home) { this.home = trim(home); this.known = new Map(); this.asking = new Set(); }
  inside(cwd) { return Boolean(this.home) && cwd !== this.home && paths.within(cwd, this.home); }
  at(on, cwd) {
    if (on) return undefined;
    const c = trim(cwd);
    if (!this.inside(c)) return "";
    return this.known.get(c)?.repo;
  }
  // Looks again at this computer's folders in `wanted` ([on, cwd]) not known, or known for longer than REPO_TTL_MS.
  async ask(wanted, now = Date.now()) {
    const local = [...new Set(wanted.filter(([on]) => !on).map(([, cwd]) => trim(cwd)))].filter((c) => this.inside(c));
    const due = local.filter((c) => !this.asking.has(c) && !(now - (this.known.get(c)?.at ?? -Infinity) < REPO_TTL_MS)).slice(0, ASKS_PER_LOOK);
    await Promise.all(due.map(async (c) => {
      this.asking.add(c);
      try { this.known.set(c, { repo: await this.topOf(c), at: now }); } finally { this.asking.delete(c); }
    }));
    return due.length;
  }
  async topOf(dir) {
    if (!this.inside(dir)) return "";
    return (await exists(paths.join(dir, ".git")).catch(() => false)) ? dir : this.topOf(paths.dirname(dir));
  }
}

// Whether a tab is still in space `from` and nobody is looking at it: asked again just before it moves, since
// you may have clicked it since the look that chose the move.
export function stillMovable(sp, tab, from) {
  const s = sp.find((x) => x.id === from);
  const t = s?.tabs?.find((x) => x.id === tab);
  return Boolean(t) && !(t.active && (s.active || Boolean(s.window)));
}

// A tab into an open space, after the others.
export function moveInto(m) {
  if (stillMovable(spaces(), m.tab, m.from)) run("tab.move", { id: m.tab, space: m.to });
}

// A tab into a new space at its place: the space is made with a shell (Herdr makes none empty), the tab goes
// first, and the shell's tab closes only while it is provably untouched. Whatever happens, the space gives up its
// temporary name, so it is called after where its first terminal is, and one left with only its untouched shell
// closes. `sleep(ms)`: the caller's timer.
export async function moveIntoNew(m, sleep) {
  const tmp = `fleet-repo-${Math.random().toString(36).slice(2, 8)}`;
  const had = new Set(spaces().map((s) => s.id));
  const ours = () => spaces().find((s) => !had.has(s.id) && s.name === tmp) ?? null;
  run("space.new", { name: tmp, folder: m.folder, machine: m.machine ?? "", focus: false });
  try {
    const made = await retry(50, async () => { await sleep(100); return ours(); }, { done: Boolean });
    if (!made) throw new Error("Herdr did not make the space");
    if (!stillMovable(spaces(), m.tab, m.from)) throw new Error("the tab moved, closed or is shown now");
    run("tab.move", { id: m.tab, space: made.id, index: 1 });
    const landed = await retry(30, async () => { await sleep(100); return spaces().find((s) => s.id === made.id)?.tabs?.some((t) => t.id === m.tab) ?? false; }, { done: Boolean });
    if (!landed) throw new Error("the tab did not move");
    return made.id;
  } finally {
    // A space Herdr made late is found by its temporary name too.
    const left = ours();
    if (left) {
      run("space.rename", { id: left.id, name: "" });
      const starter = (left.tabs ?? []).find((t) => t.id !== m.tab);
      if (starter && (await untouched(starter.id))) run("tab.close", { id: starter.id });
    }
  }
}

// A tab with one pane whose shell is in front and has run nothing: nobody has used it. Anything not known is used.
async function untouched(tabId) {
  const ps = panes().filter((q) => q.tab === tabId);
  if (ps.length !== 1 || !ps[0].terminal) return false;
  const got = await hc(["get", ps[0].terminal, "--json"]).catch(() => null);
  const x = got?.code === 0 ? tryOr(() => JSON.parse(got.stdout)) : null;
  return Boolean(x) && x.state === "live" && Boolean(x.pid) && x.foreground?.pid === x.pid && !x.turn;
}

// Tabs you moved to another space yourself (Herdr's own tab move, a drag): a tab seen in one space and later in
// another that this mod did not move. They stay where you put them while they live.
export class ByHand {
  constructor() { this.at = new Map(); this.kept = new Set(); this.ours = new Map(); }
  // Ours: a move this mod made (or tried), so its new space is not taken for yours. A move to a new space lands
  // seconds later: it stays ours until seen, or for STEADY_MS.
  mine(tab, now) { this.ours.set(tab, now); }
  look(sp, now) {
    const where = new Map(sp.flatMap((s) => (s.tabs ?? []).map((t) => [t.id, s.id])));
    for (const [tab, space] of where) {
      const was = this.at.get(tab);
      if (!was || was === space) continue;
      if (this.ours.has(tab)) this.ours.delete(tab);
      else this.kept.add(tab);
    }
    for (const [tab, at] of this.ours) if (now - at >= STEADY_MS) this.ours.delete(tab);
    for (const tab of this.kept) if (!where.has(tab)) this.kept.delete(tab);
    this.at = where;
    return this.kept;
  }
}
