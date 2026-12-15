// Named loaders for production modules used by multiple tests.
import { join } from "node:path";
import { chain, databaseTimer, drawingHost, exec, gpuiHost, load, nodes, openedKdb, popoverHost, storeShared, temporary, KIT_NIGHT } from "./helpers.mjs";

export const loadSpaces = (host) => load("fleet-spaces/main.js", ["Spaces"], host);
export const loadDescribe = (host) => load("fleet-help/keymap.js", ["describe"], host);
export const loadContainers = (host) => load("fleet-containers/main.js", ["Containers"], host);
export const loadStore = (host) => load("fleet-spaces/store.js", ["Store"], host);
export const loadKdb = (host) => load("fleet-spaces/kdb.js", ["Kdb"], host);
export const loadMarkdownDoc = (host) => load("fleet-panel/doc.js", ["MarkdownDoc"], host);
export const loadDirectory = (host) => load("fleet-panel/files.js", ["directory"], host);
export const loadFiles = (host) => load("fleet-panel/files.js", ["Files"], host);
export const loadReadDigest = (host) => load("fleet-strip/main.js", ["readDigest"], host);
export const loadHachiPixels = (host) => load("fleet-dojo/mascot-pixels.js", ["hachiPixels"], host);
export const loadWorkspaceChrome = (host) => load("fleet-chrome/main.js", ["WorkspaceChrome"], host);
// fleet-chrome mounted as Herdr mounts it, with nothing run.
export const mountChrome = async (host) => {
  const { WorkspaceChrome } = await loadWorkspaceChrome(host);
  const view = new WorkspaceChrome();
  view.init({}, { focus_handle: () => ({ focus() {} }), spawn() {}, timer: { after() {}, every() {} } });
  return view;
};
export const mountFooter = async (host) => {
  const { SidebarFooter } = await load("fleet-spaces/main.js", ["SidebarFooter"], host);
  const { COLLAPSED, FLEET_SETTINGS } = await load("fleet-spaces/footer-model.js", ["COLLAPSED", "FLEET_SETTINGS"], host);
  const { hintOf } = await load("fleet-spaces/ui-tooltip.js", ["hintOf"], host);
  const look = () => ({ collapsed: host.shared(COLLAPSED) === true, update: host.shared("fleet.update") ?? null, ready: host.updates?.().app.ready ?? null, hint: hintOf(FLEET_SETTINGS) });
  const view = new SidebarFooter();
  view.init(look(), { focus_handle: () => ({ focus() {} }), spawn() {}, timer: { after() {}, every() {} } });
  const draw = view.render.bind(view);
  view.render = (...args) => { view.update(look()); return draw(...args); };
  return view;
};
export const loadFront = (host) => load("fleet-panel/front.js", ["Front"], host);
export const loadCheckState = (host) => load("fleet-panel/ghchecks.js", ["checkState"], host);
export const loadPullRequest = (host) => load("fleet-panel/pr.js", ["PullRequest"], host);
export const loadMemory = (host) => load("fleet-guard/main.js", ["Memory"], host);
export const loadStaleAgents = (host) => load("fleet-guard/model.js", ["staleAgents"], host);
export const loadPorts = (host) => load("fleet-panel/ports.js", ["Ports"], host);
export const loadGuideSections = (host) => load("fleet-help/guide.js", ["guideSections"], host);
export const loadHelp = (host) => load("fleet-help/main.js", ["Help"], host);
export const loadTokens = (host) => load("fleet-panel/ui.js", ["tokens"], host);
export const loadRow = (host) => load("fleet-panel/ui-row.js", ["row"], host);
export const loadMenu = (host) => load("fleet-panel/ui-menu.js", ["menu"], host);
export const loadStrip = (host) => load("fleet-strip/main.js", ["Strip"], host);
export const loadTabs = (host) => load("fleet-tabs/main.js", ["Tabs"], host);
export const loadTabPanels = (host) => load("fleet-tabs/main.js", ["Tabs", "panelList"], host);
export const loadLook = (host) => load("fleet-panel/look.js", ["Look"], host);
export const loadPanelKdb = (host) => load("fleet-panel/kdb.js", ["Kdb"], host);
export const loadShareImages = (host) => load("fleet-panel/share.js", ["toPng", "firstPage"], host);
export const loadSinceLeft = (host) => load("fleet-spaces/since-left.js", ["SinceLeft"], host);
export const loadWorkspaceStatus = (host) => load("fleet-status/main.js", ["WorkspaceStatus"], host);
export const loadNeedsYouView = (host) => load("fleet-spaces/needs-you-view.js", ["queueControl", "queueList"], host);
export const loadQuestionOf = (host) => load("fleet-status/model.js", ["questionOf"], host);
export const loadOpenWith = (host) => load("fleet-open-with/main.js", ["OpenWith"], host);
export const loadPanelState = (host) => load("fleet-panel/panel-state.js", ["projectOpen", "fileMemory", "OPEN"], host);
export const loadFindThreads = (host) => load("fleet-spaces/threads.js", ["findThreads"], host);
export const loadSimulatorTools = (host) => load("fleet-sim/registration.js", ["TOOLS"], host);
export const loadSimulator = (host) => load("fleet-sim/main.js", ["Simulator"], host);
export const loadUpdater = (host) => load("fleet-tabs/update.js", ["Updater"], host);
export const loadGroupInbox = (host) => load("fleet-panel/pr-inbox.js", ["groupInbox"], host);
export const loadAuthTiming = (host) => load("fleet-panel/pr-poll.js", ["AUTH_MS"], host);
export const loadSleepingNow = (host) => load("fleet-spaces/roster.js", ["sleepingNow"], host);
export const loadRosterReads = (host) => load("fleet-spaces/roster.js", ["readNow", "seenNow"], host);
export const loadTerminalNames = (host) => load("fleet-spaces/roster.js", ["terminalNames"], host);
export const loadPendingState = (host) => load("fleet-panel/ui-state.js", ["PENDING"], host);
export const loadDefaultKeys = (host) => load("fleet-settings/defaults.js", ["DEFAULT_KEYS"], host);
export const loadSettings = (host) => load("fleet-settings/main.js", ["Settings"], host);
export const loadSessionHeight = (host) => load("fleet-spaces/agents.js", ["sessionHeight"], host);
export const loadSimulatorApi = (host) => load("fleet-panel/platform-simulator.js", ["simulatorApi"], host);
export const loadRecordPrFacts = (host) => load("fleet-panel/pr-inbox.js", ["recordPrFacts"], host);
export const loadDuration = (host) => load("fleet-spaces/agents.js", ["duration"], host);
export const loadTokenSpend = (host) => load("fleet-spend/main.js", ["TokenSpend"], host);
export const loadToast = (host) => load("fleet-toast/main.js", ["Toast"], host);
export const loadSleep = (host = {}) => load("fleet-sleep/main.js", ["Sleep"], { ...drawingHost(), home: () => "/home/me", theme: () => KIT_NIGHT, ...host });
export const chromeTheme = () => new Proxy({ chrome: "chrome" }, { get: (obj, key) => (key in obj ? obj[key] : String(key)) });

