// Reading a session (ten seconds in front of you) clears its herdr-ask; flicking past it, or an empty desk, doesn't.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";
import { loadSidebar, recorder } from "./sidebar-fixtures.mjs";

const lib = () => load("fleet-spaces/ask-read.js", ["readStep", "withInput", "awaitsInput", "isRead", "idleMs"]);
const A = { address: "t1", ask: "t1@500" }, B = { address: "t2", ask: null };

test("Coming to a session that asks reads it after ten seconds in front", async () => {
  const { readStep, isRead } = await lib();
  let s = readStep(readStep(null, B, 0), A, 1000);
  assert.equal(isRead(s, 10999), false);
  s = readStep(s, A, 5000);
  assert.equal(isRead(s, 11000), true, "the same look goes on: counted from when you came");
});

test("Flicking past starts over, and so does Herdr going behind", async () => {
  const { readStep, isRead } = await lib();
  let s = readStep(readStep(null, B, 0), A, 1000);
  s = readStep(readStep(s, B, 4000), A, 6000);
  assert.equal(isRead(s, 12000), false, "back for 6 s");
  s = readStep(readStep(s, {}, 13000), A, 60000);
  assert.equal(isRead(s, 61000), false, "Herdr back in front for 1 s");
  assert.equal(isRead(s, 70000), true);
});

test("An ask that lands on the open session, or was there at load, waits for a key or the mouse", async () => {
  const { readStep, withInput, awaitsInput, isRead } = await lib();
  const landed = readStep(readStep(readStep(null, B, 0), { address: "t1", ask: null }, 1000), A, 2000);
  for (const s of [landed, readStep(null, A, 2000)]) {
    assert.equal(awaitsInput(s), true);
    assert.equal(isRead(s, 3600000), false, "an empty desk for an hour: still asking");
    assert.equal(withInput(s, 3600000, 3602000), s, "last used before it landed");
    assert.equal(withInput(s, null, 3602000), s, "nothing says: still waiting");
    const back = withInput(s, 100, 3602000);
    assert.equal(isRead(back, 3611999), false, "ten seconds from when you're back, not from the ask");
    assert.equal(isRead(back, 3612000), true);
  }
});

test("A new ask on the same session is read on its own", async () => {
  const { readStep, isRead } = await lib();
  const s = readStep(readStep(readStep(null, B, 0), A, 1000), { address: "t1", ask: "t1@900" }, 10000);
  assert.equal(isRead(s, 20000), false);
});

test("macOS's idle time reads in milliseconds", async () => {
  const { idleMs } = await lib();
  assert.equal(idleMs('      "HIDIdleTime" = 107000000\n'), 107);
  assert.equal(idleMs(""), null);
});

const sidebar = async ({ status = "done", ask = "3|500|decide|Merge it?", idle = 0 } = {}) => {
  const ran = [], commands = [], front = { address: "t2" };
  const host = { ...recorder().host,
    hc: async (args) => { ran.push(args); return { code: 0, stdout: "" }; },
    exec: async (...args) => { commands.push(args); return { code: 0, stdout: `"HIDIdleTime" = ${idle * 1e6}` }; } };
  const { Spaces } = await loadSidebar(host, {
    window: () => ({ platform: "macos", active: true }),
  });
  const view = new Spaces();
  const terms = new Map([["t1", { address: "t1", turn: 3, labels: { "fleet.ask": ask } }], ["t2", { address: "t2", turn: 1, labels: {} }]]);
  const look = (at, active) => view.trackRead([{ address: "t1", status }, { address: "t2", status: "idle" }].map((a) => ({ ...a, focused: a.address === front.address })), at, terms, active);
  return { view, look, ran, commands, front };
};

test("The sidebar takes the label off the session you read, and only then", async () => {
  const { look, ran, commands, front } = await sidebar();
  look(0, true);
  front.address = "t1";
  look(2000, true);
  look(8000, true);
  assert.equal(ran.length, 0, "six seconds: still asking");
  look(12000, true);
  assert.deepEqual(clone(ran), [["label", "t1", "fleet.ask="]]);
  look(14000, true);
  assert.equal(ran.length, 1, "not again at every look");
  assert.equal(commands.length, 0, "you came to it: no need to ask the system");
});

test("Herdr behind other apps reads nothing, and an approval prompt is never an ask", async () => {
  const behind = await sidebar();
  behind.front.address = "t1";
  for (const at of [0, 20000, 40000]) behind.look(at, false);
  assert.equal(behind.ran.length, 0);
  const prompt = await sidebar({ status: "blocked", ask: "" });
  prompt.look(0, true);
  prompt.front.address = "t1";
  for (const at of [2000, 20000]) prompt.look(at, true);
  assert.equal(prompt.ran.length, 0);
});

test("An ask landing on the open session asks the system for input before it counts", async () => {
  const { view, look, commands, front } = await sidebar();
  front.address = "t1";
  const now = Date.now();
  look(now - 60000, true);
  assert.equal(commands.length, 1);
  await new Promise((done) => setTimeout(done, 5));
  assert.notEqual(view.reading.since, null, "used just now: being read");
});
