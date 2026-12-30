import { readFileSync } from "node:fs";
import { mountFooter } from "./mod-fixtures.mjs";
import { load, clone, gpuiHost, drawingHost, popoverHost, CHROME_NIGHT, fieldWith } from "./helpers.mjs";
import { command } from "../fleet/mods/fleet-settings/platform-linux-keys.js";

const TABLE = JSON.parse(readFileSync(new URL("../fleet/keys.json", import.meta.url), "utf8"));
// As Herdr hands them over: the command the key runs, whatever keys.json writes beside it.
export const BINDINGS = [...Object.entries(TABLE).flatMap(([section, keys]) => Object.entries(keys).map(([chord, binding]) => ({ section, keys: chord, action: command(binding) }))),
  { section: "app", keys: "cmd-t", action: "tab.new" }, { section: "app", keys: "cmd-w", action: "tab.close" }];

export async function paneMenu({ pane = {}, terminal = {}, machine = null, agent = true, keys = [], parent = null, target = { pane: "p1", terminal: "T1" }, store = {}, exec = null } = {}) {
  const info = { pane: "p1", tab: "t1", terminal: "T1", cwd: "/work/acme", name: "tests", ...(agent ? { status: "idle", program: { agent: true } } : {}), ...pane };
  const other = { pane: "p2", tab: "t1", terminal: "T2", status: "idle", program: { agent: true } };
  const closed = [], opened = [];
  const host = {
    ...drawingHost(), ...(exec ? { exec, checking: () => false } : {}), theme: () => CHROME_NIGHT, props: () => ({ target, overlay: "o1" }), keys: () => keys, window: () => ({ platform: "macos" }),
    panes: () => [info, other], terminals: () => [{ address: "T1", name: "tests", labels: {}, ...(parent ? { parent: parent.address } : {}), ...terminal }, ...(parent ? [parent] : [])], agents: () => (agent ? [{ address: "T1" }] : []),
    spaces: () => [{ id: "s1", machine, tabs: [{ id: "t1" }] }], shared: (key) => store[key] ?? null, setShared: (key, value) => { store[key] = value; },
    run: (cmd) => closed.push(cmd), closeOverlay: () => closed.push("closeOverlay"), openOverlay: (spec) => opened.push(spec),
  };
  const { FleetMenu } = await load("fleet-menu/main.js", ["FleetMenu"], host);
  const view = new FleetMenu();
  view.init({}, { notify() {}, focus_handle: () => ({ focus() {}, is_focused: () => true }) });
  return { view, closed, opened };
}

export const TABS = [
  { id: "t1", index: 1, name: "checkout", active: true, status: "working" },
  { id: "t2", index: 2, name: "cart-ui", active: false, status: "blocked" },
  { id: "t3", index: 3, name: "tests", active: false, status: "done" },
];

export async function tabBar({ tabs = TABS, machine = null, computers = [], panes = [], fails = null, keys = [], stored = {}, tree = null, buttons = false, exec = null } = {}) {
  const store = { "fleet.sim.tools": { ios: null }, ...stored }, ran = [], toasts = [], opened = [];
  const space = { id: "s1", active: true, machine, tabs: clone(tabs) };
  const host = {
    ...popoverHost(), ...(exec ? { exec } : {}),
    InputState: { new: fieldWith },
    theme: () => CHROME_NIGHT, spaces: () => [space], panes: () => panes, machines: () => computers, keys: () => keys, window: () => ({ platform: buttons ? "windows" : "macos", buttons }),
    layout: () => tree, home: () => "/home/me", shared: (key) => store[key] ?? null, setShared: (key, value) => { store[key] = value; },
    run: (cmd, args) => { if (cmd === fails) throw new Error("refused"); ran.push([cmd, args]); }, notify: (note) => { toasts.push(note); }, openOverlay: (spec) => { opened.push(spec); },
  };
  const { Tabs, tokens } = await load("fleet-tabs/main.js", ["Tabs", "tokens"], host);
  const { W } = await load("fleet-tabs/ui.js", ["W"], gpuiHost());
  const { PENDING } = await load("fleet-tabs/ui-state.js", ["PENDING"], gpuiHost());
  const view = new Tabs();
  const cx = { stop_propagation() {}, notify() {}, timer: { after() {} } };
  return { view, cx, ran, toasts, opened, space, store, c: tokens(CHROME_NIGHT), W, PENDING };
}

export const FOOTER_NIGHT = { background: "#1b1b19", foreground: "#d8d4cb", chrome: "#161615", hover: "#232321", selected: "#2b2b28", dim: "#6b6860", muted: "#949086", blocked: "#d5674f", accent: "#c9a46a" };

export async function footer({ shared = {}, ready = null, bindings = [{ action: "fleet-tabs.settings", keys: "ctrl-shift-," }], updater = {}, agents = async () => [] } = {}) {
  const ran = [], overlays = [], installs = [], notices = [], lookups = [];
  const host = {
    ...popoverHost(),
    appHome: () => "/home/me/.config/herdr-app", notify: (notice) => { notices.push(notice); }, knownAgents: (options) => { lookups.push(options); return agents(options); },
    theme: () => FOOTER_NIGHT, shared: (key) => shared[key] ?? null, setShared: () => {},
    run: (name, args) => { ran.push([name, args]); }, openOverlay: (spec) => { overlays.push(spec); return "o"; },
    updates: () => ({ app: { ready } }), keys: () => bindings, settings: () => ({ font_family: "Mono" }), window: () => ({ platform: "macos" }),
  };
  const view = await mountFooter(host);
  const kit = await load("fleet-spaces/ui.js", ["H", "G", "T", "SIDEBAR", "PANE", "SPIN"], host);
  view.updater = { available: () => null, busy: false, refused: () => null, install: (context) => installs.push(context), ...updater };
  return { view, ran, overlays, installs, notices, lookups, ...kit };
}
