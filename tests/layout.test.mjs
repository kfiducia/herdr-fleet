import { loadStrip, loadTabs, loadTabPanels } from "./mod-fixtures.mjs";
import { loadSidebar, mountedState, withParts, recorder } from "./sidebar-fixtures.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { clone, load, layoutHost } from "./helpers.mjs";

// The strip's one column, a block per terminal.
const column = (...terminals) => [{ id: "strip-col-a", type: "column", size: { weight: 1 }, children: terminals.map((terminal) => (
  { id: `strip-${terminal}`, type: "block", size: { weight: 1 }, content: { terminal } }
)) }];
const keepWrites = (writes) => (command, args) => { if (command === "layout.set") writes.push(clone(args.layout)); };

async function layoutFixture() {
  const nodes = column("a", "b");
  let tree = { id: "root", children: [
    { id: "sidebar", min: 200 },
    { id: "work-body", children: [...clone(nodes), { id: "panel-body", type: "stack", hidden: true, children: [] }] },
    { id: "strip-map", type: "block", content: { mod: "fleet-strip" } },
  ] };
  const writes = [];
  const host = { ...layoutHost({}, () => tree, keepWrites(writes)), theme: () => ({ accent: "#000000", background: "#ffffff" }) };
  const { Strip } = await loadStrip(host);
  const strip = new Strip(); strip.sets = [];
  const flush = () => { while (writes.length) tree = writes.shift(); };
  strip.apply(clone(nodes)); flush();
  const body = () => tree.children[1];
  return { nodes, host, strip, flush, body, panel: () => body().children.find((node) => node.id === "panel-body") };
}

// A fixture whose first column a person dragged to 350 px.
const resizedFixture = async () => {
  const f = await layoutFixture();
  f.body().children[0].size = { px: 350 };
  return f;
};
const tabsIn = async (f) => new (await loadTabs(f.host)).Tabs();
const withTabs = async () => {
  const f = await layoutFixture();
  return { f, tabs: await tabsIn(f) };
};
const pressSim = (tabs, f) => {
  tabs.command("sim");
  f.flush();
  return f.panel().children;
};
// Tabs whose every mount is kept instead of drawn.
const watchedTabs = async () => {
  const { Tabs } = await loadTabs({ shared: () => undefined });
  const tabs = new Tabs();
  const mounted = [];
  tabs.mount = (id) => mounted.push(id);
  return { tabs, mounted };
};

const writers = [
  ["fleet-tabs/main.js", "Tabs", (x) => new x.Tabs().mount("pr")],
  ["fleet-panel/lib.js", "showPanel", (x) => x.showPanel("pr", { mod: "fleet-panel" })],
  ["fleet-open-with/main.js", "showPreview", (x) => x.showPreview("/repo/readme.md", null)],
  ["fleet-spaces/layout.js", "setRail", (x) => x.setRail(false, 76)],
];
for (const [file, name, write] of writers) {
  test(`${file} preserves native column and stack resizing`, async () => {
    const f = await resizedFixture();
    f.body().children[0].children[0].size = { px: 73 };
    write(await load(file, [name], f.host)); f.flush();
    assert.equal(f.body().children[0].size.px, 350);
    assert.equal(f.body().children[0].children[0].size.px, 73);
    f.strip.tab = () => "tab";
    f.strip.state = { tab: { cols: [] } };
    f.strip.adopt();
    assert.ok(f.strip.drift, "The resize must remain visible to adopt()");
  });

  test(`${file} preserves a pending strip width command`, async () => {
    const f = await resizedFixture();
    const next = clone(f.nodes); next[0].size = { weight: 2 };
    f.strip.sets = []; f.strip.apply(next); // Still queued: layout() returns the old px size.
    write(await load(file, [name], f.host)); f.flush();
    assert.deepEqual(f.body().children[0].size, { weight: 2 });
  });

  test(`a strip write preserves the pending change from ${file}`, async () => {
    const f = await layoutFixture();
    write(await load(file, [name], f.host)); // The other writer has not landed yet.
    const intent = f.host.shared("fleet.layout");
    const next = clone(f.nodes); next[0].size = { weight: 2 };
    f.strip.sets = []; f.strip.apply(next); f.flush();
    assert.deepEqual(f.body().children[0].size, { weight: 2 });
    if (intent.panel) {
      assert.deepEqual(f.panel().children, [intent.panel]);
    } else {
      assert.equal(f.host.layout().resizable, true);
      assert.equal(f.host.layout().children[0].min, intent.rail.min);
    }
  });
}

