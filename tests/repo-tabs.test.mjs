// A session's tab goes to the space of the repo it works in now, so the sidebar groups sessions by repo.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";

const lib = () => load("fleet-spaces/repo-tabs.js", ["misplacedTabs", "Steady", "Repos", "placeOf", "STEADY_MS", "SETTLE_MS"]);
const HOME = "/Users/me";
const REPOS = { "/Users/me/app": "/Users/me/app", "/Users/me/app/src": "/Users/me/app", "/Users/me/fleet": "/Users/me/fleet", "/Users/me/wt/fix": "/Users/me/wt/fix" };
// Folders outside a repo answer ""; a folder git was not asked about yet answers undefined.
const repoAt = (_on, cwd) => (cwd === "/Users/me/unknown" ? undefined : REPOS[cwd] ?? "");
const tab = (id, more = {}) => ({ id, active: false, ...more });
const space = (id, tabs, more = {}) => ({ id, name: "~", named: false, machine: null, active: false, tabs, ...more });
const pane = (tab, cwd) => ({ pane: `p-${tab}`, tab, terminal: `t-${tab}`, cwd });
const moves = (list) => clone(list.map((m) => [m.tab, m.to, m.folder]));

test("Tabs in another repo than most of their space move to that repo's space; a tie goes to the earliest tab", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("home", [tab("a"), tab("b"), tab("c")]), space("app", [tab("d")]), space("fleet", [tab("e")])];
  const ps = [pane("a", HOME), pane("b", "/Users/me/app/src"), pane("c", "/Users/me/fleet"), pane("d", "/Users/me/app"), pane("e", "/Users/me/fleet")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [["b", "app", "/Users/me/app"], ["c", "fleet", "/Users/me/fleet"]],
    "a subfolder of a repo belongs to the repo's space");
});

test("A repo with no space gets a new one at its top; a folder outside any repo is a place of its own", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("mixed", [tab("a"), tab("b"), tab("c")])];
  const ps = [pane("a", "/Users/me/app"), pane("b", "/Users/me/app/src"), pane("c", "/Users/me/fleet")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [["c", null, "/Users/me/fleet"]]);
  const home = [space("h", [tab("a")]), space("x", [tab("b"), tab("c")])];
  const out = [pane("a", HOME), pane("b", "/Users/me/app"), pane("c", "/Users/me/notes")];
  assert.deepEqual(moves(misplacedTabs(home, out, repoAt)), [["c", null, "/Users/me/notes"]], "~/notes is not ~: its own place");
});

test("A worktree is its own place, not its main checkout's", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("app", [tab("a"), tab("b")]), space("fix", [tab("c")])];
  const ps = [pane("a", "/Users/me/app"), pane("b", "/Users/me/wt/fix"), pane("c", "/Users/me/wt/fix")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [["b", "fix", "/Users/me/wt/fix"]]);
});

test("Spaces you named, the tab you are looking at, skipped tabs and folders not known yet stay put", async () => {
  const { misplacedTabs } = await lib();
  const sp = [
    space("named", [tab("a"), tab("b")], { named: true, name: "Ops" }),
    space("shown", [tab("c"), tab("d", { active: true }), tab("e"), tab("f")], { active: true }),
    space("other-window", [tab("g"), tab("h", { active: true })], { window: "w2" }),
    space("app", [tab("i")]),
  ];
  const ps = [pane("a", HOME), pane("b", "/Users/me/app"), pane("c", HOME), pane("d", "/Users/me/app"), pane("e", "/Users/me/app"),
    pane("f", "/Users/me/unknown"), pane("g", HOME), pane("h", "/Users/me/app"), pane("i", "/Users/me/app")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt, { skip: new Set(["e"]) })), []);
});

test("A named space is never a target: a new space is made instead", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("named", [tab("a")], { named: true }), space("h", [tab("b"), tab("c")])];
  const ps = [pane("a", "/Users/me/app"), pane("b", HOME), pane("c", "/Users/me/app")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [["c", null, "/Users/me/app"]]);
});