const pageHost = (host) => ({ ...popoverHost(), theme: () => KIT_NIGHT, appHome: () => "/app", home: () => "/home/me", ...host });
const onScreen = { awake: true, width: 960, share: { open: false }, busy: {}, reading: false, again: false };
export const memoryPage = async (fields = {}, host = {}) => {
  const { Memory, Armed } = await load("fleet-guard/main.js", ["Memory", "Armed"], pageHost(host));
  return Object.assign(new Memory(), onScreen, { now: null, digest: null, range: "day", batch: null, showAll: false, armed: new Armed(), actionError: null }, fields);
};
export const spendPage = async (fields = {}, host = {}) => {
  const { TokenSpend } = await loadTokenSpend(pageHost({ ...storeShared({}), ...host }));
  const handle = { focus() {}, scroll_to_item() {} };
  return Object.assign(new TokenSpend(), onScreen, { costs: null, scan: null, error: null, runtimeError: null, running: null, page: "home", stack: [], settings: null, planInputs: [], queuedSources: null, expanded: {}, syncHolds: [],
    cost: { period: "day", offset: 0, project: "all", model: "all" }, nodeBinary: null, generation: 0, queued: { snapshot: false, prepare: false }, openMenu: null, menuOptions: null, menuAt: -1, menuG: 0, chooserFocus: { project: handle, model: handle }, chooserScroll: handle }, fields);
};

// kdb.js in its own temporary folder: `names` are more of its exports, `wrap` watches its commands, and `fresh()` is a new view of a database file there, as after a restart.
export const temporaryKdbFile = async (t, names = [], wrap = (run) => run) => {
  const dir = await temporary(t);
  const loaded = await load("fleet-spaces/kdb.js", ["Kdb", ...names], { exec: wrap(exec), appHome: () => dir });
  return { ...loaded, dir, fresh: () => new loaded.Kdb(databaseTimer, join(dir, "fleet")) };
};

// A real fleet.db in its own temporary folder, opened.
export const temporaryKdb = async (...args) => {
  const loaded = await temporaryKdbFile(...args);
  return { ...loaded, db: await openedKdb(loaded.Kdb) };
};