// Right after layout.switch, layout() can still return the tree of the layout
// that was shown before. A writer that edits that tree and sets it saves it
// into fleet.json, and Fleet is gone until the file is restored by hand.
function foreignLayout() {
  const tree = { id: "root", children: [
    { id: "sidebar", min: 180, children: [{ id: "spaces", type: "block", content: { mod: "spaces" } }] },
    { id: "work", type: "column", children: [{ id: "work-body", type: "row", children: [
      { id: "main", type: "block", content: { tab: "active" } },
      { id: "panel-body", type: "stack", hidden: true, children: [] },
    ] }] },
  ] };
  const writes = [];
  return { host: layoutHost({}, () => tree, keepWrites(writes)), writes };
}

for (const [file, name, write] of writers) {
  test(`${file} never writes another layout's tree`, async () => {
    const f = foreignLayout();
    write(await load(file, [name], f.host));
    assert.equal(f.writes.length, 0);
  });
}

test("fleet-strip/main.js never writes another layout's tree", async () => {
  const f = foreignLayout();
  const { Strip } = await loadStrip(f.host);
  const strip = new Strip(); strip.sets = [];
  const nodes = column("a");
  strip.apply(nodes);
  assert.equal(f.writes.length, 0);
  assert.notEqual(strip.applied, JSON.stringify(nodes), "A skipped write must not count as applied, or it is never retried");
});

// Herdr's divider moves only the two nodes beside it: nothing fixed may stand
// just before the side panel, or its border cannot be dragged. One file for
// every writer (layout.js, copied into each mod).
const helpers = ["fleet-tabs/layout.js", "fleet-strip/layout.js", "fleet-panel/layout.js", "fleet-open-with/layout.js", "fleet-spaces/layout.js"];
for (const file of helpers) {
  test(`${file} puts the strip's right edge rail after a shown panel`, async () => {
    const { edgeBesidePanel } = await load(file, ["edgeBesidePanel"], {});
    const tree = (hidden) => ({ id: "root", children: [{ id: "work-body", children: [
      { id: "strip-a" }, { id: "strip-edge-right" }, { id: "panel-body", hidden, children: [] }] }] });
    const order = (t) => t.children[0].children.map((n) => n.id);
    const given = tree(false), shown = edgeBesidePanel(given);
    assert.deepEqual(order(shown), ["strip-a", "panel-body", "strip-edge-right"]);
    assert.deepEqual(order(given), ["strip-a", "strip-edge-right", "panel-body"], "the tree it is given stays as it was");
    assert.deepEqual(order(edgeBesidePanel(shown)), ["strip-a", "panel-body", "strip-edge-right"], "idempotent");
    const hidden = edgeBesidePanel(tree(true));
    assert.deepEqual(order(hidden), ["strip-a", "strip-edge-right", "panel-body"], "a closed panel leaves it in place");
  });
}

// Herdr draws a resize handle between any two nodes of the row, so a pane has a left handle only when a node stands before it.
test("The first pane has no left resize handle beside the sidebar's edge, and every pane after it keeps one", async () => {
  const f = await layoutFixture();
  const { Strip } = await loadStrip(f.host);
  const strip = new Strip();
  strip.row = (st) => st.cols.map((_c, ci) => ({ ci }));
  strip.shownCols = (st) => st.cols.map((_c, ci) => ci);
  const st = { cols: [{ panes: ["a"], w: 0.4 }, { panes: ["b"], w: 0.3 }, { panes: ["c"], w: 0.3 }] };
  const ids = strip.build(st, ["a", "b", "c"].map((pane) => ({ pane, terminal: `t${pane}` }))).map((n) => n.id);
  assert.equal(ids.indexOf("strip-a"), 0, "nothing stands before the first pane");
  assert.ok(ids.indexOf("strip-b") > 0 && ids.indexOf("strip-c") > 0, "the panes after it have a node to their left");
});

