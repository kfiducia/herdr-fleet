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
  const { Repos: Shut } = await load("fleet-spaces/repo-tabs.js", ["Repos"], { exists: async () => { throw new Error("not allowed"); } });
  const shut = new Shut("/home/me");
  await shut.ask([[null, "/home/me/Documents/app/src"]], 0);
  assert.equal(shut.at(null, "/home/me/Documents/app/src"), undefined, "a folder that can't be read is not known, so it is not split from its repo");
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

test("A move that fails still renames the space it made, and closes nothing: no fleet-repo-* left, no shell lost", async () => {
  const { state, host } = fakeHerdr({ moveLands: false });
  const { moveIntoNew } = await mover(host);
  await assert.rejects(moveIntoNew(MOVE, sleep), /did not move/);
  assert.deepEqual(names(state.calls), ["space.new", "tab.move", "space.rename"]);
  assert.equal(state.spaces.find((s) => s.id === "new1").named, false);
  assert.equal(state.spaces.find((s) => s.id === "home").tabs.length, 2, "your tab is where it was");
});

test("Only the starter closes, and only beside the tab that landed: a third tab in the space keeps both", async () => {
  const crowded = fakeHerdr();
  crowded.host.run = ((inner) => (name, args) => { inner(name, args); if (name === "tab.move") crowded.state.spaces.find((s) => s.id === "new1").tabs.push(tab("yours")); })(crowded.host.run);
  await (await mover(crowded.host)).moveIntoNew(MOVE, sleep);
  assert.deepEqual(names(crowded.state.calls), ["space.new", "tab.move", "space.rename"]);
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

test("The starter shell stays when you came to its space, and a leftover temporary space is renamed later, once, closing nothing", async () => {
  const shown = fakeHerdr();
  shown.host.run = ((inner) => (name, args) => { inner(name, args); if (name === "tab.move") shown.state.spaces.find((s) => s.id === "new1").active = true; })(shown.host.run);
  await (await mover(shown.host)).moveIntoNew(MOVE, sleep);
  assert.equal(names(shown.state.calls).includes("tab.close"), false, "you are looking at the new space");
  const { state, host } = fakeHerdr();
  const { Leftovers, LEFTOVER_MS } = await load("fleet-spaces/repo-tabs.js", ["Leftovers", "LEFTOVER_MS"], host);
  state.spaces.push(space("late", [tab("s9")], { name: "fleet-repo-tmp-ab12cd", named: true, folder: "/Users/me/other" }));
  state.spaces.push(space("late2", [tab("s8")], { name: "fleet-repo-tmp-cd34ef", named: true, folder: "/Users/me/app" }));
  const seen = new Leftovers();
  assert.equal(seen.sweep(clone(state.spaces), 0, false), 0, "just seen: a move may still be making it");
  assert.equal(seen.sweep(clone(state.spaces), LEFTOVER_MS, true), 0, "a move is busy");
  const before = clone(state.spaces);
  assert.equal(seen.sweep(before, LEFTOVER_MS, false), 2);
  assert.deepEqual(clone(state.calls), [["space.rename", { id: "late", name: "" }], ["space.rename", { id: "late2", name: "" }]],
    "both renamed; their tabs stay, as a leftover space can't tell its shell from yours");
  assert.equal(seen.sweep(before, 2 * LEFTOVER_MS, false), 0, "a name that didn't go is not asked again");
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
  const { ByHand, OURS_MS } = await load("fleet-spaces/repo-tabs.js", ["ByHand", "OURS_MS"]);
  const store = {};
  const ours = { get: (tab) => store[tab], set: (tab, v) => { store[tab] = v; } };
  const h = new ByHand(ours), other = new ByHand(ours);
  const at = (pairs) => pairs.map(([id, tabs]) => space(id, tabs.map((t) => tab(t))));
  const before = at([["s1", ["a", "b"]], ["s2", ["c"]]]);
  h.look(before, 0); other.look(before, 0);
  other.mine("b", 0, "s2");
  h.look(before, 1000);
  const after = at([["s1", ["a"]], ["s2", ["c", "b"]]]);
  assert.deepEqual(clone(h.look(after, 3000)), [], "another window's move, landed a look later");
  assert.deepEqual(clone(other.look(after, 3000)), []);
  assert.deepEqual(clone(h.look(at([["s1", ["a", "c", "b"]]]), 4000)), ["c", "b"], "you dragged c, and dragged b back right after: both yours");
  other.mine("a", 5000, "s2");
  h.look(at([["s1", ["a", "c"]], ["s2", ["b"]]]), 5000 + OURS_MS);
  assert.deepEqual(clone(h.look(at([["s2", ["b", "a"]], ["s1", ["c"]]]), 6000 + OURS_MS)), ["a"], "asked long ago: a move now is yours");
});

// The sidebar's own placeTabs, over a small Herdr whose repos are already known.
const tabMove = (...args) => () => [{ name: "tab.move", about: "", args: args.map((name) => ({ name, required: false })) }];
async function sidebar(spacesNow, commands = tabMove("id", "index", "by", "space")) {
  const state = { calls: [], labels: [], store: {}, spaces: spacesNow };
  const { Spaces } = await load("fleet-spaces/main.js", ["Spaces"], {
    commands, menu: ({ items }) => { state.menu = items; return null; }, spaces: () => clone(state.spaces), panes: () => [], terminals: () => clone(state.terminals ?? []),
    shared: (k) => state.store[k], setShared: (k, v) => { state.store[k] = v; },
    run: (name, args) => state.calls.push([name, args]),
    hc: async (args) => { state.labels.push(args); return { code: 0, stdout: "", stderr: "" }; },
    home: () => HOME,
  });
  const view = new Spaces();
  Object.assign(view, { repoTabs: true, repos: { ask: async () => 0, at: repoAt }, chosenProject: () => null });
  const look = (now, active = true) => {
    const sp = clone(state.spaces);
    const ps = sp.flatMap((s) => s.tabs.map((t) => pane(t.id, t.cwd)));
    view.placeTabs(sp, ps, now, active, { spawn() { throw new Error("no new space in this test"); }, sleep: async () => {} });
  };
  return { state, view, look };
}

test("placeTabs: only the window in front moves, and a tab you just dragged is not moved back on the same look", async () => {
  const { STEADY_MS } = await lib();
  const start = () => [space("home", [tab("a", { cwd: "/Users/me/app" }), tab("b", { cwd: "/Users/me/fleet" })]), space("fleet", [tab("c", { cwd: "/Users/me/fleet" })]), space("app2", [tab("d", { cwd: "/Users/me/wt/fix" })])];
  const behind = await sidebar(start());
  behind.look(0, false); behind.look(STEADY_MS, false);
  assert.deepEqual(behind.state.calls, [], "a window behind moves nothing");
  const front = await sidebar(start());
  front.look(0); front.look(STEADY_MS);
  assert.deepEqual(clone(front.state.calls), [["tab.move", { id: "b", space: "fleet" }]], "b has been in fleet for 30 s");
  const yours = await sidebar(start());
  yours.look(0);
  yours.state.spaces = [space("home", [tab("a", { cwd: "/Users/me/app" })]), space("fleet", [tab("c", { cwd: "/Users/me/fleet" })]), space("app2", [tab("d", { cwd: "/Users/me/wt/fix" }), tab("b", { cwd: "/Users/me/fleet" })])];
  yours.look(STEADY_MS);
  assert.deepEqual(yours.state.calls, [], "you put b beside d: it stays, though it waited long enough");
  assert.deepEqual(clone(yours.state.labels), [["label", "t-b", "fleet.stay=1"]]);
  const lone = await sidebar([space("home", [tab("a", { cwd: "/Users/me/app" }), tab("b", { cwd: "/Users/me/fleet" })])]);
  lone.look(0); lone.look(STEADY_MS);
  assert.equal(lone.view.placingTab, false, "b needs a new space; a spawn that throws does not leave that stuck as busy");
  yours.look(STEADY_MS + 1000);
  assert.equal(yours.state.labels.length, 1, "the label is not asked for again at once");
  yours.look(2 * STEADY_MS + 1000);
  assert.equal(yours.state.labels.length, 2, "a label that didn't land is asked for again");
  yours.state.terminals = [{ address: "t-b", labels: { "fleet.stay": "1" } }];
  yours.look(4 * STEADY_MS);
  assert.equal(yours.state.labels.length, 2, "landed: not asked again");
});

test("A space with a folder not known still takes its repo's tabs: no second space for the repo", async () => {
  const { misplacedTabs } = await lib();
  const sp = [space("app", [tab("a"), tab("u")]), space("home", [tab("h"), tab("c")])];
  const ps = [pane("a", "/Users/me/app"), pane("u", "/Users/me/unknown"), pane("h", HOME), pane("c", "/Users/me/app/src")];
  assert.deepEqual(moves(misplacedTabs(sp, ps, repoAt)), [["c", "app", "/Users/me/app"]], "c joins app; app's own tabs stay, as u is not known");
});

test("Only names this code makes are cleaned up, and Windows folders match whatever their case", async () => {
  const { TEMP, placeOf, Repos } = await load("fleet-spaces/repo-tabs.js", ["TEMP", "placeOf", "Repos"], { exists: async (p) => p.toLowerCase() === "c:\\users\\me\\app\\.git" });
  assert.equal(TEMP.test("fleet-repo-tmp-ab12cd"), true);
  for (const name of ["fleet-repo-tools", "fleet-repo-x", "fleet-repo-tmp-mine-too"]) assert.equal(TEMP.test(name), false, `${name} is yours`);
  assert.equal(placeOf(null, "C:\\Users\\Me\\App", ""), placeOf(null, "c:\\users\\me\\app", ""));
  const r = new Repos("C:\\Users\\me");
  assert.equal(r.at(null, "c:\\users\\me"), "", "home spelled another way is still home");
  await r.ask([[null, "c:\\Users\\me\\app\\src"]], 0);
  assert.equal(r.at(null, "C:\\Users\\me\\app\\src").toLowerCase(), "c:\\users\\me\\app");
});

test("A leftover whose rename fails does not stop the look and is tried again", async () => {
  const calls = [];
  const { Leftovers, LEFTOVER_MS } = await load("fleet-spaces/repo-tabs.js", ["Leftovers", "LEFTOVER_MS"], { run: (name, args) => { calls.push(args.id); if (args.id === "gone") throw new Error("no space"); } });
  const sp = [space("gone", [tab("x")], { name: "fleet-repo-tmp-aaaaaa", named: true }), space("late", [tab("y")], { name: "fleet-repo-tmp-bbbbbb", named: true })];
  const l = new Leftovers();
  l.sweep(sp, 0, false);
  assert.equal(l.sweep(sp, LEFTOVER_MS, false), 1);
  assert.equal(l.sweep(sp, 2 * LEFTOVER_MS, false), 0, "the one renamed is not asked again");
  assert.deepEqual(clone(calls), ["gone", "late", "gone"], "the one that failed is");
});

test("Two spaces at one repo become one while the later is off screen; one you look at, a tab you placed and a guessed place stay", async () => {
  const { misplacedTabs } = await lib();
  const off = [space("mobile", [tab("a"), tab("b")]), space("home", [tab("h")]), space("mobile2", [tab("c"), tab("d", { active: true })])];
  const ps = [pane("a", "/Users/me/app"), pane("b", "/Users/me/app/src"), pane("h", HOME), pane("c", "/Users/me/app"), pane("d", "/Users/me/app")];
  assert.deepEqual(moves(misplacedTabs(off, ps, repoAt)), [["c", "mobile", "/Users/me/app"], ["d", "mobile", "/Users/me/app"]], "both join the first app space");
  for (const shown of [{ active: true }, { window: "w2" }]) {
    const on = off.map((s) => (s.id === "mobile2" ? { ...s, ...shown } : s));
    assert.deepEqual(moves(misplacedTabs(on, ps, repoAt)), [], "a second space on screen, in this window or another, is left whole");
  }
  assert.deepEqual(moves(misplacedTabs(off, ps, repoAt, { skip: new Set(["c"]) })), [["d", "mobile", "/Users/me/app"]], "a tab you placed there yourself stays");
  const guess = [pane("a", "/Users/me/app"), pane("b", "/Users/me/unknown"), pane("h", HOME), pane("c", "/Users/me/app"), pane("d", "/Users/me/app")];
  assert.deepEqual(moves(misplacedTabs(off, guess, repoAt)), [], "the first space has a folder not known: nothing joins it");
});

test("A Herdr that can't take a tab to another space gets no moves and no new spaces, and the Sort menu doesn't offer it", async () => {
  const { STEADY_MS } = await lib();
  const start = () => [space("home", [tab("a", { cwd: HOME }), tab("b", { cwd: "/Users/me/fleet" }), tab("c", { cwd: "/Users/me/app" })]), space("fleet", [tab("d", { cwd: "/Users/me/fleet" })])];
  const offered = ({ view, state }) => {
    state.menu = null;
    view.sortMenu({ ...view.looks().header, view: "spaces" });
    return state.menu.some((item) => item.label === "Move sessions to their repo");
  };
  for (const commands of [tabMove("id", "index", "by"), () => [], () => { throw new Error("no list"); }]) {
    const official = await sidebar(start(), commands);
    for (const now of [0, STEADY_MS, 2 * STEADY_MS]) official.look(now);
    assert.deepEqual(official.state.calls, []);
    assert.ok(!official.view.placingTab, "no new space is started either");
    assert.equal(offered(official), false);
  }
  const fork = await sidebar(start());
  fork.look(0); fork.look(STEADY_MS);
  assert.deepEqual(clone(fork.state.calls), [["tab.move", { id: "b", space: "fleet" }]]);
  assert.equal(offered(fork), true);
});

test("placeTabs joins a second space through tab.move and records it as its own move", async () => {
  const { STEADY_MS } = await lib();
  const two = await sidebar([space("app", [tab("a", { cwd: "/Users/me/app" })]), space("home", [tab("h", { cwd: HOME })], { active: true }), space("app2", [tab("c", { cwd: "/Users/me/app" })])]);
  two.look(0); two.look(STEADY_MS);
  assert.deepEqual(clone(two.state.calls), [["tab.move", { id: "c", space: "app" }]]);
  assert.equal(two.state.store["fleet.repoMoves.c"]?.to, "app", "the move is the sidebar's, so it is not pinned as yours");
});
