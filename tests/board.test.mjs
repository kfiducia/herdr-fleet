// The board: who is working or waiting on you, waiting first, and what each one's screen says.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone, repoText } from "./helpers.mjs";

const NAMES = ["candidates", "boardRows", "grouped", "groupOf", "parked", "question", "recap", "doing", "tail", "sentence", "excerpt", "nextMode", "age", "looksLikeClaude", "unlisted", "isClaudeScreen", "screenState", "withScreenState"];
const lib = () => load("fleet-board/board-model.js", NAMES);
const screen = (name) => repoText(`tests/fixtures/board/${name}.txt`);

const agent = (address, status, more = {}) => ({ address, pane: `p-${address}`, status, title: `✳ ${address}`, space_name: "~", tab_name: "1", ...more });
const term = (address, more = {}) => ({ address, state: "live", labels: {}, turn: 3, status_ms: 1000, ...more });

test("Groups: needs you, then unknown, finished, working; idle is not on the board", async () => {
  const { groupOf } = await lib();
  assert.equal(groupOf("blocked"), "blocked");
  assert.equal(groupOf(null), "unknown", "no status is shown, not hidden: it may be waiting on you");
  assert.equal(groupOf("idle"), null);
});

test("Candidates: Herdr's agents, plus Claude terminals Herdr has no status for", async () => {
  const { candidates } = await lib();
  const agents = [agent("t1", "working"), agent("t2", "blocked"), { ...agent("t3", "done"), pane: null }];
  const terms = [term("t1"), term("t2"), term("t3"), term("t4", { title: "✳ Bug PR backlog", status: null }), term("t5", { title: "zsh" }), term("t6", { title: "✳ old", state: "finished" })];
  const panes = [{ pane: "p4", terminal: "t4" }, { pane: "p5", terminal: "t5" }, { pane: "p6", terminal: "t6" }];
  const got = candidates(agents, terms, panes);
  assert.deepEqual(clone(got.map((a) => a.address)), ["t1", "t2", "t4"], "paneless agents, plain shells and finished terminals are left out");
  assert.equal(got[2].name, "Bug PR backlog", "the title without Claude's mark names it");
  assert.equal(got[2].pane, "p4");
});

test("Rows: waiting first, longest waiting first, and a row keeps its place while its group stays", async () => {
  const { boardRows } = await lib();
  const list = [
    { address: "w1", status: "working", changed: 10, labels: {}, turn: 1 },
    { address: "b1", status: "blocked", changed: 50, labels: {}, turn: 1 },
    { address: "b2", status: "blocked", changed: 20, labels: {}, turn: 1 },
    { address: "u1", status: null, changed: 5, labels: {}, turn: 1 },
    { address: "i1", status: "idle", changed: 5, labels: {}, turn: 1 },
  ];
  const first = boardRows(list, {}, 100);
  assert.deepEqual(first.rows.map((r) => r.address), ["b2", "b1", "u1", "w1"]);
  assert.deepEqual(first.rows.map((r) => r.slot), [1, 2, 3, 4]);
  const later = boardRows(list.map((a) => ({ ...a, changed: a.address === "b2" ? 90 : a.changed })), clone(first.since), 200);
  assert.deepEqual(later.rows.map((r) => r.address), ["b2", "b1", "u1", "w1"], "a new status_ms in the same group does not reshuffle");
  const moved = boardRows(list.map((a) => (a.address === "w1" ? { ...a, status: "blocked", changed: 150 } : a)), clone(first.since), 200);
  assert.deepEqual(moved.rows.map((r) => r.address), ["b2", "b1", "w1", "u1"], "a row that starts waiting joins Needs you at the end");
});