const stripOnTab = async (tab) => {
  const f = await layoutFixture();
  f.strip.tab = () => "tab";
  f.strip.state = { tab };
  return f;
};
const rested = (f) => { f.strip.drift.at -= 1000; return f.strip.adopt(); };

test("Dragging the divider between two stacked panes keeps the heights they were dragged to", async () => {
  const f = await stripOnTab({ cols: [{ panes: ["a", "b"], w: 1 }] });
  f.host.setShared("strip.px", { a: 800 });
  const [top, bottom] = f.body().children[0].children;
  top.size = { weight: 1.5 }; bottom.size = { weight: 0.5 };
  assert.equal(f.strip.adopt(), false, "a drag is read back only once it rests");
  assert.equal(rested(f), true);
  assert.deepEqual(clone(f.strip.state.tab.cols[0].hs), { a: 0.75, b: 0.25 });
});

test("Dragging the divider between two columns keeps their widths when the next pane opens on a new page", async () => {
  const f = await stripOnTab({ n: 2, vx: 0, focus: "b", cols: [{ panes: ["a"], w: 0.5 }, { panes: ["b"], w: 0.5 }] });
  f.strip.sets = [];
  f.strip.apply(["a", "b"].map((id) => ({ id: `strip-${id}`, type: "column", size: { weight: 500 } }))); f.flush();
  f.host.setShared("strip.px", { a: 600, b: 200 });
  const [a, b] = f.body().children;
  a.size = { px: 600 }; b.size = { px: 200 };
  f.strip.adopt();
  assert.equal(rested(f), true);
  assert.deepEqual(clone(f.strip.state.tab.cols.map((c) => c.w)), [0.75, 0.25]);
  const opened = f.strip.sync("tab", ["a", "b", "c"].map((pane) => ({ pane, terminal: `t${pane}`, tab: "tab" })));
  assert.deepEqual(clone(opened.cols.map((c) => c.w)), [0.75, 0.25, 1]);
});

test("fleet-tabs opens and closes a custom panel from fleet.panels through commitLayout", async () => {
  const f = await layoutFixture();
  f.host.setShared("fleet.panels", [
    { id: "workflow", label: "Workflow", icon: "mods/herdr-workflow/icon.svg", mod: "herdr-workflow", props: { tab: "state" } },
  ]);
  const tabs = await tabsIn(f);
  tabs.mount("workflow"); f.flush();
  const panelBody = f.panel;
  assert.equal(panelBody().hidden, false);
  assert.deepEqual(panelBody().children, [
    { id: "workflow", type: "block", content: { mod: "herdr-workflow", props: { tab: "state" } } },
  ]);
  tabs.mount(null); f.flush();
  assert.equal(panelBody().hidden, true);
  assert.deepEqual(panelBody().children, []);
});

test("fleet-tabs.look opens Look on the path its name carries, since Herdr gives a mod command no arguments", async () => {
  const { f, tabs } = await withTabs();
  const shown = () => f.panel().children;
  tabs.command("look /repo/shots/home page.png"); f.flush();
  const [look] = shown();
  assert.equal(look.id, "look");
  assert.equal(look.content.mod, "fleet-panel");
  assert.deepEqual({ ...look.content.props, at: 0 }, { panel: "look", path: "/repo/shots/home page.png", at: 0 }, "spaces in the path kept");
  tabs.command("look:~/a.pdf"); f.flush();
  assert.equal(shown()[0].content.props.path, "~/a.pdf", "the keys.json way, look:<path>, too");
  tabs.command("look"); f.flush();
  assert.deepEqual(shown()[0].content.props, { panel: "look" }, "no path: Look on the agent in focus");
  tabs.command("lookout"); f.flush();
  assert.deepEqual(shown()[0].content.props, { panel: "look" }, "another command is not Look's");
});

