// Reading a session (ten seconds in front of you) clears its herdr-ask; flicking past it, or an empty desk, doesn't.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";
import { loadSidebar, mountedState, recorder } from "./sidebar-fixtures.mjs";

const lib = () => load("fleet-spaces/ask-read.js", ["readStep", "withInput", "withoutInput", "isRead", "idleMs"]);

test("macOS's idle time reads in milliseconds", async () => {
  const { idleMs } = await lib();
  assert.equal(idleMs('      "HIDIdleTime" = 107000000\n'), 107);
  assert.equal(idleMs(""), null);
});

test("The ten seconds start at the input, never before the ask came in front", async () => {
  const { readStep, withInput, isRead } = await lib();
  const at = (address, ask = null) => ({ active: true, address, ask });
  const came = readStep(readStep(null, at("t2"), 0), at("t1", "t1@5"), 2000);
  const read = withInput(came, 1000, 2500);
  assert.equal(read.since, 2000, "the click that opened it came just before the look that saw it");
  assert.equal(isRead(read, 11999), false);
  assert.equal(isRead(read, 12000), true);
  assert.equal(withInput(came, 2500, 2500), came, "last used before the previous look: nobody came");
  assert.equal(withInput(came, null, 2500), came, "nothing says: still waiting");
});

test("A new ask on the same session is read on its own", async () => {
  const { readStep } = await lib();
  const first = { ...readStep(null, { active: true, address: "t1", ask: "t1@5" }, 0), since: 0 };
  assert.equal(readStep(first, { active: true, address: "t1", ask: "t1@900" }, 2000).since, null);
});

test("Without an idle time, only moving to the session counts, not an agent missing from one look", async () => {
  const { readStep, withoutInput } = await lib();
  const ask = { active: true, address: "t1", ask: "t1@5" };
  const from = (first) => withoutInput(readStep(readStep(null, first, 0), ask, 2000)).since;
  assert.equal(from({ active: true, address: "t2" }), 2000, "from another session");
  assert.equal(from({ active: false }), 2000, "Herdr came to the front");
  assert.equal(from({ active: true }), null, "no agent known a look ago: a dropped connection");
  assert.equal(from({ active: true, address: "t1" }), null, "it landed while open");
});

// The whole path, from the tracking pass to the label: looks every 2 s, `input` the time of the last key or mouse.
const desk = async ({ status = "done", ask = "3|500|decide|Merge it?", platform = "macos" } = {}) => {
  const ran = [], s = { now: 0, input: -86400000, front: "t2", active: true, gone: false, spaces: [], shown: null };
  class Clock extends Date { static now() { return s.now; } }
  const agents = () => (s.gone ? [] : [{ address: "t1", status }, { address: "t2", status: "idle" }].map((a) => ({ ...a, focused: a.address === s.front })));
  const { Spaces } = await loadSidebar({ ...recorder().host, Date: Clock }, {
    hc: async (args) => { ran.push(clone(args)); return { code: 0, stdout: "" }; },
    exec: async (command) => (command.endsWith("ioreg") ? { code: 0, stdout: `"HIDIdleTime" = ${(s.now - s.input) * 1e6}` } : { code: 1, stdout: "" }),
    window: () => ({ platform, active: s.active }), focused: () => ({ terminal: s.front, shown: s.shown }), agents,
    terminals: () => [{ address: "t1", state: "live", turn: 3, labels: { "fleet.ask": ask } }, { address: "t2", state: "live", turn: 1, labels: {} }],
  });
  const view = Object.assign(new Spaces(), mountedState(), { background: () => ({ allows: () => true }), redraw() {} });
  const look = async () => { view.trackAgents(s.now, s.spaces, {}); await new Promise((done) => setImmediate(done)); };
  const pass = async (ms) => { for (const end = s.now + ms; s.now < end;) { s.now += 2000; await look(); } };
  const cleared = () => ran.filter((args) => args.includes("fleet.ask=")).length;
  await look();
  return { s, look, pass, cleared, open: (address) => { s.front = address; s.input = s.now + 1000; } };
};

test("Opening a session and staying ten seconds clears its ask; flicking past doesn't", async () => {
  const d = await desk();
  d.open("t1");
  await d.pass(6000);
  d.open("t2");
  await d.pass(20000);
  assert.equal(d.cleared(), 0, "six seconds");
  d.open("t1");
  await d.pass(20000);
  assert.equal(d.cleared(), 1);
});

test("An ask on screen with nobody there stays, then clears ten seconds after you're back", async () => {
  const d = await desk();
  d.s.front = "t1";
  await d.pass(300000);
  assert.equal(d.cleared(), 0);
  d.s.input = d.s.now + 1000;
  await d.pass(8000);
  assert.equal(d.cleared(), 0, "not the moment you touch the mouse");
  await d.pass(8000);
  assert.equal(d.cleared(), 1);
});

test("A dropped connection on an empty desk isn't you arriving, on any system", async () => {
  for (const platform of ["macos", "linux"]) {
    const d = await desk({ platform });
    d.s.gone = true;
    d.s.front = "t1";
    await d.pass(2000);
    d.s.gone = false;
    await d.pass(60000);
    assert.equal(d.cleared(), 0, platform);
  }
});

test("Sleep isn't reading time", async () => {
  const d = await desk();
  d.open("t1");
  await d.pass(4000);
  d.s.now += 8 * 3600000;
  await d.look();
  await d.pass(30000);
  assert.equal(d.cleared(), 0, "awake again, nobody there");
  d.s.input = d.s.now + 1000;
  await d.pass(16000);
  assert.equal(d.cleared(), 1);
});

test("Nothing is read behind other apps, with a second window, under another terminal, or at an approval prompt", async () => {
  const cases = { behind: { active: false }, window: { spaces: [{ id: "s", window: "w2" }] }, covered: { shown: "t9" }, prompt: {} };
  for (const [name, change] of Object.entries(cases)) {
    const d = await desk(name === "prompt" ? { status: "blocked", ask: "" } : {});
    Object.assign(d.s, change);
    d.open("t1");
    await d.pass(30000);
    assert.equal(d.cleared(), 0, name);
  }
});

test("On Linux, moving to the session is enough", async () => {
  const d = await desk({ platform: "linux" });
  d.open("t1");
  await d.pass(14000);
  assert.equal(d.cleared(), 1);
});
