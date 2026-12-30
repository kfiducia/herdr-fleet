// ⌘W and ⌘⇧W ask before closing, the installer carries the keys to an existing Fleet section,
// and Resume reads past conversations into rows it can filter and start.
import assert from "node:assert/strict";
import test from "node:test";
import { load, clone } from "./helpers.mjs";
import { mergeKeys } from "../scripts/install.mjs";
import { assertSecondInstallAddsNothing } from "./install-fixtures.mjs";

const ask = () => load("fleet-strip/close-ask.js", ["closePaneAsk", "closeTabAsk", "confirmOverlay"]);
const list = () => load("fleet-spaces/resume-search.js", ["parseSessions", "matching", "shortPath", "ago", "resumeCommand", "found", "keyOfRow", "wordsFor", "wasCut", "LIST_PY"]);

const claude = (pane, tab, extra = {}) => ({ pane, tab, terminal: `t-${pane}`, title: `agent ${pane}`, program: { agent: true, name: "Claude Code" }, status: "working", ...extra });
const shell = (pane, tab) => ({ pane, tab, terminal: `t-${pane}`, title: "zsh", program: { agent: false, name: "zsh" }, status: null });

test("⌘W on one column of several asks to close that agent only, and says the rest stays", async () => {
  const { closePaneAsk } = await ask();
  const sp = [{ id: "sp1", name: "~", machine: null, tabs: [{ id: "tb1" }, { id: "tb2" }] }];
  const ps = [claude("p1", "tb1"), claude("p2", "tb1"), shell("p3", "tb1")];
  const a = closePaneAsk(ps[0], sp, ps);
  assert.equal(a.title, "Close agent?");
  assert.deepEqual(clone(a.command), { name: "pane.close", args: { pane: "p1" } });
  assert.match(a.detail, /The rest of ~ stays/);
  assert.equal(closePaneAsk(ps[2], sp, ps).title, "Close terminal?");
  assert.equal(closePaneAsk(null, sp, ps), null, "nothing focused: nothing to ask");
});

test("⌘W on the last terminal of a space's last tab says the space closes, and closes it confirmed", async () => {
  const { closePaneAsk } = await ask();
  const sp = [{ id: "dark/sp1", name: "api", machine: "dark", tabs: [{ id: "dark/tb1" }] }];
  const ps = [claude("dark/p1", "dark/tb1")];
  const a = closePaneAsk(ps[0], sp, ps);
  assert.equal(a.title, "Close project?");
  assert.match(a.detail, /api on dark/);
  assert.deepEqual(clone(a.command), { name: "space.close", args: { id: "dark/sp1", confirmed: true } });
});

test("⌘⇧W asks before the whole tab goes, counting its terminals and agents", async () => {
  const { closeTabAsk, confirmOverlay } = await ask();
  const ps = [claude("p1", "tb1"), claude("p2", "tb1"), shell("p3", "tb1"), claude("p4", "tb2")];
  const two = [{ id: "sp1", name: "app", machine: null, tabs: [{ id: "tb1" }, { id: "tb2" }] }];
  const a = closeTabAsk("tb1", two, ps);
  assert.equal(a.title, "Close tab?");
  assert.match(a.detail, /3 terminals \(2 agents\)/);
  assert.deepEqual(clone(a.command), { name: "tab.close", args: { id: "tb1", confirmed: true } });
  const one = [{ id: "sp1", name: "app", machine: null, tabs: [{ id: "tb1" }] }];
  assert.deepEqual(clone(closeTabAsk("tb1", one, ps).command), { name: "space.close", args: { id: "sp1", confirmed: true } }, "the last tab takes its space, and says so");
  assert.deepEqual(clone(confirmOverlay(a)), { mod: "fleet-confirm", kind: "dialog", width: 400, props: clone(a) }, "Fleet's confirm: ↩ confirms, Esc cancels, each shown on its button");
});

test("Fleet's keys bind ⌘W to close the column and ⇧⌘W the tab, and name the command the menu should show", async () => {
  const { readFileSync } = await import("node:fs");
  const keys = JSON.parse(readFileSync(new URL("../fleet/keys.json", import.meta.url), "utf8"))["layout:fleet"];
  assert.deepEqual(keys["cmd-w"], { command: "fleet-strip.close", hint: "pane.close" });
  assert.deepEqual(keys["cmd-shift-w"], { command: "fleet-strip.close-tab", hint: "tab.close" });
  assert.equal(keys["cmd-shift-r"], "fleet-spaces.resume");
});

