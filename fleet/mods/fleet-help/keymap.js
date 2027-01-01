// kansō help, by jlopezlira (https://github.com/jlopezlira/herdr-kanso). Apache-2.0.

// A Mac keyboard, US layout, in rows; `w` is a key's width in units.
export const ROWS = [
  [["`"], ["1"], ["2"], ["3"], ["4"], ["5"], ["6"], ["7"], ["8"], ["9"], ["0"], ["-"], ["="], ["backspace", 1.6]],
  [["tab", 1.6], ["q"], ["w"], ["e"], ["r"], ["t"], ["y"], ["u"], ["i"], ["o"], ["p"], ["["], ["]"], ["\\"]],
  [["capslock", 1.9], ["a"], ["s"], ["d"], ["f"], ["g"], ["h"], ["j"], ["k"], ["l"], [";"], ["'"], ["enter", 1.7]],
  [["shift", 2.4], ["z"], ["x"], ["c"], ["v"], ["b"], ["n"], ["m"], [","], ["."], ["/"], ["shift", 2.2]],
  [["ctrl", 1.3], ["alt", 1.3], ["cmd", 1.6], ["space", 3.5], ["cmd", 1.6], ["alt", 1.3], ["left"], ["up"], ["down"], ["right"]],
];
export const MODIFIERS = ["ctrl", "alt", "shift", "cmd"];
export const CAP = { backspace: "⌫", tab: "⇥", capslock: "⇪", enter: "↩", shift: "⇧", ctrl: "⌃", alt: "⌥", cmd: "⌘", space: "", left: "←", right: "→", up: "↑", down: "↓", escape: "esc" };

// keys.json may say "cmd-}" for "cmd-shift-]": a typed char goes back to its key plus shift.
const SHIFTED = { "~": "`", "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=", "{": "[", "}": "]", "|": "\\", ":": ";", "\"": "'", "<": ",", ">": ".", "?": "/" };

export function parseChord(chord) {
  const parts = String(chord ?? "").toLowerCase().split("-");
  const last = parts.at(-1);
  // "cmd--" ends in two empty parts: the key is the dash, both are taken.
  const dash = last === "" && parts.length > 1 && parts.at(-2) === "";
  const typed = last === "" ? "-" : last;
  const held = parts.slice(0, dash ? -2 : -1).filter((p) => p && ["ctrl", "alt", "shift", "cmd", "fn"].includes(p));
  const shifted = SHIFTED[typed];
  const mods = shifted && !held.includes("shift") ? [...held, "shift"] : held;
  const base = shifted ? shifted : typed;
  const key = base === "return" ? "enter" : base === "esc" ? "escape" : base;
  return { mods: MODIFIERS.filter((m) => mods.includes(m)), key };
}
export const sameMods = (a, b) => a.length === b.length && a.every((m) => b.includes(m));

// Precedence mirrors Herdr's own: the fleet layout's keys win over the global ones.
export function layer(bindings, mods) {
  const rank = (s) => (s === "layout:fleet" ? 2 : s === "global" ? 1 : 0);
  const hits = (bindings ?? []).flatMap((b) => {
    if (!rank(b.section) || !b.action || b.action === "terminal" || String(b.action).startsWith("send:")) return [];
    const c = parseChord(b.keys);
    return sameMods(c.mods, mods) ? [{ key: c.key, does: { action: b.action, section: b.section, chord: b.keys } }] : [];
  });
  const winner = (key) => hits.filter((h) => h.key === key).reduce((had, h) => (rank(h.does.section) > rank(had.does.section) ? h : had)).does;
  return new Map([...new Set(hits.map((h) => h.key))].map((key) => [key, winner(key)]));
}

// The keys of every fleet list and menu (listkeys.js), as a layer of its own.
export const LIST_LAYER = new Map([
  ["j", { action: "list:down", chord: "j" }],
  ["k", { action: "list:up", chord: "k" }],
  ["g", { action: "list:first", chord: "g g" }],
  ["l", { action: "list:open", chord: "l" }],
  ["enter", { action: "list:open", chord: "enter" }],
  ["/", { action: "list:search", chord: "/" }],
  ["down", { action: "list:down", chord: "down" }],
  ["up", { action: "list:up", chord: "up" }],
]);
export const LIST_SHIFT = new Map([["g", { action: "list:last", chord: "shift-g" }]]);

