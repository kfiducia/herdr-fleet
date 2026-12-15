// Spaces at one place show as one in the sidebar, and ⌘N adds a tab to the space already open where you are.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";

const lib = () => load("fleet-spaces/projects.js", ["mergePlaces", "newHere", "autoNamed"]);
const HOME = "/Users/me";
const at = (cwd, on = null) => ({ on, cwd, key: JSON.stringify([on, cwd]) });
const row = (id, name, cwd, more = {}) => ({ w: { id, name, machine: more.machine ?? null }, g: null, place: at(cwd, more.machine ?? null), tree: more.tree ?? null });
const shape = (rows) => clone(rows.map((r) => [r.w.id, r.joined ?? null, r.follows ?? null]));

test("Auto-named spaces at one folder join the first: ~ and the home folder's name alike", async () => {
  const { mergePlaces } = await lib();
  const rows = [row("a", "~", HOME), row("p", "fleet", "/Users/me/fleet"), row("b", "me", HOME), row("c", "~", HOME)];
  assert.deepEqual(shape(mergePlaces(rows)), [["a", ["b", "c"], null], ["b", null, "a"], ["c", null, "a"], ["p", null, null]],
    "the followers come right after their leader, the rest keep their order");
});

test("A space you named stays its own, and so does a space on another computer", async () => {
  const { mergePlaces } = await lib();
  const rows = [row("a", "~", HOME), row("caf", "Caffeine", HOME), row("r", "~", HOME, { machine: "twenty7" }), row("b", "~", HOME)];
  assert.deepEqual(shape(mergePlaces(rows)), [["a", ["b"], null], ["b", null, "a"], ["caf", null, null], ["r", null, null]]);
});

test("The spaces that join a leader come right under it, before its worktrees", async () => {
  const { mergePlaces } = await lib();
  const rows = [row("m", "fleet", "/Users/me/fleet"), row("wt", "fix", "/Users/me/.fleet/wt/fix", { tree: { last: true } }), row("x", "~", HOME), row("m2", "fleet", "/Users/me/fleet")];
  assert.deepEqual(shape(mergePlaces(rows)), [["m", ["m2"], null], ["m2", null, "m"], ["wt", null, null], ["x", null, null]]);
});

test("Nothing to join: the rows come back as they were", async () => {
  const { mergePlaces } = await lib();
  const rows = [row("a", "~", HOME), row("p", "fleet", "/Users/me/fleet")];
  assert.deepEqual(shape(mergePlaces(rows)), [["a", null, null], ["p", null, null]]);
  assert.deepEqual(clone(mergePlaces([])), []);
});

const space = (id, folder, more = {}) => ({ id, name: "~", folder, machine: more.machine ?? null, active: Boolean(more.active), tabs: [] });

test("⌘N: a new tab in the space you are in when it is at that folder", async () => {
  const { newHere } = await lib();
  const list = [space("a", HOME), space("b", HOME, { active: true })];
  assert.deepEqual(clone(newHere(list, { space: "b", cwd: HOME }, HOME)), [{ name: "tab.new", args: { space: "b", folder: HOME } }]);
});

test("⌘N: another space already open at that folder takes the tab, and is shown", async () => {
  const { newHere } = await lib();
  const list = [space("home", HOME), space("p", "/Users/me/fleet", { active: true })];
  assert.deepEqual(clone(newHere(list, { space: "p", cwd: HOME }, HOME)),
    [{ name: "space.select", args: { id: "home" } }, { name: "tab.new", args: { space: "home", folder: HOME } }]);
});

test("⌘N: a new space only when none is open at that folder; nothing focused means home", async () => {
  const { newHere } = await lib();
  const list = [space("p", "/Users/me/fleet", { active: true })];
  assert.deepEqual(clone(newHere(list, { space: "p", cwd: "/Users/me/other" }, HOME)), [{ name: "space.new", args: { folder: "/Users/me/other", machine: "" } }]);
  assert.deepEqual(clone(newHere(list, null, HOME)), [{ name: "space.new", args: { folder: HOME, machine: "" } }]);
  assert.deepEqual(clone(newHere([space("h", HOME)], null, HOME)), [{ name: "space.select", args: { id: "h" } }, { name: "tab.new", args: { space: "h", folder: HOME } }]);
});