test("fleet-tabs shows its panels in the order you drag them, without the ones you turned off", async () => {
  const store = { "fleet.sim.tools": { ios: true } };
  const host = { shared: (k) => store[k], setShared: (k, v) => { store[k] = v; } };
  const { panelList, movePanel, setPanelOn } = await load("fleet-tabs/main.js", ["panelList", "movePanel", "setPanelOn"], host);
  const ids = () => clone(panelList().filter((p) => p.on).map((p) => p.id));
  assert.deepEqual(ids(), ["files", "insights", "pr", "issues", "shipped", "caffeine", "worktrees", "ports", "containers", "memory", "look", "timeline", "snippets", "limits", "sim", "dojo"], "Spend, Caffeine, Worktrees, Ports, Containers, Memory, Look, Simulator and the hjkl dōjō ship with Fleet; no Specs");
  movePanel("shipped", "files");
  assert.deepEqual(ids(), ["shipped", "files", "insights", "pr", "issues", "caffeine", "worktrees", "ports", "containers", "memory", "look", "timeline", "snippets", "limits", "sim", "dojo"], "dropped on Files: takes its place");
  movePanel("files", "pr");
  assert.deepEqual(ids(), ["shipped", "insights", "pr", "files", "issues", "caffeine", "worktrees", "ports", "containers", "memory", "look", "timeline", "snippets", "limits", "sim", "dojo"], "dragged right");
  setPanelOn("pr", false);
  assert.deepEqual(ids(), ["shipped", "insights", "files", "issues", "caffeine", "worktrees", "ports", "containers", "memory", "look", "timeline", "snippets", "limits", "sim", "dojo"]);
  assert.equal(panelList().find((p) => p.id === "pr").on, false, "still listed in the popup, off");
  setPanelOn("pr", true);
  assert.deepEqual(ids(), ["shipped", "insights", "pr", "files", "issues", "caffeine", "worktrees", "ports", "containers", "memory", "look", "timeline", "snippets", "limits", "sim", "dojo"], "back where it was");
  store["fleet.panels.order"] = ["files", "insights", "pr", "shipped"];
  assert.deepEqual(clone(ids().slice(-9)), ["ports", "containers", "memory", "look", "timeline", "snippets", "limits", "sim", "dojo"], "panels added after you placed yours come after them");
  store["fleet.panels"] = [{ id: "workflow", label: "Workflow", mod: "herdr-workflow" }];
  assert.equal(ids().at(-1), "workflow", "a custom panel you never placed comes last");
});

test("fleet-tabs.memory opens Memory and a second call leaves it open", async () => {
  const { f, tabs } = await withTabs();
  for (const call of ["first", "second"]) {
    tabs.command("memory"); f.flush();
    assert.equal(f.panel().children[0].content.mod, "fleet-guard", call);
  }
});

test("fleet-tabs.sim toggles the Simulator panel", async () => {
  const f = await layoutFixture();
  f.host.setShared("fleet.sim.tools", { ios: true });
  const tabs = await tabsIn(f);
  assert.equal(pressSim(tabs, f)[0].content.mod, "fleet-sim");
  assert.deepEqual(pressSim(tabs, f), []);
});

test("fleet-tabs.dojo toggles the dōjō panel", async () => {
  const { f, tabs } = await withTabs();
  tabs.command("dojo");
  f.flush();
  const mounted = f.panel().children;
  assert.equal(mounted[0].id, "dojo");
  assert.equal(mounted[0].content.mod, "fleet-dojo");
  tabs.command("dojo");
  f.flush();
  assert.deepEqual(f.panel().children, []);
});