test("install promotes a close key still bound as Fleet shipped it, and leaves yours", () => {
  const ships = { "layout:fleet": { "cmd-w": { command: "fleet-strip.close", hint: "pane.close" } } };
  const asShipped = { "layout:fleet": { "cmd-w": "fleet-strip.close", "cmd-d": "mine.split" } };
  const { keys, added } = mergeKeys(asShipped, ships);
  assert.deepEqual(clone(keys["layout:fleet"]["cmd-w"]), { command: "fleet-strip.close", hint: "pane.close" },
    "the same command, now with the menu's copy of it beside it");
  assert.ok(added.includes("layout:fleet cmd-w (was fleet-strip.close)"), "the install report says which key moved");
  assert.equal(keys["layout:fleet"]["cmd-d"], "mine.split", "a key of yours is not touched");
  const yours = { "layout:fleet": { "cmd-w": { command: "mine.close", hint: "tab.close" } } };
  assert.deepEqual(clone(mergeKeys(yours, ships).keys["layout:fleet"]), yours["layout:fleet"],
    "a binding you wrote yourself is never rewritten, even when its hint looks wrong");
});

test("install brings new keys into a Fleet section you already have, and moves ⇧⌘W only if it is still as shipped", () => {
  const shipped = { "layout:fleet": { "cmd-w": "fleet-strip.close", "cmd-shift-w": "fleet-strip.close-tab", "cmd-d": "fleet-strip.new-right" } };
  const asShipped = { "layout:fleet": { "cmd-shift-w": "fleet-strip.close", "cmd-d": "mine.split" } };
  const { keys, added } = mergeKeys(asShipped, shipped);
  assert.deepEqual(keys["layout:fleet"], { "cmd-shift-w": "fleet-strip.close-tab", "cmd-d": "mine.split", "cmd-w": "fleet-strip.close" });
  assert.ok(added.includes("layout:fleet cmd-shift-w (was fleet-strip.close)"));
  const edited = { "layout:fleet": { "cmd-shift-w": "mine.close" } };
  assert.equal(mergeKeys(edited, shipped).keys["layout:fleet"]["cmd-shift-w"], "mine.close", "your own binding stays");
  assertSecondInstallAddsNothing(keys, shipped);
});

test("Resume reads the script's lines into rows, skips scratch folders and anything that isn't a conversation", async () => {
  const { parseSessions } = await list();
  const id = "1e515eeb-4a1a-4377-97f4-3c415516f564";
  const lines = [
    JSON.stringify({ id, cwd: "/Users/me", title: "Herdr status", prompt: "why", at: 5 }),
    JSON.stringify({ id: "99e636ef-044d-42a0-a5db-3e260f844c0d", cwd: "/private/tmp/claude-501/x/scratchpad", title: "Sleep 60", at: 4 }),
    JSON.stringify({ id: "not-an-id; rm -rf ~", cwd: "/Users/me", title: "x", at: 3 }),
    "Traceback (most recent call last):",
  ].join("\n");
  assert.deepEqual(JSON.parse(JSON.stringify(parseSessions(lines))), [{ id, cwd: "/Users/me", title: "Herdr status", prompt: "why", at: 5 }]);
});

test("Resume narrows by every word typed, in the title, the first message or the folder", async () => {
  const { matching, shortPath, ago } = await list();
  const rows = [
    { id: "a", cwd: "/Users/me/github/dotfiles", title: "Swap hyper-a", prompt: "make hyper a open herdr", at: 0 },
    { id: "b", cwd: "/Users/me", title: "Herdr status waiting", prompt: "status broken", at: 0 },
  ];
  assert.deepEqual(matching(rows, "", "/Users/me").map((r) => r.id), ["a", "b"]);
  assert.deepEqual(matching(rows, "herdr dot", "/Users/me").map((r) => r.id), ["a"]);
  assert.deepEqual(matching(rows, "STATUS", "/Users/me").map((r) => r.id), ["b"]);
  assert.equal(shortPath("/Users/me/github/x", "/Users/me"), "~/github/x");
  assert.equal(shortPath("/Users/meadow", "/Users/me"), "/Users/meadow", "a longer name is not home");
  assert.deepEqual([ago(0, 30_000), ago(0, 5 * 60_000), ago(0, 3 * 3600_000), ago(0, 3 * 86400_000)], ["now", "5m", "3h", "3d"]);
});

