// Claude Code sessions too old to report a status: found after a grace, warned about once per run.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";

const old = await load("fleet-spaces/old-agents.js", ["GRACE_MS", "keyOf", "worthALook", "claudeUnder", "silentClaude", "oldClaude", "oldClaudeToast"]);

const claude = { address: "sixteen/t15", created_ms: 1, state: "live", status: null, title: "Machine blocked", program: { key: "claude" }, foreground: { pid: 92581 } };
const wrapped = { address: "fourteen/t10", created_ms: 2, state: "live", status: null, title: "Bug tasks queue", program: { key: "program", shell: false }, foreground: { pid: 76764 } };
const current = { ...claude, address: "t3", status: "idle" };
const shell = { address: "t4", created_ms: 4, state: "live", status: null, title: "", program: { key: "shell", shell: true }, foreground: { pid: 5 } };
// fourteen's process tree: Kiro's wrapper, a login shell, Claude Code from the cask.
const ps = "76764     1 zsh (kiro-cli-term)\n76774 76764 /bin/zsh\n76902 76774 /opt/homebrew/Caskroom/claude-code/2.1.285/claude\n  500     1 vim\n";

test("a claude anywhere under the foreground process, by its file name", () => {
  assert.equal(old.claudeUnder(ps, 76764), true);
  assert.equal(old.claudeUnder(ps, 500), false);
  assert.equal(old.claudeUnder("", 76764), false);
});

test("Claude in front is silent at once; a wrapper only once its tree was looked at and holds Claude", () => {
  assert.equal(old.worthALook(wrapped), true);
  assert.equal(old.worthALook(shell), false);
  assert.equal(old.worthALook(claude), false);
  const terms = [claude, wrapped, current, shell, { ...claude, address: "t9", state: "finished" }];
  assert.deepEqual(clone(old.silentClaude(terms)).map((t) => t.address), ["sixteen/t15"]);
  const looked = { [old.keyOf(wrapped)]: { pid: 76764, claude: true } };
  assert.deepEqual(clone(old.silentClaude(terms, looked)).map((t) => t.address), ["sixteen/t15", "fourteen/t10"]);
  // Another process in front since the look: that answer no longer holds.
  assert.deepEqual(clone(old.silentClaude([{ ...wrapped, foreground: { pid: 9 } }], looked)), []);
});

test("warned only after the grace, and only once", () => {
  const t0 = 1_000_000, terms = [claude, current, shell];
  const first = old.oldClaude({}, terms, [], t0);
  assert.deepEqual(first.warn, []);
  const early = old.oldClaude(first.seen, terms, first.warned, t0 + old.GRACE_MS - 1);
  assert.deepEqual(early.warn, []);
  const due = old.oldClaude(early.seen, terms, early.warned, t0 + old.GRACE_MS);
  assert.deepEqual(clone(due.warn).map((t) => t.address), ["sixteen/t15"]);
  const again = old.oldClaude(due.seen, terms, due.warned, t0 + 10 * old.GRACE_MS);
  assert.deepEqual(again.warn, []);
});

test("one that starts reporting is forgotten; a gone terminal leaves the warned list", () => {
  const t0 = 1_000_000;
  const a = old.oldClaude({}, [claude], [], t0);
  const b = old.oldClaude(a.seen, [{ ...claude, status: "working" }], a.warned, t0 + old.GRACE_MS);
  assert.deepEqual(clone(b.seen), {});
  assert.deepEqual(b.warn, []);
  assert.deepEqual(clone(old.oldClaude({}, [], ["sixteen/t15:1"], t0).warned), []);
});

test("the toast names the session and its machine, and goes there", () => {
  const n = clone(old.oldClaudeToast(wrapped));
  assert.equal(n.title, "Old Claude Code: Bug tasks queue · fourteen");
  assert.equal(n.level, "warning");
  assert.deepEqual(n.action, { name: "pane.focus", args: { terminal: "fourteen/t10", label: "Go there" } });
  assert.match(n.body, /brew upgrade --cask claude-code/);
});