test("A space whose own place is not known yet moves nothing, and other computers' tabs stay on their computer", async () => {
  const { misplacedTabs } = await lib();
  const unknown = [space("u", [tab("a"), tab("b")]), space("app", [tab("c")])];
  assert.deepEqual(moves(misplacedTabs(unknown, [pane("a", "/Users/me/unknown"), pane("b", "/Users/me/app"), pane("c", "/Users/me/app")], repoAt)), []);
  const sp = [space("r", [tab("a"), tab("b")], { machine: "box" }), space("app", [tab("c")])];
  const ps = [pane("a", HOME), pane("b", "/Users/me/app"), pane("c", "/Users/me/app")];
  assert.deepEqual(clone(misplacedTabs(sp, ps, repoAt).map((m) => [m.tab, m.to, m.machine])), [["b", null, "box"]],
    "the same path on another computer is another place");
  assert.deepEqual(clone(misplacedTabs(sp, ps, (on, cwd) => (on ? undefined : repoAt(on, cwd)))), [], "unread there: nothing moves");
});

test("Steady: a move is due once its tab has wanted the same place for STEADY_MS, and a moved tab settles", async () => {
  const { Steady, STEADY_MS, SETTLE_MS, placeOf } = await lib();
  const s = new Steady();
  const want = (place) => [{ tab: "b", place: placeOf(null, place, place) }];
  assert.deepEqual(clone(s.due(want("/a"), 0)), []);
  assert.deepEqual(clone(s.due(want("/b"), STEADY_MS)), [], "it changed its mind: the wait starts again");
  assert.equal(s.due(want("/b"), 2 * STEADY_MS).length, 1);
  s.done("b", 2 * STEADY_MS);
  assert.deepEqual(clone(s.due(want("/a"), 2 * STEADY_MS + STEADY_MS)), [], "just moved: it stays put");
  assert.equal(s.due(want("/a"), 2 * STEADY_MS + SETTLE_MS).length, 1);
});

test("Repos: the nearest .git up to home, never home itself, nothing outside home, no process", async () => {
  const gits = new Set(["/home/me/.git", "/home/me/app/.git", "/home/me/wt/fix/.git"]);
  const looked = [];
  const { Repos } = await load("fleet-spaces/repo-tabs.js", ["Repos"], {
    exists: async (path) => { looked.push(path); return gits.has(path); },
    exec: async () => { throw new Error("no process for a repo lookup"); },
  });
  const r = new Repos("/home/me");
  assert.equal(r.at(null, "/home/me/app/src/x"), undefined, "not looked at yet");
  await r.ask([[null, "/home/me"], [null, "/home/me/app/src/x"], [null, "/home/me/wt/fix"], [null, "/home/me/notes"], [null, "/opt/src"], ["box", "/home/me/app"]], 0);
  assert.equal(r.at(null, "/home/me/app/src/x"), "/home/me/app");
  assert.equal(r.at(null, "/home/me/wt/fix"), "/home/me/wt/fix", "a worktree's .git file makes it its own top");
  assert.equal(r.at(null, "/home/me/notes"), "", "home's dotfiles repo does not count");
  assert.equal(r.at(null, "/home/me"), "");
  assert.equal(r.at(null, "/opt/src"), undefined, "outside home: not read, so its tab stays where it is");
  assert.equal(r.at("box", "/home/me/app"), undefined, "another computer's folders are not read from here");
  assert.equal(looked.some((p) => p === "/home/me/.git" || p.startsWith("/opt")), false);
  const before = looked.length;
  await r.ask([[null, "/home/me/app/src/x"]], 1000);
  assert.equal(looked.length, before, "a folder looked at recently is not looked at again");
});