test("Resume starts beside you in the conversation's folder here, and in a new project here when the shown one is elsewhere", async () => {
  const { resumeCommand } = await list();
  const row = { id: "1e515eeb-4a1a-4377-97f4-3c415516f564", cwd: "/Users/me/it's here" };
  const here = resumeCommand(row, { id: "sp1", machine: null });
  assert.equal(here.name, "pane.split");
  assert.deepEqual(JSON.parse(JSON.stringify(here.args.argv)), ["sh", "-c", `cd '/Users/me/it'\\''s here' && exec claude --resume ${row.id}`], "the folder is one quoted word");
  const away = resumeCommand(row, { id: "dark/sp1", machine: "dark" });
  assert.deepEqual(JSON.parse(JSON.stringify(away)), { name: "space.new", args: { folder: row.cwd, machine: "", argv: ["claude", "--resume", row.id] } });
  assert.equal(resumeCommand(row, null).name, "space.new", "no project shown: a new one");
});

test("Resume starts another computer's conversation there: beside you when that computer is shown, else in a new project on it", async () => {
  const { resumeCommand } = await list();
  const row = { id: "1e515eeb-4a1a-4377-97f4-3c415516f564", cwd: "/Users/me/app", machine: "dark" };
  assert.equal(resumeCommand(row, { id: "dark/sp1", machine: "dark" }).name, "pane.split");
  assert.deepEqual(clone(resumeCommand(row, { id: "sp1", machine: null })), { name: "space.new", args: { folder: row.cwd, machine: "dark", argv: ["claude", "--resume", row.id] } });
});

test("Resume adds conversations where the words were said after the ones named so, each computer's its own", async () => {
  const { found, parseSessions } = await list();
  const a = "1e515eeb-4a1a-4377-97f4-3c415516f564", b = "99e636ef-044d-42a0-a5db-3e260f844c0d";
  const line = (id, title) => JSON.stringify({ id, cwd: "/w", title, at: 1 });
  const rows = [...parseSessions(line(a, "other")), ...parseSessions(line(b, "kanso"), "dark"), ...parseSessions(line(a, "same id there"), "dark")];
  const hits = [...parseSessions(JSON.stringify({ id: b, cwd: "/w", title: "kanso", at: 1, said: "" }), "dark"), ...parseSessions(JSON.stringify({ id: a, cwd: "/w", title: "other", at: 1, said: "about kanso" }))];
  assert.deepEqual(clone(found(rows, "kanso", "/h", hits)).map((r) => [r.machine ?? null, r.id, r.said ?? null]), [["dark", b, null], [null, a, "about kanso"]]);
  assert.equal(found(rows, "dark", "/h", []).length, 2, "by the computer's name");
});

test("The search finds every word you or Claude said, in any message, and nothing a tool printed", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { LIST_PY } = await list();
  const home = mkdtempSync("/tmp/fleet-resume-"), dir = `${home}/.claude/projects/-w`;
  try {
    mkdirSync(dir, { recursive: true });
    const user = (content) => JSON.stringify({ type: "user", cwd: "/w", message: { content } });
    const claude = (text) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } });
    const file = (id, ...lines) => writeFileSync(`${dir}/${id}.jsonl`, lines.join("\n"));
    file("said", user("Fix the Überwachung"), claude("the Budget is \"done\""));
    file("tool", user("hello"), user([{ type: "tool_result", content: "überwachung budget" }]));
    file("half", user("only the budget"), JSON.stringify({ type: "user", message: "odd" }), '["type":"user"]', JSON.stringify([{ type: "user" }]));
    const run = (q) => execFileSync("python3", ["-c", LIST_PY, home, "90", "200", q], { encoding: "utf8" }).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).id).sort();
    assert.deepEqual(run("überwachung BUDGET"), ["said"]);
    assert.deepEqual(run("budget"), ["half", "said"]);
    assert.deepEqual(run("none"), [], "no title is not the word None");
    assert.deepEqual(run('"done"'), ["said"], "a quote is escaped in the file");
    assert.deepEqual(run("  "), ["half", "said", "tool"], "no words: the list");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("A computer is asked only for the words its own name does not answer, and a search cut short says so", async () => {
  const { wordsFor, wasCut, found } = await list();
  assert.deepEqual([wordsFor("fourteen", "Fourteen deploy"), wordsFor(null, "fourteen deploy"), wordsFor("fourteen", "fourteen")], ["deploy", "fourteen deploy", null]);
  assert.deepEqual([wasCut('{"id": "a"}\n{"cut": true}\n'), wasCut('{"id": "a", "said": "{\\"cut\\": true}"}')], [true, false]);
  const hit = { id: "1", cwd: "/w", title: "t", at: 1 };
  assert.equal(found([], "zzz", "/h", [hit, hit]).length, 1, "one row per conversation");
});

