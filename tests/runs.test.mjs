// A reboot or a crash leaves a fresh shell under another pid; an /exit leaves the same one. Only the first is cut off.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone, temporary } from "./helpers.mjs";
import { fixture, sidebarOn } from "./perf-harness.mjs";

const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
const runs = () => load("fleet-spaces/runs.js", ["runLabels", "runsDue", "runOf", "lookedNext", "lostNote"]);
const running = (labels = {}, pid = 10) => ({ address: "t1", state: "live", pid, foreground: { pid: 20, argv: ["claude"] }, labels });
const atShell = (pid, labels = {}) => ({ address: "t1", state: "live", pid, foreground: { pid, argv: ["/bin/zsh", "-l"] }, labels });

test("a running Claude's terminal keeps its pid and conversation, written again only when they change", async () => {
  const { runLabels } = await runs();
  assert.deepEqual(clone(runLabels(running(), { pid: 20, sessionId: A })), { "fleet.run": `10:${A}` });
  assert.deepEqual(clone(runLabels(running({ "fleet.run": `10:${A}` }), { pid: 20, sessionId: A })), {});
  assert.deepEqual(clone(runLabels(running({ "fleet.run": `10:${A}` }), { pid: 20, sessionId: B })), { "fleet.run": `10:${B}` }, "/clear starts another conversation");
  assert.equal(runLabels(running(), null), null, "its record could not be read: asked again");
  assert.equal(runLabels(running(), { pid: 21, sessionId: A }), null, "another process's record");
  assert.equal(runLabels(running(), { pid: 20, sessionId: "x; rm -rf ~" }), null);
});

test("the same shell back means you left it; another shell means it was cut off", async () => {
  const { runLabels } = await runs();
  const run = { "fleet.run": `10:${A}` };
  assert.deepEqual(clone(runLabels(atShell(10, run))), { "fleet.run": "" });
  assert.deepEqual(clone(runLabels(atShell(11, run))), { "fleet.run": "", "fleet.resume": A, "fleet.lost": "1" });
  assert.deepEqual(clone(runLabels(atShell(11))), {}, "a plain shell is never anyone's conversation");
  assert.deepEqual(clone(runLabels(atShell(11, { "fleet.run": "10:x; rm -rf ~" }))), {}, "a forged label is nothing");
  assert.equal(runLabels({ ...atShell(11, run), foreground: { pid: 12, argv: ["compinit"] } }), null, "its shell is still starting");
  assert.equal(runLabels({ ...atShell(11, run), state: "finished" }), null);
  assert.equal(runLabels({ ...atShell(11, run), foreground: null }), null, "nothing said about what runs: not taken for a shell");
  assert.equal(runLabels({ ...atShell(11, run), pid: null }), null, "lost, its new shell not there yet");
});

test("what you put to sleep stays asleep, not cut off; a conversation started again by hand is neither", async () => {
  const { runLabels } = await runs();
  assert.deepEqual(clone(runLabels(atShell(11, { "fleet.run": `10:${A}`, "fleet.resume": A }))), { "fleet.run": "" });
  const back = { pid: 20, sessionId: A };
  assert.deepEqual(clone(runLabels(running({ "fleet.resume": A, "fleet.lost": "1" }, 11), back)), { "fleet.run": `11:${A}`, "fleet.lost": "", "fleet.resume": "" });
  assert.deepEqual(clone(runLabels(running({ "fleet.run": `10:${A}`, "fleet.resume": A }), back)), {}, "Sleep writes its mark while Claude still runs: kept");
});