// A small Herdr: spaces with tabs, each tab one pane whose terminal answers `hc get` from `term`.
function fakeHerdr({ moveLands = true, makesSpace = true, term = (t) => ({ state: "live", pid: 9, foreground: { pid: 9, cwd: "/Users/me/app" }, turn: 0, t }) } = {}) {
  const state = { spaces: [space("home", [tab("a", { active: true }), tab("b")], { active: true })], calls: [], n: 0 };
  const find = (id) => state.spaces.find((s) => s.id === id);
  const host = {
    spaces: () => clone(state.spaces),
    panes: () => state.spaces.flatMap((s) => s.tabs.map((t) => ({ pane: `p-${t.id}`, tab: t.id, terminal: `t-${t.id}`, cwd: HOME }))),
    hc: async (args) => ({ code: 0, stdout: JSON.stringify(term(args[1])), stderr: "" }),
    run: (name, args) => {
      state.calls.push([name, args]);
      if (name === "space.new" && makesSpace) { state.n += 1; state.spaces.push(space(`new${state.n}`, [tab(`starter${state.n}`, { active: true })], { name: args.name, named: true })); }
      if (name === "tab.move" && moveLands) {
        const from = state.spaces.find((s) => s.tabs.some((t) => t.id === args.id));
        const moved = from.tabs.find((t) => t.id === args.id);
        from.tabs = from.tabs.filter((t) => t.id !== args.id);
        find(args.space).tabs = [moved, ...find(args.space).tabs];
      }
      if (name === "tab.close") state.spaces.forEach((s) => { s.tabs = s.tabs.filter((t) => t.id !== args.id); });
      if (name === "space.rename") Object.assign(find(args.id), { name: args.name || "auto", named: Boolean(args.name) });
    },
  };
  return { state, host };
}
const sleep = async () => {};
const MOVE = { tab: "b", from: "home", to: null, folder: "/Users/me/app", machine: null };
const names = (calls) => calls.map(([name]) => name);
const mover = (host) => load("fleet-spaces/repo-tabs.js", ["moveIntoNew"], host);
// Make the space, move the tab, drop the temporary name, close the starter shell.
const FULL_RUN = ["space.new", "tab.move", "space.rename", "tab.close"];

test("A new space: the tab goes first, the space loses its temporary name and its untouched shell closes", async () => {
  const { state, host } = fakeHerdr();
  const { moveIntoNew } = await mover(host);
  assert.equal(await moveIntoNew(MOVE, sleep), "new1");
  assert.deepEqual(names(state.calls), FULL_RUN);
  assert.deepEqual(clone(state.spaces.find((s) => s.id === "new1")), space("new1", [tab("b")], { name: "auto" }));
});

test("A move that fails still renames the space it made and closes its untouched shell: no fleet-repo-* left", async () => {
  const { state, host } = fakeHerdr({ moveLands: false });
  const { moveIntoNew } = await mover(host);
  await assert.rejects(moveIntoNew(MOVE, sleep), /did not move/);
  assert.deepEqual(names(state.calls), FULL_RUN);
  assert.equal(state.spaces.find((s) => s.id === "new1").named, false);
  assert.equal(state.spaces.find((s) => s.id === "home").tabs.length, 2, "your tab is where it was");
});

test("A tab you clicked while the space was being made is not moved, and a shell anyone touched is never closed", async () => {
  const shown = fakeHerdr();
  const { moveIntoNew } = await load("fleet-spaces/repo-tabs.js", ["moveIntoNew"], shown.host);
  shown.state.spaces[0].tabs = [tab("a"), tab("b", { active: true })];
  await assert.rejects(moveIntoNew(MOVE, sleep), /shown now/);
  assert.equal(names(shown.state.calls).includes("tab.move"), false);
  for (const term of [(t) => ({ state: "live", pid: 9, foreground: { pid: 12 }, turn: 0, t }), (t) => ({ state: "live", pid: 9, turn: 0, t }), (t) => ({ state: "live", pid: 9, foreground: { pid: 9, cwd: "/Users/me/app" }, turn: 2, t }), (t) => ({ state: "live", pid: 9, foreground: { pid: 9, cwd: "/Users/me/app/src" }, turn: 0, t })]) {
    const used = fakeHerdr({ term });
    const lib = await load("fleet-spaces/repo-tabs.js", ["moveIntoNew"], used.host);
    await lib.moveIntoNew(MOVE, sleep);
    assert.equal(names(used.state.calls).includes("tab.close"), false, "a job in front, nothing known, a turn run or a cd: kept");
  }
});

test("A move into an open space is asked again: a tab shown now stays", async () => {
  const { state, host } = fakeHerdr();
  const { moveInto } = await load("fleet-spaces/repo-tabs.js", ["moveInto"], host);
  state.spaces.push(space("app", [tab("c")]));
  const asked = [];
  assert.equal(moveInto({ ...MOVE, to: "app" }, () => asked.push("b")), true);
  assert.deepEqual(names(state.calls), ["tab.move"]);
  state.spaces[0].tabs = [tab("a"), tab("d", { active: true })];
  assert.equal(moveInto({ ...MOVE, tab: "d", to: "app" }, () => asked.push("d")), false);
  assert.deepEqual(names(state.calls), ["tab.move"]);
  assert.deepEqual(asked, ["b"], "a skipped move is not noted as one");
});