const SEARCH = "Search projects, tabs and agents";
const WORDS = {
  "fleet-strip.go-left": "Pane to the left", "fleet-strip.go-right": "Pane to the right", "fleet-strip.go-up": "Pane above", "fleet-strip.go-down": "Pane below",
  "fleet-strip.vim-left": "Pane to the left, or the sidebar's list", "fleet-strip.vim-right": "Pane to the right", "fleet-strip.vim-up": "Pane above", "fleet-strip.vim-down": "Pane below",
  "fleet-strip.move-left": "Move the pane left", "fleet-strip.move-right": "Move the pane right", "fleet-strip.move-up": "Move the pane up", "fleet-strip.move-down": "Move the pane down",
  "fleet-strip.vim-move-left": "Move the pane left", "fleet-strip.vim-move-right": "Move the pane right", "fleet-strip.vim-move-up": "Move the pane up", "fleet-strip.vim-move-down": "Move the pane down",
  "fleet-strip.new-right": "New pane to the right", "fleet-strip.new-left": "New pane to the left", "fleet-strip.new-down": "New pane below",
  "fleet-strip.close": "Close the pane (asks first)", "fleet-strip.close-tab": "Close the tab, every column (asks first)", "fleet-strip.width": "Wider or narrower", "fleet-strip.pin": "Pin the pane",
  "fleet-strip.scroll-left": "Slide the view left", "fleet-strip.scroll-right": "Slide the view right", "fleet-strip.first": "First column", "fleet-strip.last": "Last column",
  "fleet-strip.center": "Bring the pane into view", "fleet-strip.fewer": "Fewer panes in view", "fleet-strip.more": "More panes in view", "fleet-strip.fit": "Even the columns out",
  "fleet-spaces.needs-you.next": "Next agent that needs you", "fleet-spaces.agent-up": "Agent above", "fleet-spaces.agent-down": "Agent below", "fleet-spaces.agent-back": "Back through the agents visited", "fleet-spaces.agent-forward": "Forward through the agents visited", "fleet-tabs.switch": "Session switcher, most recent first", "fleet-menu.next": "Next session in the switcher", "fleet-menu.prev": "Previous session in the switcher", "fleet-strip.send": "Send the pane's work to an agent", "fleet-strip.arrange": "Arrangements",
  "fleet-spaces.view-spaces": "Sidebar: Projects", "fleet-spaces.view-agents": "Sidebar: Status", "fleet-spaces.view-threads": "Sidebar: Threads", "fleet-spaces.sidebar": "Hide or show the sidebar",
  "fleet-tabs.settings": "fleet settings", "fleet-tabs.sim": "Simulator", "mod.open:fleet-help": "This help", "fleet-spaces.resume": "Resume a past conversation",
  "tab.new": "New tab", "tab.close": "Close the tab", "tab.next": "Next tab", "tab.prev": "Previous tab",
  "space.new": "New project", "space.next": "Next project", "space.prev": "Previous project",
  "agent.next": "Next agent", "agent.prev": "Previous agent", "app.palette": "Command palette", "app.settings": "Herdr settings",
  "app.quit": "Quit", "app.hide": "Hide Herdr", "app.hide_others": "Hide the other apps", "app.help": "Herdr's help",
  "mod.open:picker": SEARCH, "mod.open:fleet-goto": SEARCH, "mod.open:fleet-open-with": "Open the folder in an editor", "layout.switch": "Switch layout",
  "fleet-panel.save": "Save the file",
  "pane.zoom": "Zoom the pane", "pane.close": "Close the pane", "pane.split": "Split the pane",
  "list:down": "Down the list", "list:up": "Up the list", "list:first": "First row (press g twice)", "list:last": "Last row", "list:open": "Open the row", "list:search": "Search",
};
const FAMILY = [
  [/^fleet-strip\.col-(\d)$/, (n) => `Column ${n}`],
  [/^fleet-spaces\.space-(\d)$/, (n) => `Project ${n}`],
  [/^fleet-spaces\.go-agent-(\d)$/, (n) => `Agent ${n} in the sidebar`],
  [/^fleet-tabs\.panel-(\d)$/, (n) => `Panel ${n}`],
  [/^space\.select:(\d)$/, (n) => `Project ${n}`],
  [/^tab\.select:(\d)$/, (n) => `Tab ${n}`],
  [/^fleet-strip\.per-(\d)$/, (n) => `${n} panes in view`],
];
export function describe(action) {
  const a = String(action ?? "");
  if (WORDS[a]) return WORDS[a];
  for (const [re, f] of FAMILY) { const m = re.exec(a); if (m) return f(m[1]); }
  const [cmd, arg] = a.split(":");
  const words = cmd.replace(/^fleet-[a-z]+\./, "").replace(/[._-]+/g, " ");
  return (words.charAt(0).toUpperCase() + words.slice(1) + (arg ? ` ${arg}` : "")).trim();
}