test("Parked rows sit in the board's last group, Parked, and leave it when they work, wait or take a turn", async () => {
  const { boardRows, grouped } = await lib();
  const list = [{ address: "p1", status: "idle", labels: { "fleet.settled": "100:3" }, turn: 3, changed: 50 }, { address: "w1", status: "working", labels: {}, turn: 1, changed: 60 },
    { address: "i1", status: "idle", labels: {}, turn: 1, changed: 70 }];
  const { rows } = boardRows(list, {}, 200);
  assert.deepEqual(clone(rows.map((r) => [r.address, r.group])), [["w1", "working"], ["p1", "parked"]], "parked shows, last; plain idle stays off");
  assert.deepEqual(clone(grouped(rows).map((g) => g.label)), ["Working", "Parked"]);
  const back = boardRows(list.map((a) => (a.address === "p1" ? { ...a, status: "blocked" } : a)), {}, 200).rows;
  assert.equal(back.find((r) => r.address === "p1").group, "blocked", "waiting on you takes it out of Parked");
});

test("Parked: settled until it works, waits or takes a turn; snoozed until it waits on you", async () => {
  const { parked } = await lib();
  assert.equal(parked({ "fleet.settled": "100:3" }, "done", 3, 200), true);
  assert.equal(parked({ "fleet.settled": "100:3" }, "done", 4, 200), false, "a new turn brings it back");
  assert.equal(parked({ "fleet.settled": "100:3" }, "blocked", 3, 200), false);
  assert.equal(parked({ "fleet.snooze": "500" }, "done", 3, 200), true);
  assert.equal(parked({ "fleet.snooze": "500" }, "blocked", 3, 200), false, "a snoozed agent that needs you is shown");
});

test("A permission question is read from the screen, without the hints", async () => {
  const { question, sentence, excerpt } = await lib();
  const q = question(screen("question"));
  assert.ok(q, "found");
  assert.ok(q.some((l) => l.includes("git -C ~/github/atlas worktree remove --force")), "the command");
  assert.ok(q.some((l) => l.includes("Do you want to proceed?")));
  assert.ok(!q.some((l) => /Esc to cancel|settings\.json to update hooks|╌/.test(l)), "no hints or dashed rules");
  assert.ok(!q.some((l) => l.includes("2 tasks")), "nothing below the question");
  const said = sentence({ group: "unknown" }, screen("question"));
  assert.ok(said.length > 0 && !said.includes("1. Yes"), said);
  assert.ok(excerpt({ group: "blocked" }, screen("question"), 4).length <= 4);
  assert.equal(question(screen("recap")), null, "a resting prompt asks nothing");
});