test("Simulator is absent without native tools, present with either, and hidden like any panel", async () => {
  const f = await layoutFixture();
  const { Tabs, panelList } = await loadTabPanels(f.host);
  const tabs = new Tabs();
  const listed = () => panelList().find((panel) => panel.id === "sim");
  f.host.setShared("fleet.sim.tools", { ios: null });
  assert.equal(listed(), undefined);
  assert.deepEqual(pressSim(tabs, f), []);
  for (const tools of [{ ios: true }, { adb: "/sdk/adb" }]) {
    f.host.setShared("fleet.sim.tools", tools);
    assert.equal(listed().on, true);
    f.host.setShared("fleet.pieces", { "panel.sim": "hide" });
    assert.equal(listed().on, false);
    assert.deepEqual(pressSim(tabs, f), []);
    f.host.setShared("fleet.pieces", {});
  }
});

test("fleet-tabs closes a panel Fleet no longer has (Specs)", async () => {
  const { tabs, mounted } = await watchedTabs();
  tabs.reconcile({ id: "s1" }, null, { id: "panel-body", children: [{ id: "specs", type: "block", content: { mod: "sdd-focused" } }] }, "specs");
  assert.deepEqual(mounted, [null]);
  tabs.reconcile({ id: "s1" }, null, { id: "panel-body", children: [{ id: "changes", type: "block", content: { mod: "fleet-panel", props: { panel: "changes" } } }] }, "changes");
  assert.deepEqual(mounted, [null, null], "Changes, left open by an older Fleet, closes");
  mounted.length = 1;
  tabs.reconcile({ id: "s1" }, null, { id: "panel-body", children: [{ id: "preview", type: "block", content: { mod: "fleet-panel", props: { panel: "preview", path: "/repo/PLAN.md" } } }] }, "preview");
  assert.deepEqual(mounted, [null], "a file's preview stays open");
});

// Parse a single PowerShell literal independently of the production escaper.

test("fleet-tabs remounts a panel kept from the separate token-spend mod as Fleet's Spend", async () => {
  const { tabs, mounted } = await watchedTabs();
  const body = (mod) => ({ id: "panel-body", children: [{ id: "insights", type: "block", content: { mod } }] });
  tabs.reconcile({ id: "s1" }, null, body("token-spend"), "insights");
  assert.deepEqual(mounted, ["insights"], "mounted again, now with fleet-spend");
  tabs.reconcile({ id: "s1" }, null, body("fleet-spend"), "insights");
  assert.deepEqual(mounted, ["insights"], "already Fleet's: left alone");
});

test("fleet-spaces passes an explicit machine to space.new for local, remote, and active spaces", async () => {
  const { node, host, handlers } = recorder();
  const calls = [];
  let activeMachine = "odin";
  const spList = () => [
    { id: "sp-local", name: "local", folder: "/home", machine: null, active: activeMachine === null, tabs: [] },
    { id: "odin/sp1", name: "remote", folder: "/srv", machine: "odin", active: activeMachine === "odin", tabs: [] },
  ];
  const { Spaces } = await loadSidebar(host, {
    spaces: spList, machines: () => [{ name: null, layout: "ready" }, { name: "odin", layout: "ready" }],
    run: (cmd, args) => calls.push([cmd, clone(args ?? null)]),
  });
  const view = withParts(Object.assign(new Spaces(), mountedState({
    shown: new Set(["odin/sp1"]), machines: [{ name: "odin", state: "connected", target: "odin.example" }], tools: node,
  })));
  view.hoverMachine = "local";
  view.render();

  const cx = { stop_propagation() {}, notify() {} };
  handlers["on_click:machine-local-tool-0"]({}, cx); // this computer: + alone
  handlers["on_click:machine-new-local-action"]({}, cx);
  view.hoverMachine = "odin";
  view.render();
  handlers["on_click:machine-odin-tool-1"]({}, cx); // Turn off, +, Sync

  // The top + is no longer a bare space: it adds a project (tests/projects.test.mjs).
  assert.deepEqual(calls, [
    ["space.new", { machine: "" }],
    ["space.new", { machine: "" }],
    ["space.new", { machine: "odin" }],
  ]);

  // ⌃1-9 goes through Fleet: a space that isn't there is nothing, not an error.
  calls.length = 0;
  view.command("space-2", cx);
  view.command("space-4", cx);
  assert.deepEqual(calls, [["space.select", { index: 2 }]]);
});

