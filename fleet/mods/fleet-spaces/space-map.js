// A space's tabs in miniature, beside its name: one small map per tab showing how its panes are split.
// Pure: the drawing is space-map-view.js.

// Tabs shown before the rest fold into "+N".
export const MAP_TABS = 4;

// A tab's panes in a standard arrangement, for a Herdr whose panes() has no `rect` (before 0.1.18-reuse.2):
// the count is right, the shape is a guess. 1 fills; 2 side by side; 3 a half and two stacked; more, a grid.
export function patternRects(n) {
  const count = Math.max(1, Number(n) || 1);
  if (count === 1) return [[0, 0, 1, 1]];
  if (count === 2) return [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]];
  if (count === 3) return [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]];
  const cols = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count / cols);
  return Array.from({ length: count }, (_, i) => [(i % cols) / cols, Math.floor(i / cols) / rows, 1 / cols, 1 / rows]);
}

const isRect = (r) => Array.isArray(r) && r.length === 4 && r.every((v) => Number.isFinite(v));

// panes() grouped by tab, built once per draw: each panes() read copies every pane, so rows never read it themselves.
export const panesByTab = (ps) => {
  const list = ps ?? [];
  return new Map([...new Set(list.map((p) => p.tab))].map((id) => [id, list.filter((p) => p.tab === id)]));
};

// One tab's map: its shown panes' rects from Herdr, else the pattern for its pane count.
// `exact` says which it is. A pane Herdr reports with rect null (hidden, an unshown stack slot) is left out.
export function tabRects(tab, byTab) {
  const own = byTab?.get(tab.id) ?? [];
  const known = own.length > 0 && own.every((p) => p.rect === null || isRect(p.rect));
  const rects = known ? own.map((p) => p.rect).filter(isRect) : [];
  return rects.length ? { rects, exact: true } : { rects: patternRects(tab.panes), exact: false };
}

// The tabs drawn: the first `max`, and the one the space shows always among them (in its place, last).
const drawnTabs = (tabs, max) => {
  const first = tabs.slice(0, max);
  const on = tabs.find((t) => t.active);
  return !on || first.includes(on) ? first : [...first.slice(0, max - 1), on];
};

// A space's maps: its tabs in order, settled ones left out, up to MAP_TABS drawn (the active one always) and the rest counted.
export function spaceMaps(space, byTab, max = MAP_TABS) {
  const tabs = (space?.tabs ?? []).filter((t) => !t.settled);
  const maps = drawnTabs(tabs, max).map((t) => ({ id: t.id, name: t.name, active: Boolean(t.active), ...tabRects(t, byTab) }));
  return { maps, more: Math.max(0, tabs.length - maps.length) };
}

// What the maps say to a pointer: "3 tabs · 2: 4 panes", the panes as drawn.
export function mapsTip({ maps, more }) {
  const total = maps.length + more;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const on = maps.find((m) => m.active);
  return [plural(total, "tab"), on ? `${on.name}: ${plural(on.rects.length, "pane")}` : null].filter(Boolean).join(" · ");
}
