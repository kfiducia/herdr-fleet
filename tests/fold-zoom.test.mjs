// A project's sessions sit in a fold box whose height is the one its rows last measured. Herdr measures in window px,
// zoom included, while `.h()` takes the layout's px: kept as measured, at 120% zoom every box stood a fifth taller than
// its rows, a gap under each group.
import test from "node:test";
import assert from "node:assert/strict";
import { inlineCx } from "./helpers.mjs";
import { loadSidebar, mountedState, recorder } from "./sidebar-fixtures.mjs";

const measured = async (zoom, height) => {
  const rec = recorder();
  const { Spaces } = await loadSidebar(rec.host, { settings: () => (zoom == null ? {} : { zoom }) });
  const view = Object.assign(new Spaces(), mountedState());
  let redrawn = 0;
  view.redraw = () => { redrawn += 1; };
  view.foldBox("s1", true, [rec.node()], Date.now());
  const onSize = rec.handlers["on_size_change:fold-s1-rows"];
  assert.equal(typeof onSize, "function", "the box's rows report their size");
  onSize({ width: 300, height }, inlineCx());
  onSize({ width: 300, height }, inlineCx());
  return { h: view.foldH.s1, redrawn };
};

test("A fold box keeps its rows' height in the layout's px, not the zoomed window's", async () => {
  const { h, redrawn } = await measured(1.2, 120);
  assert.ok(Math.abs(h - 100) < 1e-9, `120 window px at 120% is 100 layout px, got ${h}`);
  assert.equal(redrawn, 1, "the same size again draws nothing new");
});

test("No zoom, or none set: the measured height as it is", async () => {
  assert.equal((await measured(1, 120)).h, 120);
  assert.equal((await measured(null, 120)).h, 120);
});