test("An older search's answer is dropped, the same words typed again too, and a computer that fails is named", async () => {
  const waiting = [], timers = [];
  class Field { constructor() { this.text = ""; } on(_e, fn) { this.change = fn; } focus() {} value() { return this.text; } }
  const { Resume } = await load("fleet-spaces/resume-view.js", ["Resume"], { TextField: Field });
  const cx = { notify() {}, spawn: (fn) => fn(cx), timer: { after: (_ms, fn) => timers.push(fn) } };
  const exec = (_cmd, args, options) => (args.length < 6 ? Promise.resolve({ code: 0, stdout: "", stderr: "" })
    : options.on ? Promise.reject(new Error("timed out")) : new Promise((done) => waiting.push(() => done({ code: 0, stderr: "", stdout: JSON.stringify({ id: "1e515eeb-4a1a-4377-97f4-3c415516f564", cwd: "/w", title: "t", at: 1 }) }))));
  const view = new Resume(cx, { exec, home: () => "/h", machines: () => [{ name: "dark", layout: "ready" }, { name: "off", layout: "unavailable" }] });
  const type = (text) => { view.query.text = text; view.query.change(null, cx); };
  const settle = () => new Promise((done) => setTimeout(done, 5));
  type("deploy"); timers.pop()(cx);
  type("deployx"); type("deploy"); timers.pop()(cx);
  waiting[0](); await settle();
  assert.equal(view.hits.length, 0, "the first search is old");
  assert.equal(view.searching, true);
  waiting[1](); await settle();
  assert.deepEqual([view.hits.length, view.searching, clone(view.missed)], [1, false, ["dark"]]);
});

test("A double-click never closes: the second press counts only after a short pause, for any pane", async () => {
  const { Armed, ARM_GAP_MS } = await load("fleet-strip/ui-button.js", ["Armed", "ARM_GAP_MS"], { __armGapMs: null });
  const armed = new Armed(), done = [];
  const cx = { notify() {}, timer: { after() {} } };
  armed.press("close", cx, () => done.push("closed"));
  armed.press("close", cx, () => done.push("closed")); // the second click of a double-click, a moment later
  assert.deepEqual(done, [], "a double-click arms, never closes");
  assert.ok(armed.is("close"), "still armed after the doubled click");
  armed.at -= ARM_GAP_MS; // a deliberate pause
  armed.press("close", cx, () => done.push("closed"));
  assert.deepEqual(done, ["closed"], "a second press after the pause closes");
});

test("The close dialog is Fleet's, naming the action and the key on each answer", async () => {
  const { closePaneAsk, closeTabAsk, confirmOverlay } = await ask();
  const sp = [{ id: "s", name: "app", tabs: [{ id: "a" }, { id: "b" }] }];
  const ps = [{ pane: "p1", tab: "a", terminal: "t1" }, { pane: "p2", tab: "a", terminal: "t2" }];
  const overlay = confirmOverlay(closePaneAsk(ps[0], sp, ps));
  assert.equal(overlay.mod, "fleet-confirm");
  assert.equal(overlay.props.primary, "Close");
  assert.equal(confirmOverlay(closeTabAsk("a", sp, ps)).props.primary, "Close tab");
});
