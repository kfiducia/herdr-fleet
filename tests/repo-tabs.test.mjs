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

test("Tabs in another repo than their space's first tab move to that repo's space; the first tab stays", async () => {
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
  assert.equal(r.at(null, "/opt/src"), "", "outside home: a folder of its own, not read");
  assert.equal(r.at("box", "/home/me/app"), undefined, "another computer's folders are not read from here");
  assert.equal(looked.some((p) => p === "/home/me/.git" || p.startsWith("/opt")), false);
  const before = looked.length;
  await r.ask([[null, "/home/me/app/src/x"]], 1000);
  assert.equal(looked.length, before, "a folder looked at recently is not looked at again");
});
