import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./helpers.mjs";

const mod = () => load("fleet-chrome/from-kanso.js", ["fromKanso", "KANSO_KEYS", "DONE"]);
const storeOf = (init) => {
  const store = { ...init };
  return { store, shared: (k) => store[k], setShared: (k, v) => { store[k] = v; } };
};

test("Fleet takes Kanso's settings once, keeps its own, and leaves Kanso's in place", async () => {
  const { fromKanso, DONE } = await mod();
  const s = storeOf({ "kanso.pieces": { a: 1 }, "kanso.names": { m: "Mac" }, "fleet.names": { m: "mine" }, "kanso.layout": "x" });
  assert.equal(fromKanso(s.shared, s.setShared), 1);
  assert.deepEqual(s.store["fleet.pieces"], { a: 1 }, "carried over");
  assert.deepEqual(s.store["fleet.names"], { m: "mine" }, "Fleet's own value wins");
  assert.equal(s.store["fleet.layout"], undefined, "layout intents are Kanso's own");
  assert.deepEqual(s.store["kanso.pieces"], { a: 1 }, "Kanso's key stays");
  assert.ok(s.store[DONE]);

  s.store["kanso.row"] = 3;
  assert.equal(fromKanso(s.shared, s.setShared), 0, "only once");
  assert.equal(s.store["fleet.row"], undefined);
});