// Files on /repo with `entries` at its top, drawn through a virtual list; `guard(name)` runs as each handler is registered.
export const listedFiles = async (entries, guard = () => {}) => {
  let listed;
  const element = () => {
    const handlers = {};
    const target = { handlers, when(condition, callback) { if (condition) callback(proxy); return proxy; } };
    const proxy = new Proxy(target, { get(object, name) {
      if (name in object) return object[name];
      return (...args) => {
        if (String(name).startsWith("on_")) {
          guard(name);
          handlers[name] = args[0];
        }
        return proxy;
      };
    } });
    return proxy;
  };
  const { Files } = await loadFiles({
    div: element, svg: element, h_flex: element, v_flex: element,
    Scrollbar: { vertical: element }, theme: () => ({}), key: () => "fixture",
    isMarkdown: (path) => /\.md$/.test(path),
    v_virtual_list: (_id, count, _height, key, render) => { const el = element(); listed = { count, key, render, el }; return el; },
  });
  const panel = Object.assign(new Files(), { context: "fixture", root: "/repo", folders: new Set(), marks: {}, entries: new Map([["", entries]]) });
  return { panel, list: () => listed };
};

export const STRIP_NIGHT = { foreground: "#d8d4cb", background: "#1b1b19", hover: "#232321", selected: "#2b2b28", accent: "#da627d", dim: "#6b6862", muted: "#949086", chrome: "#141413" };
export const loadStripWith = (props, panes, store, over = {}) => load("fleet-strip/main.js", ["Strip"], {
  ...gpuiHost(), svg: (path) => { const el = chain("svg"); el.calls.push(["svg", path]); return el; },
  image: (path) => { const el = chain("image"); el.calls.push(["image", path]); return el; }, Popover: { new: (id) => chain(id) }, HoverCard: { new: (id) => chain(id) },
  theme: () => STRIP_NIGHT, props: () => props, panes: () => panes, agents: () => [], focused: () => null,
  spaces: () => [], machines: () => [], home: () => "/home/me", terminals: () => [], shared: (key) => store[key] ?? null, setShared: (key, value) => { store[key] = value; },
  run: () => {}, hc: async () => ({ code: 0 }), openOverlay: () => {}, ...over,
});

export const byTag = (el, tag) => nodes(el).find((kid) => kid.tag === tag);
export const keyDown = (el, e, cx = { notify() {}, stop_propagation() {}, spawn() {} }) => el.calls.filter((call) => call[0] === "on_key_down").forEach(([, handler]) => handler(e, cx));
export const dialogHost = () => ({ ...drawingHost(), Textarea: { new: () => chain("textarea") }, Input: { new: () => chain("input") } });
const typed = (value, multiline = false) => ({ value: () => value, state: {}, multiline, focused: false });
export async function openedSend(host, { from = null, to = null, text = "hi", query = "" } = {}) {
  const { Send } = await load("fleet-send/main.js", ["Send"], {
    ...dialogHost(), theme: () => KIT_NIGHT, props: () => ({ overlay: "o1" }), terminals: () => [], panes: () => [], spaces: () => [], machines: () => [],
    shared: () => null, setShared() {}, closeOverlay() {}, run() {}, ...host,
  });
  return Object.assign(new Send(), { from, to, toProject: null, text, error: null, sending: false, unsure: [], handle: {}, query: typed(query), box: typed(text, true) });
}

const RECORD = {
  agent: { status: "idle", program: { agent: true, name: "claude" } },
  blocked: { status: "blocked", program: { agent: true, name: "claude" } },
  shell: { program: { name: "zsh", shell: true } },
  lingering: { status: "idle", program: { name: "zsh", shell: true } },
  ended: { state: "exited", status: "idle", program: { agent: true, name: "claude" } },
  missing: null,
};
export const RECORD_KINDS = Object.keys(RECORD);
export const recordsFor = (term, pane, address = "t1", extra = {}, layout = "ready") => ({
  address,
  terminals: RECORD[term] ? [{ address, state: "live", labels: {}, ...extra, ...RECORD[term] }] : [],
  panes: RECORD[pane] ? [{ pane: "p1", terminal: address, ...RECORD[pane] }] : [],
  machines: [{ name: null, layout: "ready" }, { name: "box", layout }],
});
export const classOf = (term, pane, reachable = true) => {
  const both = [term, pane];
  if (both.some((kind) => kind === "shell" || kind === "lingering")) return "shell";
  if (both.includes("ended")) return "gone";
  if (both.every((kind) => kind === "missing")) return reachable ? "gone" : "unreachable";
  if (both.includes("blocked")) return "waiting";
  return reachable ? "ready" : "unreachable";
};
export const recordPairs = RECORD_KINDS.flatMap((term) => RECORD_KINDS.map((pane) => [term, pane]));
const MACHINE_STATES = [["t1", "ready", true], ["box/t1", "ready", true], ["box/t1", "unavailable", false]];
export const recordCases = MACHINE_STATES.flatMap(([address, layout, canReach]) => recordPairs.map(([term, pane]) => ({
  term, pane, address, layout, canReach, kind: classOf(term, pane, canReach), at: `${term} + ${pane} at ${address} (${layout})`,
})));