// A sidebar whose projects are read from `termBy` and the panel's agent map, in the order they come.
const projectsView = async (termBy, agentsMap) => {
  const { Spaces } = await loadSidebar(recorder().host);
  return Object.assign(new Spaces(), { order: "updated", custom: {}, termBy, panel: { agents: agentsMap }, inStripOrder: (l) => l });
};

test("a parked session stays under its project, after the active ones, dimmed; it doesn't leave for a section at the bottom", async () => {
  const view = await projectsView(new Map(), new Map());
  const ctx = { now: 1000, strip: {}, asleep: { rows: [] }, spaceIds: new Set(["sp"]),
    all: [{ address: "t1", space: "sp", status: "idle", turn: 2, labels: { "fleet.settled": "500:2" } }, { address: "t2", space: "sp", status: "working", labels: {} }] };
  const rows = view.spaceRows("sp", ctx);
  assert.deepEqual(clone(rows.map((a) => [a.address, Boolean(a.parkedHere)])), [["t2", false], ["t1", true]]);
});

test("/park parks once the turn that asked ends, and nothing parks by itself", async () => {
  const ran = [];
  const host = { ...recorder().host, hc: async (args) => { ran.push(args); return { code: 0, stdout: "" }; } };
  const { Spaces } = await loadSidebar(host);
  const view = new Spaces();
  const term = (labels, status_ms = 1) => new Map([["t1", { address: "t1", turn: 7, status_ms, labels }]]);
  view.tidyLabels([{ address: "t1", status: "working", focused: true }], 1000, term({ "fleet.park": "900" }));
  assert.equal(ran.length, 0, "still answering /park: not yet");
  view.tidyLabels([{ address: "t1", status: "done", focused: true }], 2000, term({ "fleet.park": "900" }));
  assert.deepEqual(clone(ran), [["label", "t1", "fleet.settled=2000:7", "fleet.park="]], "its turn over: parked at that turn, request gone");
  ran.length = 0;
  view.tidyLabels([{ address: "t1", status: "idle", focused: false }], 10 * 86400000, term({}));
  assert.equal(ran.length, 0, "idle for days: no auto-park unless chosen");
});

// A sidebar over two sessions, t1 open in the strip (Herdr names only its terminal) and t2 elsewhere; `look` is one look at their labels.
async function marks(autoPark = "never") {
  const ran = [], on = { focus: { tab: "a", pane: null, terminal: "t1" }, front: true, now: 10 * 86400000, status: "idle" };
  const { Spaces } = await loadSidebar(recorder().host, {
    hc: async (args) => { ran.push(args); return { code: 0, stdout: "" }; }, focused: () => on.focus, window: () => ({ platform: "macos", active: on.front }),
    panes: () => [{ pane: "p1", terminal: "t1", tab: "a" }, { pane: "p2", terminal: "t2", tab: "b" }], shared: (key) => (key === "strip.state" ? { a: { focus: "p1" } } : null),
  });
  const view = Object.assign(new Spaces(), { autoPark });
  const look = (labels, more = []) => {
    ran.length = 0;
    on.now += 5000;
    const list = [...["t1", "t2"].map((address) => ({ address, status: on.status, focused: false })), ...more];
    view.tidyLabels(list, on.now, new Map(list.map(({ address }) => [address, { address, turn: 7, status_ms: on.now - 2 * 86400000, labels }])));
    return clone(ran);
  };
  return { on, view, look };
}
const SENT = { "fleet.unread": "1", "fleet.from": "Lead" };
const cleared = (address) => [["label", address, "fleet.unread="], ["label", address, "fleet.from="]];

test("The open session's marks clear when Herdr names only its terminal, or a panel has the keyboard; the others keep theirs", async () => {
  const { on, look } = await marks();
  assert.deepEqual(look(SENT), cleared("t1"));
  on.focus = { tab: "a", pane: null, terminal: null };
  assert.deepEqual(look(SENT), cleared("t1"), "a panel has the keyboard: the session is still on screen");
  const { on: later, look: wake } = await marks();
  assert.deepEqual(wake({ "fleet.snooze": String(later.now - 1000) }), [["label", "t1", "fleet.snooze="]], "a snooze that ran out");
});

