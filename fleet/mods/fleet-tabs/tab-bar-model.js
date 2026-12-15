// The tab bar's model: what each tab draws, which tabs fold behind +N, and how the project's computer stands.
import { folderWord } from "./folder-word.js";

/** A tab out of view whose agent waits for you carries the blocked mark; working and done carry none. */
export const tabMark = (tab) => (tab.status === "blocked" && !tab.active ? "blocked" : null);

const PHASES = { loading: "connecting", unavailable: "unreachable" };
/** connected, connecting or unreachable: a project on another computer while its layout loads, or when it cannot be read. */
export const barState = (space, machineList) => {
  if (!space?.machine) return "connected";
  const layout = (machineList ?? []).find((machine) => machine.name === space.machine)?.layout;
  return PHASES[layout] ?? "connected";
};

const spanOf = (widths, gap) => (list) => list.reduce((sum, i) => sum + (widths[i] ?? 0) + gap, -gap);

/** Which tabs show in `room`: all when they fit; else the chosen one and the first that fit beside +N, which takes `more` with its gap, the rest folded in order.
 * An unmeasured tab counts as nothing, so it draws once and is measured; an unmeasured bar (`room` null) folds nothing. */
// Never blank: a tab with no words shows only its × and can't be told apart. A name that is empty or spaces
// falls through to the program, then the pane's own name or title, then the terminal's short address.
const said = (text) => (typeof text === "string" && text.trim() ? text.trim() : null);
export const tabName = (tab, ps = []) => {
  if (tab.named !== false && said(tab.name)) return said(tab.name);
  const lead = ps.find((p) => p.tab === tab.id && p.program?.agent) ?? ps.find((p) => p.tab === tab.id);
  // A title of dots, or one that is just the terminal's address, tells nothing.
  const title = said(lead?.title);
  const told = title && !/^\.+$/.test(title) && title !== lead?.terminal && title !== String(lead?.terminal ?? "").split("/").at(-1) ? title : null;
  return said(lead?.program?.name) ?? said(lead?.name) ?? told ?? said(typeof lead?.terminal === "string" ? lead.terminal.split("/").at(-1) : null) ?? "Terminal";
};

// Every shown tab's label. Two unnamed tabs that would read the same ("zsh", "zsh") each add their folder,
// "zsh · ~" and "zsh · github"; a lone name, or one you gave it, stays as it is.
export function tabLabels(tabs, ps = []) {
  const base = (tabs ?? []).map((tab) => [tab, tabName(tab, ps)]);
  return new Map(base.map(([tab, name]) => {
    const twin = tab.named === false && base.filter(([, other]) => other === name).length > 1;
    // The folder of the pane the tab is named after: its agent's, else its first.
    const lead = twin ? ps.find((p) => p.tab === tab.id && p.program?.agent && p.cwd) ?? ps.find((p) => p.tab === tab.id && p.cwd) : null;
    const dir = folderWord(lead?.cwd);
    return [tab.id, dir ? `${name} \u00b7 ${dir}` : name];
  }));
}

export function foldTabs({ widths, chosen, room, gap, more }) {
  const all = widths.map((_, i) => i);
  const span = spanOf(widths, gap);
  if (room === null || span(all) <= room) return { shown: all, folded: [] };
  const kept = all.filter((i) => i === chosen);
  const others = all.filter((i) => i !== chosen);
  const fits = others.filter((_, n) => span([...kept, ...others.slice(0, n + 1)]) <= room - more);
  const shown = [...kept, ...fits].toSorted((a, b) => a - b);
  return { shown, folded: all.filter((i) => !shown.includes(i)) };
}


/** A tab dragged onto another lands in its place: before it when it moves left, after it when it moves right. */
export const dropSide = (from, to) => (from > to ? "before" : "after");

export const landing = (at, id, hovered) => (hovered ? id : at === id ? null : at);

export const heldOn = (id, from, at) => id === from && Boolean(at) && at !== id;

export function dropMarks(ids, from, at) {
  const i = ids.indexOf(from), j = ids.indexOf(at);
  if (i < 0 || j < 0 || i === j) return {};
  if (dropSide(i, j) === "before") return { [ids[j]]: true };
  return j + 1 < ids.length ? { [ids[j + 1]]: true } : { [ids[j]]: "after" };
}

/** A rename waits until the tab carries the new name; "" asks Herdr for its own name, which nothing can wait for. */
export const renameWaits = (rename, tabs) => Boolean(rename?.name) && tabs.some((tab) => tab.id === rename.id && tab.name !== rename.name);