test("The starter shell stays when you came to its space, and a leftover temporary space is tidied later", async () => {
  const shown = fakeHerdr();
  shown.host.run = ((inner) => (name, args) => { inner(name, args); if (name === "tab.move") shown.state.spaces.find((s) => s.id === "new1").active = true; })(shown.host.run);
  await (await mover(shown.host)).moveIntoNew(MOVE, sleep);
  assert.equal(names(shown.state.calls).includes("tab.close"), false, "you are looking at the new space");
  const { state, host } = fakeHerdr();
  const { Leftovers, LEFTOVER_MS } = await load("fleet-spaces/repo-tabs.js", ["Leftovers", "LEFTOVER_MS"], host);
  state.spaces.push(space("late", [tab("s9")], { name: "fleet-repo-ab12cd", named: true, folder: "/Users/me/other" }));
  state.spaces.push(space("late2", [tab("s8")], { name: "fleet-repo-cd34ef", named: true, folder: "/Users/me/app" }));
  const seen = new Leftovers();
  assert.equal(await seen.sweep(clone(state.spaces), 0, false), 0, "just seen: a move may still be making it");
  assert.equal(await seen.sweep(clone(state.spaces), LEFTOVER_MS, true), 0, "a move is busy");
  assert.equal(await seen.sweep(clone(state.spaces), LEFTOVER_MS, false), 2);
  assert.deepEqual(clone(state.calls), [["space.rename", { id: "late", name: "" }], ["space.rename", { id: "late2", name: "" }], ["tab.close", { id: "s8" }]],
    "both renamed; only the shell still where its space starts terminals closes");
  assert.equal(state.spaces.find((s) => s.id === "late").named, false);
});

test("A space is at the place most of its tabs are: the one that wandered off moves, even its first tab", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("app", [tab("a"), tab("b"), tab("c")])];
  const ps = [pane("a", "/Users/me/fleet"), pane("b", "/Users/me/app"), pane("c", "/Users/me/app/src")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [["a", null, "/Users/me/fleet"]]);
});

test("A tab whose panes are at different places stays, and so does every tab of a space with one not known", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("app", [tab("a"), tab("b")])];
  const ps = [pane("a", "/Users/me/app"), { ...pane("b", HOME), pane: "p-b1" }, { ...pane("b", "/Users/me/app"), pane: "p-b2" }];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [], "a side shell at home beside an agent in the repo");
  const agree = [pane("a", "/Users/me/app"), { ...pane("b", "/Users/me/fleet"), pane: "p-b1" }, { ...pane("b", "/Users/me/fleet"), pane: "p-b2" }];
  assert.deepEqual(moves(misplacedTabs(sp, agree, repoAt)), [["b", null, "/Users/me/fleet"]]);
});

test("ByHand: a tab moved by none of the windows' sidebars is yours; theirs, even late, are not", async () => {
  const { ByHand, STEADY_MS } = await load("fleet-spaces/repo-tabs.js", ["ByHand", "STEADY_MS"]);
  const store = { v: undefined };
  const ours = { get: () => store.v, set: (v) => { store.v = v; } };
  const h = new ByHand(ours), other = new ByHand(ours);
  const at = (pairs) => pairs.map(([id, tabs]) => space(id, tabs.map((t) => tab(t))));
  const before = at([["s1", ["a", "b"]], ["s2", ["c"]]]);
  h.look(before, 0); other.look(before, 0);
  other.mine("b", 0);
  h.look(before, 1000);
  const after = at([["s1", ["a"]], ["s2", ["c", "b"]]]);
  assert.deepEqual(clone(h.look(after, 3000)), [], "another window's move, landed a look later");
  assert.deepEqual(clone(other.look(after, 3000)), []);
  assert.deepEqual(clone(h.look(at([["s1", ["a", "c"]], ["s2", ["b"]]]), 4000)), ["c"], "you dragged c");
  other.mine("a", 5000);
  h.look(at([["s1", ["a", "c"]], ["s2", ["b"]]]), 5000 + STEADY_MS);
  assert.deepEqual(clone(h.look(at([["s2", ["b", "a"]], ["s1", ["c"]]]), 6000 + STEADY_MS)), ["a"], "asked long ago: a move now is yours");
});