test("A peeked sub-agent's marks clear, not those of the session it covers", async () => {
  const { on, look } = await marks();
  on.focus = { tab: "a", pane: null, terminal: "sub" };
  assert.deepEqual(look(SENT, [{ address: "sub", status: "idle", focused: false }]), cleared("sub"));
});

test("With Herdr behind another app the open session keeps its marks, and they clear once you are back", async () => {
  const { on, look } = await marks();
  look({});
  on.front = false;
  assert.deepEqual(look(SENT), []);
  assert.deepEqual(look({ "fleet.snooze": String(on.now - 1000) }), []);
  on.front = true;
  assert.deepEqual(look(SENT), cleared("t1"));
});

test("Mark unread on the open session stays until you leave it and come back", async () => {
  const { on, look } = await marks();
  const byHand = { "fleet.unread": "1" };
  look({});
  assert.deepEqual(look(byHand), []);
  on.front = false;
  look(byHand);
  on.front = true;
  assert.deepEqual(look(byHand), [], "another app and back is not leaving the session");
  on.focus = { tab: "b", pane: null, terminal: "t2" };
  assert.deepEqual(look(byHand), [["label", "t2", "fleet.unread="]], "the one you open clears");
  on.focus = { tab: "a", pane: null, terminal: "t1" };
  assert.deepEqual(look(byHand), [["label", "t1", "fleet.unread="]]);
});

test("The open session never parks itself, in front or behind another app", async () => {
  const { on, look } = await marks("1d");
  for (const front of [true, false]) {
    on.front = front;
    assert.deepEqual(look({}), [["label", "t2", `fleet.settled=${on.now}:7`]]);
  }
});

test("A session that finishes while a panel has the keyboard stays in Done when you click back into it", async () => {
  const { on, view } = await marks();
  const look = (status) => view.trackFocus([{ address: "t1", status, focused: false }]);
  look("working");
  assert.deepEqual(clone(view.held), { address: "t1", done: false });
  on.focus = { tab: "a", pane: null, terminal: null };
  view.trackFocus();
  look("done");
  on.focus = { tab: "a", pane: null, terminal: "t1" };
  look("idle");
  assert.deepEqual(clone(view.held), { address: "t1", done: true });
});

test("an agent moved to another project shows there, and only there, whatever space its terminal is in", async () => {
  const view = await projectsView(new Map([["t1", { address: "t1", labels: { "fleet.id": "t1-5" } }], ["t2", { address: "t2", labels: {} }]]),
    new Map([["term:t1-5", { project: "sp-fleet", projectAt: 1 }]]));
  const ctx = { all: [{ address: "t1", space: "sp-fluenty" }, { address: "t2", space: "sp-fluenty" }], strip: {}, asleep: { rows: [] }, spaceIds: new Set(["sp-fluenty", "sp-fleet"]) };
  assert.deepEqual(clone(view.spaceRows("sp-fleet", ctx).map((a) => a.address)), ["t1"], "qb2 under herdr-fleet");
  assert.deepEqual(clone(view.spaceRows("sp-fluenty", ctx).map((a) => a.address)), ["t2"], "and no longer under fluenty");
  const gone = { ...ctx, spaceIds: new Set(["sp-fluenty"]) };
  assert.deepEqual(clone(view.spaceRows("sp-fluenty", gone).map((a) => a.address)), ["t1", "t2"], "its project closed: back where it runs, never nowhere");
});

