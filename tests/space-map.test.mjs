import test from "node:test";
import assert from "node:assert/strict";
import { patternRects, tabRects, spaceMaps, mapsTip, panesByTab, MAP_TABS } from "../fleet/mods/fleet-spaces/space-map.js";

const tab = (id, panes, more = {}) => ({ id, name: id, panes, active: false, settled: false, ...more });

test("space maps: Herdr's rects draw a tab as it is split", () => {
  const byTab = panesByTab([
    { pane: "a", tab: "t1", rect: [0, 0, 1, 0.5] },
    { pane: "b", tab: "t1", rect: [0, 0.5, 1, 0.5] },
    { pane: "h", tab: "t1", rect: null },
    { pane: "x", tab: "t2", rect: [0, 0, 1, 1] },
  ]);
  assert.deepEqual(tabRects(tab("t1", 3), byTab), { rects: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]], exact: true });
  assert.deepEqual(tabRects(tab("t2", 1), byTab), { rects: [[0, 0, 1, 1]], exact: true });
});

test("space maps: without rects (official Herdr) the pane count takes a standard shape", () => {
  const byTab = panesByTab([{ pane: "a", tab: "t1" }, { pane: "b", tab: "t1" }]);
  assert.deepEqual(tabRects(tab("t1", 2), byTab), { rects: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]], exact: false });
  assert.deepEqual(tabRects(tab("t9", 1), byTab), { rects: [[0, 0, 1, 1]], exact: false });
  assert.deepEqual(tabRects(tab("t9", 1), undefined), { rects: [[0, 0, 1, 1]], exact: false });
  // A rect that is not four finite numbers is no rect: the tab falls back whole.
  assert.equal(tabRects(tab("t1", 1), panesByTab([{ pane: "a", tab: "t1", rect: [0, 0, 1] }])).exact, false);
  assert.equal(patternRects(3).length, 3);
  assert.deepEqual(patternRects(4), [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]);
  assert.equal(patternRects(7).length, 7);
  for (const r of patternRects(7)) assert.ok(r.every((v) => v >= 0 && v <= 1));
});

test("space maps: settled tabs are left out, past four they are counted, the active one is marked", () => {
  const tabs = [tab("t1", 1), tab("t2", 4, { active: true }), tab("t3", 1, { settled: true }), tab("t4", 2), tab("t5", 1), tab("t6", 1)];
  const maps = spaceMaps({ tabs }, new Map());
  assert.equal(MAP_TABS, 4);
  assert.deepEqual(maps.maps.map((m) => [m.id, m.active]), [["t1", false], ["t2", true], ["t4", false], ["t5", false]]);
  assert.equal(maps.more, 1);
  assert.equal(mapsTip(maps), "5 tabs · t2: 4 panes");
  assert.deepEqual(spaceMaps({ tabs: [] }, new Map()), { maps: [], more: 0 });
  assert.deepEqual(spaceMaps(null, null), { maps: [], more: 0 });
});

test("space maps: the tab the space shows is drawn even past the fourth", () => {
  const tabs = [tab("t1", 1), tab("t2", 1), tab("t3", 1), tab("t4", 1), tab("t5", 1), tab("t6", 2, { active: true })];
  const maps = spaceMaps({ tabs }, new Map());
  assert.deepEqual(maps.maps.map((m) => m.id), ["t1", "t2", "t3", "t6"]);
  assert.equal(maps.more, 2);
  assert.equal(mapsTip(maps), "6 tabs · t6: 2 panes");
});

test("space maps: the tooltip counts the panes drawn, not hidden ones", () => {
  const byTab = panesByTab([{ pane: "a", tab: "t1", rect: [0, 0, 1, 1] }, { pane: "s1", tab: "t1", rect: null }, { pane: "s2", tab: "t1", rect: null }]);
  assert.equal(mapsTip(spaceMaps({ tabs: [tab("t1", 3, { active: true })] }, byTab)), "1 tab · t1: 1 pane");
});
