// What ⌘W and ⌘⇧W ask before they close anything. Herdr's own tab.close ends every terminal
// in a tab without asking unless it is the space's last, and on the strip a tab is every column
// you see, so one key took them all. Pure: the strip hands it Herdr's records and opens the
// dialog it returns, Herdr's own confirm.

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const nameOf = (p) => p?.name || p?.title || p?.program?.name || "this terminal";
const spaceOf = (sp, tab) => sp.find((s) => (s.tabs ?? []).some((t) => t.id === tab)) ?? null;
const spaceWord = (s) => (s?.machine ? `${s.name} on ${s.machine}` : s?.name ?? "this project");

// What is in a tab's terminals: "3 terminals (2 agents)".
function contents(ps) {
  const terms = ps.filter((p) => p.terminal);
  const agentsIn = terms.filter((p) => p.program?.agent || p.status).length;
  if (!terms.length) return null;
  return agentsIn ? `${plural(terms.length, "terminal")} (${plural(agentsIn, "agent")})` : plural(terms.length, "terminal");
}

// The focused pane (⌘W). Its tab's last pane takes the tab, and the space's last tab the space: the dialog says so.
export function closePaneAsk(pane, sp, ps) {
  if (!pane) return null;
  const space = spaceOf(sp, pane.tab);
  const inTab = ps.filter((p) => p.tab === pane.tab);
  const lastPane = inTab.length <= 1;
  const lastTab = lastPane && (space?.tabs ?? []).length <= 1;
  const agent = Boolean(pane.program?.agent || pane.status);
  const name = nameOf(pane);
  if (lastTab && space) {
    return { title: "Close project?", primary: "Close project", detail: `${name} is the last terminal in ${spaceWord(space)}: closing it closes the project.`,
      command: { name: "space.close", args: { id: space.id, confirmed: true } } };
  }
  return { title: agent ? "Close agent?" : "Close terminal?", primary: "Close",
    detail: `${name} ends${agent ? ", and its conversation with it (claude --resume brings it back)" : ""}. The rest of ${spaceWord(space)} stays.`,
    command: { name: "pane.close", args: { pane: pane.pane } } };
}

// The whole tab (⌘⇧W): every column on the strip.
export function closeTabAsk(tab, sp, ps) {
  if (!tab) return null;
  const space = spaceOf(sp, tab);
  const what = contents(ps.filter((p) => p.tab === tab));
  const lastTab = (space?.tabs ?? []).length <= 1;
  if (lastTab && space) {
    return { title: "Close project?", primary: "Close project", detail: `Ends ${what ?? "everything"} in ${spaceWord(space)}, and the project with them.`,
      command: { name: "space.close", args: { id: space.id, confirmed: true } } };
  }
  return { title: "Close tab?", primary: "Close tab", detail: `Ends ${what ?? "everything"} in this tab of ${spaceWord(space)}.`,
    command: { name: "tab.close", args: { id: tab, confirmed: true } } };
}

// Fleet's confirm dialog (fleet-confirm): ↩ confirms, Esc cancels, and each button shows its key. It sizes to its words.
export const confirmOverlay = (ask) => ({ mod: "fleet-confirm", kind: "dialog", width: 400, props: ask });
