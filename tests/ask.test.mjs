// herdr-ask: an agent's request (the fleet.ask label) turns its session to Needs you until you reply.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";

const lib = () => load("fleet-spaces/ask.js", ["parseAsk", "activeAsk", "withAsks", "newAsks", "askFields", "withAlerted"]);
const queue = () => load("fleet-spaces/needs-you.js", ["waitingQueue", "waitingReason", "waitingSignature"]);
const board = () => load("fleet-board/board-model.js", ["candidates", "boardRows", "sentence", "excerpt"]);

test("The label reads back, a pipe in the text included", async () => {
  const { parseAsk } = await lib();
  assert.deepEqual(clone(parseAsk("4|1000|decide|Merge it | or wait?")), { turn: 4, at: 1000, kind: "decide", text: "Merge it | or wait?" });
  assert.equal(parseAsk(""), null);
  assert.equal(parseAsk("x|1|action|t"), null);
  assert.equal(parseAsk("4|1|bogus|t").kind, "action", "an unknown kind reads as action");
});

test("An ask stands on its turn while the agent rests; a reply or new work ends it", async () => {
  const { activeAsk } = await lib();
  const labels = { "fleet.ask": "4|1000|action|Run: ssh fourteen" };
  assert.equal(activeAsk(labels, 4, "done").text, "Run: ssh fourteen");
  assert.equal(activeAsk(labels, 4, "idle").text, "Run: ssh fourteen");
  assert.equal(activeAsk(labels, 5, "done"), null, "you replied: the turn moved");
  assert.equal(activeAsk(labels, 4, "working"), null, "at work again");
  assert.equal(activeAsk({}, 4, "done"), null);
});

test("An asking agent is blocked in the list, the queue and the board, saying what it asked", async () => {
  const { withAsks } = await lib();
  const { waitingQueue, waitingReason } = await queue();
  const agents = [{ address: "t1", pane: "p1", status: "done", title: "A", seq: 1 }, { address: "t2", pane: "p2", status: "done", title: "B", seq: 2 }];
  const terms = [{ address: "t1", state: "live", turn: 3, labels: { "fleet.ask": "3|500|login|Log in to 1Password" } }, { address: "t2", state: "live", turn: 3, labels: {} }];
  const list = withAsks(agents, terms);
  assert.deepEqual(clone(list.map((a) => a.status)), ["blocked", "done"]);
  const rows = waitingQueue(list, terms, new Set(), [], 1000);
  assert.deepEqual(clone(rows.map((r) => [r.address, r.askText, r.askKind, r.at])), [["t1", "Log in to 1Password", "login", 500]]);
  assert.equal(waitingReason(rows[0]), "Log in to 1Password");
  assert.equal(waitingReason({}), "Waiting for you");
  const b = await board();
  const shown = b.boardRows(b.candidates(list, terms, []), {}, 1000).rows;
  assert.deepEqual(clone(shown.map((r) => [r.address, r.group])), [["t1", "blocked"], ["t2", "done"]]);
  assert.equal(b.sentence(shown[0], "any screen"), "Log in to 1Password");
  assert.deepEqual(clone(b.excerpt(shown[0], null, 5)), ["Log in to 1Password"]);
});

test("Setting or clearing the label changes the queue's signature, so the queue is read again", async () => {
  const { waitingSignature } = await queue();
  const agents = [{ address: "t1", status: "done" }];
  const sig = (labels, turn) => waitingSignature(agents, [{ address: "t1", labels, turn }], new Set(), "fleet.name");
  assert.notEqual(sig({}, 3), sig({ "fleet.ask": "3|1|action|x" }, 3));
  assert.notEqual(sig({ "fleet.ask": "3|1|action|x" }, 3), sig({ "fleet.ask": "3|1|action|x" }, 4));
});

test("Each ask alerts once", async () => {
  const { newAsks, askFields } = await lib();
  const row = (address, at) => ({ address, ...askFields(at ? { text: "t", kind: "action", at } : null) });
  assert.deepEqual(clone(newAsks([row("t1", 5), row("t2", 0)], []).map((r) => r.address)), ["t1"]);
  assert.deepEqual(clone(newAsks([row("t1", 5)], [row("t1", 5)])), [], "already alerted");
  assert.deepEqual(clone(newAsks([row("t1", 9)], [row("t1", 5)]).map((r) => r.address)), ["t1"], "a new ask from the same agent");
});

test("Each ask alerts once, even when it leaves the queue and comes back, or the view is rebuilt", async () => {
  const { newAsks, withAlerted } = await lib();
  const ask = { address: "t1", askAt: 500, askText: "Land it?", askKind: "action" };
  // What the view keeps lives in shared state; this stands in for it, and nothing else carries over.
  let stored;
  const ring = (next, before) => { const rows = newAsks(next, before, stored); if (rows.length) stored = withAlerted(stored, rows); return clone(rows.map((r) => r.address)); };
  assert.deepEqual(ring([ask], []), ["t1"], "first time: it rings");
  assert.deepEqual(ring([ask], [ask]), [], "the same queue again: silent");
  assert.deepEqual(ring([], [ask]), [], "it leaves the queue");
  assert.deepEqual(ring([ask], []), [], "and comes back: still silent");
  assert.deepEqual(ring([ask], undefined), [], "a reloaded or second view, with no queue of its own: still silent");
  assert.deepEqual(ring([{ ...ask, askAt: 900 }], [ask]), ["t1"], "a remade ask (new time) rings");
  assert.deepEqual(ring([{ address: "t2", askAt: 0, askText: "x" }], []), [], "no askAt: never an alert");
  assert.deepEqual(clone(stored), ["t1@500", "t1@900"]);
});

test("The alerted list keeps the newest asks only", async () => {
  const { withAlerted } = await lib();
  const rows = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ address: "t", askAt: from + i + 1 }));
  assert.deepEqual(clone(withAlerted(["t@1"], rows(1))), ["t@1"], "an ask already kept isn't added twice");
  assert.deepEqual(clone(withAlerted(withAlerted([], rows(3)), rows(2, 3), 4)), ["t@2", "t@3", "t@4", "t@5"], "past the limit, the oldest goes");
  assert.equal(withAlerted(null, rows(250)).length, 200);
  const { newAsks } = await lib();
  assert.deepEqual(clone(withAlerted({ bad: 1 }, rows(1))), ["t@1"], "a stored value that isn't a list reads as empty");
  assert.equal(newAsks(rows(1), [], "junk").length, 1);
});