test("⌘N on another computer stays on it, and never joins this computer's space at the same path", async () => {
  const { newHere } = await lib();
  const list = [space("local", HOME), space("r", HOME, { machine: "twenty7", active: true })];
  assert.deepEqual(clone(newHere(list, { space: "r", cwd: HOME }, HOME)), [{ name: "tab.new", args: { space: "r", folder: HOME } }]);
  const other = [space("local", HOME), space("r2", "/home/k/x", { machine: "twenty7", active: true })];
  assert.deepEqual(clone(newHere(other, { space: "r2", cwd: HOME }, HOME)), [{ name: "space.new", args: { folder: HOME, machine: "twenty7" } }]);
});

test("Drawn: three home spaces show one heading, every session under it, keys in screen order; a project keeps its own", async () => {
  const { loadSidebar, mountedState, withParts, recorder } = await import("./sidebar-fixtures.mjs");
  const home = (id, name, active = false) => ({ id, name, folder: HOME, machine: null, active, tabs: [{ id: `tab-${id}`, active: true }] });
  const spaces = [home("h1", "~", true), { id: "p", name: "fleet", folder: "/Users/me/fleet", machine: null, active: false, tabs: [{ id: "tab-p" }] }, home("h2", "me"), home("h3", "~")];
  const agent = (address, space, status) => ({ address, pane: `pn-${address}`, tab: `tab-${space}`, space, space_name: space, status, program: { agent: true, name: "Claude Code" }, title: address });
  const agents = [agent("t1", "h1", "working"), agent("t2", "p", "done"), agent("t3", "h2", "blocked"), agent("t4", "h3", "done")];
  const { host, ids, clear } = recorder();
  const { Spaces } = await loadSidebar(host, { spaces: () => spaces, agents: () => agents });
  const view = withParts(Object.assign(new Spaces(), mountedState({ shown: new Set(spaces.map((s) => s.id)) })));
  const draw = () => { view.redraw(); clear(); view.render(); return ids.filter((id) => /^space-(h|p$)|^space-agent-/.test(id)); };
  const drawn = draw();
  assert.deepEqual(drawn.filter((id) => /^space-(h\d|p)$/.test(id)), ["space-h1", "space-p"], "one heading for home, one for the project");
  assert.deepEqual(drawn.filter((id) => /^space-agent-t\d$/.test(id)), ["space-agent-t1", "space-agent-t3", "space-agent-t4", "space-agent-t2"],
    "home's sessions together under its heading, then the project's");
  assert.deepEqual(clone(view.agentOrder().map((a) => a.address)), ["t1", "t3", "t4", "t2"], "agent-up/down and agent-N follow the screen");
  view.agentsFolded = new Set(["h1"]);
  assert.deepEqual(draw().filter((id) => /^space-agent-t\d$/.test(id)), ["space-agent-t2"], "folding the heading folds every space it stands for");
});

test("⌘N goes where the sidebar shows a space (its first pane's folder), and a subfolder joins the space you are in", async () => {
  const { newHere } = await lib();
  const places = new Map([["h", { cwd: "/Users/me/code" }], ["p", { cwd: "/Users/me/fleet" }]]);
  const list = [space("h", HOME), space("p", "/Users/me/fleet", { active: true })];
  assert.deepEqual(clone(newHere(list, { space: "p", cwd: HOME }, HOME, places)), [{ name: "space.new", args: { folder: HOME, machine: "" } }],
    "a space whose shell moved to ~/code is shown there, so a home tab does not go into it");
  assert.deepEqual(clone(newHere(list, { space: "p", cwd: "/Users/me/fleet/sub" }, HOME, places)), [{ name: "tab.new", args: { space: "p", folder: "/Users/me/fleet/sub" } }],
    "cd'd into a subfolder of the project you are in: a tab there, not a new space");
  const remote = [space("r", null, { machine: "twenty7", active: true })];
  assert.deepEqual(clone(newHere(remote, { space: "r", cwd: "/home/k" }, HOME, new Map([["r", { cwd: "/home/k" }]]))), [{ name: "tab.new", args: { space: "r", folder: "/home/k" } }],
    "a remote space with no folder of its own is at its pane's folder");
});