test("the latest project choice wins, whichever key it was made under, and a clearing is a choice too", async () => {
  const { Spaces } = await loadSidebar(recorder().host);
  const C = "00000000-0000-4000-8000-0000000000aa";
  const view = new Spaces();
  const th = { file: `/h/.claude/projects/-w/${C}.jsonl`, pid: 7 };
  const at = (agents) => Object.assign(view, { order: "updated", custom: {}, threads: { t1: th }, alive: new Set([7]),
    termBy: new Map([["t1", { address: "t1", labels: { "fleet.id": "t1-5" } }]]), panel: { agents: new Map(agents) }, inStripOrder: (l) => l });
  const ctx = { all: [{ address: "t1", space: "sp-f" }], strip: {}, asleep: { rows: [] }, spaceIds: new Set(["sp-f", "sp-a", "sp-b"]) };
  const where = () => ["sp-f", "sp-a", "sp-b"].find((id) => view.spaceRows(id, ctx).length);
  at([[C, { project: "sp-a", projectAt: 3 }], ["term:t1-5", { project: "sp-b", projectAt: 5 }]]);
  assert.equal(where(), "sp-b", "moved to B after its conversation was put in A: B");
  at([[C, { project: "sp-a", projectAt: 3 }], ["term:t1-5", { project: null, projectAt: 6 }]]);
  assert.equal(where(), "sp-f", "then back to where it runs: there, not A");
});

// Herdr's own sidebar key hides the node, and fleet-spaces with it: Fleet's hidden sidebar is the rail.
const fleetTree = (sidebar) => ({ id: "root", children: [{ id: "sidebar", ...sidebar }, { id: "strip-map" }] });

test("A hidden sidebar comes back as the rail, once per hiding", async () => {
  const { sidebarBack } = await load("fleet-tabs/layout.js", ["sidebarBack"], {});
  const hidden = fleetTree({ hidden: true, min: 120 });
  assert.deepEqual(clone(sidebarBack(hidden, false)), { acted: true, fold: true });
  assert.deepEqual(clone(sidebarBack(hidden, true)), { acted: true, fold: false }, "the same hiding is not acted on twice");
  assert.deepEqual(clone(sidebarBack(fleetTree({ min: 120 }), false)), { acted: false, fold: false }, "shown open");
  assert.deepEqual(clone(sidebarBack(fleetTree({ min: 76 }), true)), { acted: false, fold: false }, "the rail, already folded");
  assert.deepEqual(clone(sidebarBack({ id: "root", children: [{ id: "sidebar", hidden: true }] }, false)), { acted: false, fold: false }, "another layout's sidebar");
});

test("Folding a hidden sidebar shows it at the rail's width, marked collapsed", async () => {
  let tree = fleetTree({ hidden: true, min: 120 });
  tree.resizable = true;
  const state = {}, sent = [];
  const host = layoutHost(state, () => tree, (command, args) => { sent.push(command); if (command === "layout.set") tree = clone(args.layout); else if (command === "layout.resize") tree.children[0].size = { px: args.px }; });
  const { foldSidebar } = await load("fleet-tabs/layout.js", ["foldSidebar"], host);
  foldSidebar();
  assert.equal(state["sidebar.collapsed"], true);
  assert.deepEqual(sent, ["layout.set", "layout.resize"]);
  assert.deepEqual(clone(tree.children[0]), { id: "sidebar", hidden: false, min: 76, size: { px: 76 } });
  assert.equal(tree.resizable, true, "the rail's edge drags too, to open it");
  sent.length = 0;
  foldSidebar();
  assert.deepEqual(sent, ["layout.resize"], "a shown rail is not set again");
});

test("A layout write keeps the sidebar shown", async () => {
  const state = { "fleet.layout": { rail: { open: false, min: 44 } } };
  const { paintLayout } = await load("fleet-tabs/layout.js", ["paintLayout"], { shared: (key) => clone(state[key] ?? null) });
  assert.equal(paintLayout(fleetTree({ hidden: true })).children[0].hidden, false);
});

test("The tab bar brings a hidden sidebar back once, and again after the next hiding", async () => {
  const folds = [];
  const { Tabs } = await loadTabs({ setShared: (key, value) => folds.push([key, value]), shared: () => null, layout: () => null, window: () => ({ platform: "macos" }), run: () => {} });
  const tabs = new Tabs();
  const hidden = fleetTree({ hidden: true }), shown = fleetTree({});
  for (const tree of [hidden, hidden, shown, hidden]) tabs.keepRail(tree);
  assert.equal(folds.filter(([key]) => key === "sidebar.collapsed").length, 2);
});