test("Finished: the recap; working: the last step and the spinner", async () => {
  const { recap, doing, sentence, tail } = await lib();
  assert.match(recap(screen("recap")), /^The phone app's Settings page is in PR #27/);
  assert.match(recap(screen("recap")), /"merge it"\.$/, "one paragraph to its end");
  const d = doing(screen("working"));
  assert.match(d.step, /^Bash\(kubewait wait-image/);
  assert.match(d.spin, /^\S Cultivating…/, "the spinner's glyph changes every frame");
  assert.match(sentence({ group: "working" }, screen("working")), /^Bash\(/);
  assert.ok(!tail(screen("working"), 6).some((l) => /Opus|manual mode|^❯/.test(l)), "no prompt box or status line");
});

test("The prompt box goes even when Claude writes the session's name into its rule", async () => {
  const { tail, doing } = await lib();
  const t = tail(screen("titled-prompt"), 8);
  assert.ok(!t.some((l) => /Opus|manual mode|Bug PR backlog and auto-merge|^❯/.test(l)), t.join("\n"));
  assert.match(doing(screen("titled-prompt")).spin, /Landing the atlas drafts…/);
});

test("A session that stopped reporting is found by its screen", async () => {
  const { unlisted, isClaudeScreen, candidates } = await lib();
  const agents = [agent("t1", "working")];
  const terms = [term("t1"), term("t2", { title: "Bug PR backlog", status: null }), term("t3", { status: null }), term("t4", { status: null, state: "finished" })];
  const panes = [{ pane: "p2", terminal: "t2" }, { pane: "p4", terminal: "t4" }];
  assert.deepEqual(clone(unlisted(agents, terms, panes)), ["t2"], "only live terminals in a pane, not listed as agents");
  assert.equal(isClaudeScreen(screen("titled-prompt")), true);
  assert.equal(isClaudeScreen(screen("question")), true);
  assert.equal(isClaudeScreen("$ ls\n1. notes.txt\nkfiducia@m2air ~ % "), false, "a numbered list in a shell is not a question");
  assert.deepEqual(clone(candidates(agents, terms, panes, new Set(["t2"])).map((a) => [a.address, a.status])), [["t1", "working"], ["t2", null]]);
});

test("A session with no status takes the state its screen shows, timed from now", async () => {
  const { screenState, withScreenState, tail, doing } = await lib();
  assert.equal(screenState(screen("tip-tail")), "working", "a running spinner");
  assert.equal(screenState(screen("question")), "blocked");
  assert.equal(screenState(screen("recap")), "done");
  assert.equal(screenState("$ ls"), null);
  assert.match(doing(screen("tip-tail")).spin, /Razzle-dazzling…/);
  assert.ok(!tail(screen("tip-tail"), 8).some((l) => /without interrupting|auto-compact|Tip:/.test(l)), "no tip or context meter");
  const rows = withScreenState([{ address: "q", status: null, changed: 5 }, { address: "r", status: "done", changed: 5 }], new Map([["q", screen("tip-tail")]]));
  assert.deepEqual(clone(rows), [{ address: "q", status: "working", unreported: true, changed: null }, { address: "r", status: "done", changed: 5 }]);
});

test("Without a screen, each group still says something", async () => {
  const { sentence, excerpt } = await lib();
  assert.equal(sentence({ group: "blocked" }, null), "Waiting for you");
  assert.equal(sentence({ group: "unknown" }, null), "No status reported");
  assert.deepEqual(clone(excerpt({ group: "done" }, null, 3)), []);
});

test("Modes cycle; ages read short", async () => {
  const { nextMode, age, looksLikeClaude } = await lib();
  assert.deepEqual([nextMode("cards"), nextMode("list"), nextMode("next"), nextMode("bogus")], ["list", "next", "cards", "cards"]);
  assert.deepEqual([age(0, 30000), age(0, 5 * 60000), age(0, 3 * 3600000), age(0, 2 * 86400000)], ["<1m", "5m", "3h", "2d"]);
  assert.equal(looksLikeClaude("⠋ Thinking"), true);
  assert.equal(looksLikeClaude("zsh"), false);
});

// ---- Answering a choice from the board ----

const answerLib = () => load("fleet-board/board-model.js", ["choices", "seen", "settled", "SETTLE_MS", "SEEN_GAP_MS"]);

test("A permission prompt's answers: each option a key gives, Yes the default", async () => {
  const { choices } = await answerLib();
  const ch = choices(screen("permission"));
  assert.ok(ch, "found");
  assert.deepEqual(clone(ch.options.map((o) => o.n)), [1, 2, 3]);
  assert.equal(ch.options[0].label, "Yes");
  assert.match(ch.options[2].label, /^No, and tell Claude/);
  assert.equal(ch.pick, 1, "Yes, first, is the default");
  assert.equal(ch.cursor, 1);
  assert.equal(ch.guarded, false);
  assert.equal(ch.permission, true, "a permission prompt never gets the Enter fallback");
  assert.match(ch.key, /npm test/, "the key carries the question, so a press can tell it changed");
  assert.ok(!/❯/.test(ch.key), "the cursor is not part of the question");
});

test("A question's Recommended option is the default; typing options are left out", async () => {
  const { choices } = await answerLib();
  const ch = choices(screen("recommended"));
  assert.ok(ch, "found");
  assert.deepEqual(clone(ch.options.map((o) => [o.n, o.label])), [[1, "Press the key directly"], [2, "Read the screen again, then press"]],
    "Type something and Chat about this need typing; (Recommended) leaves the label");
  assert.equal(ch.pick, 2);
  assert.equal(ch.cursor, 2);
  assert.equal(ch.permission, false);
});

test("No answers where one key can't answer: several questions, a guard hook's ask, numbered prose, a resting prompt", async () => {
  const { choices } = await answerLib();
  assert.equal(choices(screen("multi-question")), null, "a form with a Submit tab");
  const guarded = choices(screen("question"));
  assert.ok(guarded, "a guard hook's ask still has its buttons");
  assert.equal(guarded.guarded, true, "but is marked, so the hotkey leaves it to a click");
  assert.equal(guarded.pick, 1);
  assert.equal(choices("Here is the plan:\n\n 1. Read it\n 2. Fix it\n"), null, "a numbered list with no cursor is not a menu");
  assert.equal(choices(screen("recap")), null);
  const plain = choices("──────────────────────────────\n Pick one\n ❯ 1. Red\n   2. Blue\n");
  assert.equal(plain.pick, null, "no Recommended and no Yes: no default for the hotkey");
  const rule = "──────────────────────────────\n";
  assert.equal(choices(`${rule} Ready to code?\n ❯ 1. Yes, clear context and auto-accept edits\n   2. No, keep planning\n`).pick, null, "only a permission prompt's bare Yes is a default");
  assert.equal(choices(`${rule} Ship it?\n ❯ 1. Yes\n   2. No\n`).pick, null, "a question's Yes is not a permission");
  assert.equal(choices(`${rule} Name?\n   1. Keep it\n ❯ 2. Type something.\n`), null, "the cursor in a text box: a digit would be typed");
  const wrapped = choices(`${rule} Bash command\n   rm -rf x\n Hook PreToolUse:Bash requires\n confirmation for this command\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`);
  assert.equal(wrapped.guarded, true, "a guard hook's line wrapped by the pane is still seen");
  const brackets = choices(`${rule} Bash command\n   [[ -f x ]] && echo [ ]\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`);
  assert.ok(brackets, "brackets in a command are not checkboxes");
  assert.equal(choices(`${rule} Pick some\n ❯ 1. [ ] Red\n   2. [ ] Blue\n`), null, "checkboxes are");
});

test("A row that starts waiting is read at once, not on the next timed read; once asked, it waits for the timer", async () => {
  const { unreadWaiting } = await load("fleet-board/board-model.js", ["unreadWaiting"]);
  const rows = [{ address: "b1", group: "blocked", at: 50 }, { address: "w1", group: "working", at: 10 }];
  assert.equal(unreadWaiting(rows, new Map()), true, "never read: its answers would wait up to READ_MS");
  assert.equal(unreadWaiting(rows, new Map([["b1", 50]])), false, "read for this wait");
  assert.equal(unreadWaiting(rows, new Map([["b1", 9e12]])), true, "a later or earlier `at` is a new wait, whatever the clocks");
  assert.equal(unreadWaiting([{ address: "w1", group: "working", at: 10 }], new Map()), false, "working rows draw no answers");
  assert.equal(unreadWaiting([{ address: "u1", group: "unknown", at: 5 }], new Map()), true);
});

test("The hotkey waits until the front card has been on screen SETTLE_MS, unchanged and without a gap", async () => {
  const { seen, settled, SETTLE_MS, SEEN_GAP_MS } = await answerLib();
  assert.ok(SETTLE_MS >= 800);
  let front = seen(null, "a", 1000);
  assert.equal(settled(front, "a", 1000 + SETTLE_MS - 1), false, "too soon");
  front = seen(front, "a", 1000 + SETTLE_MS);
  assert.equal(settled(front, "a", 1000 + SETTLE_MS), true);
  assert.equal(settled(front, "b", 1000 + SETTLE_MS), false, "another card or question in front");
  const swapped = seen(front, "b", 1000 + SETTLE_MS + 10);
  assert.equal(settled(swapped, "b", 1000 + SETTLE_MS + 20), false, "a card that just popped in front starts over");
  const away = 1000 + SETTLE_MS + SEEN_GAP_MS + 1;
  assert.equal(settled(front, "a", away), false, "not drawn for a while: the board was off screen");
  assert.equal(settled(seen(front, "a", away), "a", away + 1), false, "back on screen starts the wait over");
  assert.equal(settled(null, null, 5000), false);
});
