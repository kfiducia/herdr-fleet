// A family is one Keys-page row for nine actions that differ by a digit, shown and rebound as one chord with N in its place.
import { command } from "./platform-linux-keys.js";
export const GROUPS = [
  // bar: drawn as the tab bar itself (main.js `barKeys`).
  { name: "Panels", section: "layout:fleet", bar: true, actions: [
    { family: "fleet-tabs.panel-", label: "Open or close a panel" },
    { action: "fleet-tabs.sim", label: "Simulator" },
    { action: "fleet-tabs.settings", label: "fleet settings" },
  ] },
  { name: "Sidebar", section: "layout:fleet", actions: [
    { action: "fleet-spaces.view-spaces", label: "Projects" },
    { action: "fleet-spaces.view-agents", label: "Status" },
    { action: "fleet-spaces.view-threads", label: "Threads" },
    { action: "fleet-spaces.resume", label: "Resume a past conversation" },
  ] },
  { name: "Panes", section: "layout:fleet", actions: [
    { action: "fleet-strip.new-left", label: "New pane to the left" },
    { action: "fleet-spaces.needs-you.next", label: "Next agent that needs you" },
    { family: "fleet-spaces.go-agent-", label: "Go to an agent in the sidebar" },
    { action: "fleet-spaces.agent-up", label: "Agent above" },
    { action: "fleet-spaces.agent-down", label: "Agent below" },
    { action: "fleet-spaces.agent-back", label: "Back through the agents visited" },
    { action: "fleet-spaces.agent-forward", label: "Forward through the agents visited" },
    { action: "fleet-tabs.switch", label: "Session switcher, most recent first" },
    { action: "fleet-strip.send", label: "Send the pane's work to an agent" },
    { action: "fleet-strip.pin", label: "Pin the pane to its side" },
    { action: "fleet-strip.arrange", label: "Arrangements" },
  ] },
  { name: "Board", section: "layout:fleet", actions: [
    { family: "fleet-board.go-", label: "Go to a session on the board" },
    { action: "layout.toggle:board", label: "Show or hide the board" },
    { action: "fleet-board.mode", label: "Change the board's view" },
    { action: "fleet-board.answer", label: "Give the front card its recommended answer" },
  ] },
  { name: "Vim keys", section: "layout:fleet", actions: [
    { action: "fleet-strip.vim-left", label: "Pane to the left, or the sidebar's list" },
    { action: "fleet-strip.vim-down", label: "Pane below" },
    { action: "fleet-strip.vim-up", label: "Pane above" },
    { action: "fleet-strip.vim-right", label: "Pane to the right" },
    { action: "fleet-strip.vim-move-left", label: "Move the pane left" },
    { action: "fleet-strip.vim-move-down", label: "Move the pane down" },
    { action: "fleet-strip.vim-move-up", label: "Move the pane up" },
    { action: "fleet-strip.vim-move-right", label: "Move the pane right" },
  ] },
  { name: "Moving along the strip", section: "layout:fleet", actions: [
    { family: "fleet-strip.col-", label: "Go to a column" },
    { action: "fleet-strip.first", label: "First column" },
    { action: "fleet-strip.last", label: "Last column" },
    { action: "fleet-strip.center", label: "Bring the pane into view" },
    { action: "fleet-strip.scroll-left", label: "Slide left" },
    { action: "fleet-strip.scroll-right", label: "Slide right" },
    { action: "fleet-strip.fewer", label: "Fewer panes in view" },
    { action: "fleet-strip.more", label: "More panes in view" },
    { action: "fleet-strip.fit", label: "Even the columns out" },
    { action: "fleet-strip.solo", label: "Solo the pane: fill the strip, again to show all" },
  ] },
  { name: "Spend, while its panel has the keyboard", section: "mod:fleet-spend", actions: [
    { action: "fleet-spend.refresh", label: "Read again" },
    { action: "fleet-spend.settings", label: "Spend's settings" },
    { action: "fleet-spend.back", label: "Back" },
  ] },
  { name: "Preview, while it has the keyboard", section: "mod:fleet-panel", actions: [
    { action: "fleet-panel.save", label: "Save the file" },
  ] },
  { name: "Memory, while its panel has the keyboard", section: "mod:fleet-guard", actions: [
    { action: "fleet-guard.refresh", label: "Check now" },
    { action: "fleet-guard.back", label: "Show fewer" },
  ] },
];

// Herdr's own commands, on Herdr's keys; the Keys page leaves them out.
export const HERDRS = /^(fleet-strip\.(new-right|new-down|close|close-tab|go-(left|right|up|down)|move-(left|right|up|down)|width|find)|fleet-spaces\.(space-\d|sidebar|new-here)|fleet-tabs\.tab-\d|mod\.open:fleet-help|terminal\.search)$/;

export const ofRow = (row, action) => (row.family ? new RegExp(`^${row.family.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[1-9]$`).test(action) : command(action) === row.action);

export function familyChords(chord) {
  if (!/[1-9]$/.test(chord)) return null;
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => chord.replace(/[1-9]$/, String(n)));
}

// The layout's own key wins over a global one, so a global clash is a note and a layout clash a change.
export function conflictsOf(all, chord, action) {
  return all.filter((k) => k.keys === chord && command(k.action) !== command(action) && command(k.action) !== "terminal");
}

export function rebound(doc, section, { drop = [], set = {}, replaceAction = null }) {
  const out = JSON.parse(JSON.stringify(doc));
  const gone = new Set([...drop, ...Object.keys(set)]);
  // A replaced binding goes whole, hint and all: the hint named what the key ran, and it doesn't now.
  const kept = Object.entries(out[section] ?? {}).filter(([k, v]) => !gone.has(k) && !(replaceAction && command(v) === replaceAction));
  return { ...out, [section]: Object.fromEntries([...kept, ...Object.entries(set)]) };
}
