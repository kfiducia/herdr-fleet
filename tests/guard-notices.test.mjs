import test from "node:test";
import assert from "node:assert/strict";
import { queued, settle, toPost, guardNotification, seenUpTo, FALLBACK_MS, AWAY_SECS } from "../fleet/mods/fleet-guard/guard-notices.js";
import { showLate, sendNotice } from "../fleet/mods/fleet-guard/guard.mjs";

test("Someone away gets the notice from the guard at once (Herdr would only toast it); someone here gets it queued", async () => {
  const shown = [], written = [], errors = [];
  const io = { show: async (t, b) => { shown.push([t, b]); }, read: () => null, write: (_p, v) => written.push(v), now: () => at, report: (k, t) => errors.push(`${k}: ${t}`) };
  await sendNotice("Herdr window restarted", "x", { ...io, idle: async () => AWAY_SECS });
  assert.deepEqual(shown, [["Herdr window restarted", "x"]]);
  assert.equal(written.length, 0, "not queued as well");
  await sendNotice("Agents recycled", "y", { ...io, idle: async () => AWAY_SECS - 1 });
  assert.equal(shown.length, 1);
  assert.deepEqual(written[0].list.map((n) => n.title), ["Agents recycled"]);
  await sendNotice("t", "b", { ...io, idle: async () => AWAY_SECS, show: async () => { throw new Error("no osascript"); } });
  assert.deepEqual(errors, ["error: Notification failed: no osascript"]);
});

const at = 1_000_000;

test("Queued notices get ids that only go up, past what the bar took, even when the clock goes back", () => {
  const one = queued(null, null, "Agents recycled", "2 of 2", at);
  assert.deepEqual(one.list, [{ id: at, at, title: "Agents recycled", body: "2 of 2" }]);
  const two = queued(one, null, "Again", "", at - 5000);
  assert.equal(two.list[1].id, at + 1);
  assert.equal(queued(null, { upTo: at + 50 }, "After a trim", "", at).list[0].id, at + 51);
  let many = null;
  for (let i = 0; i < 30; i += 1) many = queued(many, null, `n${i}`, "", at + i);
  assert.equal(many.list.length, 20);
  assert.equal(many.list.at(-1).title, "n29");
});

test("Unreadable queue and mark files read as empty", () => {
  assert.equal(seenUpTo(null), 0);
  assert.equal(seenUpTo({ upTo: "x" }), 0);
  assert.equal(toPost({ list: [null, { id: "x" }, { id: 1, at: 1 }] }, null), null);
  assert.equal(toPost("garbage", null), null);
});

test("The bar posts what it has not taken, every one of them, and marks the newest", () => {
  const queue = { list: [{ id: 1, at: 1, title: "a", body: "" }, { id: 2, at: 2, title: "b", body: "" }, { id: 3, at: 3, title: "c", body: "" }] };
  assert.deepEqual(toPost(queue, { upTo: 1 }), { post: queue.list.slice(1), seen: { upTo: 3 } });
  assert.equal(toPost(queue, { upTo: 3 }), null);
});

test("The guard keeps waiting notices, shows late ones itself, and drops ones the bar took", () => {
  const queue = { list: [
    { id: 1, at: at - FALLBACK_MS - 1, title: "taken", body: "" },
    { id: 2, at: at - FALLBACK_MS, title: "late", body: "" },
    { id: 3, at: at - 1000, title: "waiting", body: "" },
  ] };
  const { late, queue: rest } = settle(queue, { upTo: 1 }, at);
  assert.deepEqual(late.map((n) => n.title), ["late"]);
  assert.deepEqual(rest.list.map((n) => n.title), ["waiting"]);
});

test("A notice goes out as Herdr's own: shown by the Mac behind other apps, a click opens Memory", () => {
  assert.deepEqual(guardNotification({ id: 7, at, title: "t", body: "b" }), {
    title: "t", body: "b", level: "warning", system: true, tag: "guard:7", action: { name: "fleet-tabs.memory" },
  });
});

test("Each check shows late notices once and rewrites the queue only when it changed", async () => {
  const files = { notices: { list: [{ id: 1, at: at - FALLBACK_MS, title: "late", body: "b" }, { id: 2, at, title: "new", body: "" }] }, seen: null };
  const name = (p) => (p.endsWith("notices-seen.json") ? "seen" : "notices");
  const writes = [], shown = [], errors = [];
  const io = {
    read: (p) => files[name(p)], write: (p, v) => { writes.push(v); files[name(p)] = v; },
    now: () => at, report: (kind, text) => errors.push(`${kind}: ${text}`),
  };
  await showLate({ ...io, show: async (n) => { shown.push(n.title); } });
  assert.deepEqual(shown, ["late"]);
  assert.deepEqual(files.notices.list.map((n) => n.title), ["new"]);
  await showLate({ ...io, show: async (n) => { shown.push(n.title); } });
  assert.deepEqual(shown, ["late"], "not twice");
  assert.equal(writes.length, 1, "an unchanged queue is not rewritten");
  files.notices = { list: [{ id: 3, at: at - FALLBACK_MS, title: "fails", body: "" }] };
  await showLate({ ...io, show: async () => { throw new Error("no osascript"); } });
  assert.deepEqual(errors, ["error: Notification failed: no osascript"]);
  files.notices = null;
  assert.deepEqual(await showLate({ ...io, show: async () => assert.fail("nothing queued") }), []);
});