test("a look is due for a Claude here when something changed, or when the last could not tell", async () => {
  const { runsDue } = await runs();
  const k = { address: "t1", state: "live", turn: 1, labels: {} }, threads = { t1: { kind: "claude", pid: 20 } };
  const first = runsDue([k, { ...k, address: "box/t1" }, { ...k, address: "t2" }], { ...threads, "box/t1": { kind: "claude" } }, new Map(), 0, 30);
  assert.deepEqual(clone(first.map((x) => x.address)), ["t1"], "another computer's is its own sidebar's; a plain terminal is nobody's");
  const looked = (ok) => new Map([["t1", { sig: first[0].sig, at: 0, ok }]]);
  assert.equal(runsDue([k], threads, looked(true), 1000, 30).length, 0, "nothing changed");
  assert.equal(runsDue([k], threads, looked(false), 10, 30).length, 0);
  assert.equal(runsDue([k], threads, looked(false), 30, 30).length, 1);
  assert.equal(runsDue([{ ...k, turn: 2 }], threads, looked(true), 1, 30).length, 1);
  assert.equal(runsDue([{ ...k, pid: 11 }], threads, looked(true), 1, 30).length, 1, "a new shell in its place");
  assert.equal(runsDue([{ ...k, labels: { "fleet.run": `10:${A}` } }], {}, new Map(), 0, 30).length, 1, "after a reboot no Claude runs: the label alone is enough");
});

test("Reopen brings back every conversation cut off here, in its own pane, and nothing you put to sleep", async () => {
  const { lostPlan } = await load("fleet-sleep/main.js", ["lostPlan"], { home: () => "/home/me" });
  const shell = (address, labels, program = { shell: true }) => ({ address, state: "live", program, labels });
  const terms = [shell("t1", { "fleet.resume": A, "fleet.lost": "1", "fleet.name": "Rey" }), shell("t2", { "fleet.resume": B }),
    shell("box/t1", { "fleet.resume": A, "fleet.lost": "1" }), shell("t3", { "fleet.resume": B, "fleet.lost": "1" }, { agent: true })];
  assert.deepEqual(clone(lostPlan(terms)), { commands: [], sessions: [
    { name: "Rey", resume: ["send", "t1", `claude --resume ${A}`], clear: null }] });
});

test("a conversation put to sleep right after Reopen is asleep, not cut off", async () => {
  const { labelArgs } = await load("fleet-sleep/main.js", ["labelArgs"], { home: () => "/home/me" });
  assert.deepEqual(clone(labelArgs("t1", A)), ["label", "t1", `fleet.resume=${A}`, "fleet.lost="]);
  assert.deepEqual(clone(labelArgs("t1")), ["label", "t1", "fleet.resume="]);
});

test("a look that can't tell waits twice as long each time, up to an hour, and starts over when something changes", async () => {
  const { runsDue, lookedNext } = await runs();
  const k = { address: "t1", state: "live", labels: { "fleet.run": `10:${A}` } }, [{ sig }] = runsDue([k], {}, new Map(), 0, 30_000);
  const miss = (n, last = null) => (n ? miss(n - 1, lookedNext(last, sig, 0, false)) : last);
  const due = (last, now) => runsDue([k], {}, new Map([["t1", last]]), now, 30_000).length;
  assert.deepEqual([due(miss(1), 29_999), due(miss(1), 30_000), due(miss(3), 119_999), due(miss(3), 120_000), due(miss(20), 3_599_999), due(miss(20), 3_600_000)], [0, 1, 0, 1, 0, 1]);
  assert.equal(lookedNext(miss(5), "other", 0, false).misses, 1);
});

test("the sidebar marks a running Claude, then finds it cut off under a new shell and says so once", async (t) => {
  const f = fixture({ dir: await temporary(t), working: 0 }), said = [];
  f.host.readTextFile = async (file) => JSON.stringify({ pid: Number(/(\d+)\.json$/.exec(file)[1]), sessionId: A });
  f.host.notify = (n) => said.push(n);
  const view = await sidebarOn(f), term = f.terms[0];
  view.threads = { [term.address]: { kind: "claude", pid: term.foreground.pid } };
  await view.trackRuns(0);
  assert.equal(term.labels["fleet.run"], `${term.pid}:${A}`);
  assert.equal(said.length, 0);
  Object.assign(term, { pid: 900, foreground: { pid: 900, argv: ["/bin/zsh", "-l"] }, program: { shell: true } });
  await view.trackRuns(1);
  assert.deepEqual([term.labels["fleet.run"], term.labels["fleet.resume"], term.labels["fleet.lost"]], ["", A, "1"]);
  assert.deepEqual(said.map((n) => [n.title, n.action.name]), [["1 conversation was cut off", "fleet-spaces.reopen"]]);
  await view.trackRuns(2);
  assert.equal(said.length, 1);
});
