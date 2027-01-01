import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clone, exec, fileExists, load, temporary } from "./helpers.mjs";
import { temporaryKdb } from "./mod-fixtures.mjs";

const unix = { skip: process.platform === "win32" && "The plans switch uses POSIX sh" };
const script = fileURLToPath(new URL("../fleet/mods/fleet-panel/fleet-todo", import.meta.url));
const KEY = "CLAUDE_CODE_ENABLE_TODO_TOOLS";

const switchIn = async (t, files) => {
  const HOME = await temporary(t);
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(HOME, name, ".."), { recursive: true });
    await writeFile(join(HOME, name), text);
  }
  const app = join(HOME, "app");
  await mkdir(app);
  const run = (verb) => exec("sh", [script, verb], { cwd: HOME, env: { ...process.env, HOME, HERDR_APP_HOME: app } });
  return { HOME, run, text: (name) => readFile(join(HOME, name), "utf8") };
};

const refused = async (s, says) => {
  const r = await s.run("install");
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, says);
};

test("Showing plans leaves a Codex config whose tools are on one line as it is, says so, and stays off", unix, async (t) => {
  const config = 'model = "x"\ntools = { web_search = true }\n';
  const s = await switchIn(t, { ".codex/config.toml": config });
  await refused(s, /tools\.update_plan/);
  assert.equal(await s.text(".codex/config.toml"), config);
  assert.equal((await s.run("status")).stdout.trim(), "off");
});

test("Showing plans never adds a second env to Claude Code's settings", unix, async (t) => {
  const settings = '{\n    "env": {\n        "A": "1"\n    }\n}\n';
  const s = await switchIn(t, { ".claude/settings.json": settings });
  await refused(s, new RegExp(KEY));
  assert.equal(await s.text(".claude/settings.json"), settings);
  assert.equal((await s.run("status")).stdout.trim(), "off");
});

test("Showing plans stays off when Claude Code's settings can't be written", { skip: unix.skip || (process.getuid?.() === 0 && "root writes anything") }, async (t) => {
  const s = await switchIn(t, { ".claude/settings.json": "{\n}\n" });
  await chmod(join(s.HOME, ".claude/settings.json"), 0o444);
  assert.notEqual((await s.run("install")).code, 0);
  assert.equal((await s.run("status")).stdout.trim(), "off");
  assert.equal(await fileExists(join(s.HOME, ".claude/settings.json.fleet")), false);
});

test("Showing plans turns on where the settings allow it, and off again leaves them as they were", unix, async (t) => {
  const settings = '{\n  "env": {\n    "A": "1"\n  }\n}\n', config = "[tools]\nweb_search = true\n";
  const s = await switchIn(t, { ".claude/settings.json": settings, ".codex/config.toml": config });
  assert.equal((await s.run("install")).stdout.trim(), "on");
  assert.equal(JSON.parse(await s.text(".claude/settings.json")).env[KEY], "1");
  assert.match(await s.text(".codex/config.toml"), /\[tools\.update_plan\]/);
  await s.run("uninstall");
  assert.equal(await s.text(".claude/settings.json"), settings);
  assert.equal(await s.text(".codex/config.toml"), config);
});

const plans = () => load("fleet-panel/todo-plans.js", ["planAgents", "planSql"]);
const q = (s) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);

test("Two Codex agents in one folder are not read, since their plans can't be told apart; Claude Code's are", async () => {
  const { planAgents } = await plans();
  const k = (address, agent, cwd) => ({ address, agent, pid: 1, cwd, state: "live" });
  const read = (...terminals) => clone(planAgents(terminals, (a) => a)).map((a) => a.who);
  assert.deepEqual(read(k("a", "codex", "/w"), k("b", "codex", "/w"), k("c", "codex", "/other")), ["c"]);
  assert.deepEqual(read(k("a", "codex", "/w"), k("b", "pi", "/w")), ["a", "b"]);
  assert.deepEqual(read(k("a", "claude", "/w"), k("b", "claude", "/w")), ["a", "b"]);
});

test("A new conversation in the same terminal sends the steps of the one before it to Earlier", async (t) => {
  const { planSql } = await plans();
  const { db } = await temporaryKdb(t);
  const plan = (session, ...texts) => ({ who: "t1", engine: "claude", project: "", folder: "/w", session, steps: texts.map((text, i) => ({ key: String(i), text, detail: null, state: "next" })) });
  const write = (p, now) => db.run(planSql(p, { now, since: 500, q }).join("\n"));
  await db.run(`INSERT INTO todos(id,project,folder,text,created,"by",by_since) VALUES('own','','/w','By hand',1,'t1',500);`);
  await write(plan("old", "a", "b"), 1000);
  await write(plan("new", "c"), 2000);
  const current = async () => (await db.read("SELECT text FROM todos WHERE by_since=500 ORDER BY text;")).map((r) => r.text);
  assert.deepEqual(clone(await current()), ["By hand", "c"]);
  assert.equal((await db.read("SELECT count(*) AS n FROM todos WHERE by_since=2000;"))[0].n, 2);
  await write(plan("old", "a", "b"), 3000);
  assert.deepEqual(clone(await current()), ["By hand", "a", "b"], "going back to it brings its plan back");
});

test("A project on another computer has one saved key, whatever a mod knows of that computer", async () => {
  const answer = async (command) => ({ code: command === "uname" ? 0 : 1, stdout: "Darwin\n", stderr: "" });
  for (const mod of ["fleet-spaces", "fleet-tabs", "fleet-panel"]) {
    const { projectKey } = await load(`${mod}/kdb.js`, ["projectKey"], { exec: answer, window: () => ({ platform: "macos" }) });
    assert.equal(projectKey({ machine: "mini", folder: "/Users/me/App" }), "mini:/Users/me/App", mod);
    assert.equal(projectKey({ folder: "/Users/me/App" }), ":/users/me/app", mod);
  }
});

test("Projects that differ by case merge only when the disk says they are one folder", async () => {
  const merge = (machine = "") => ({ keep: { id: "a", machine, folder: "/v/App" }, drop: [{ id: "b", machine, folder: "/v/app" }] });
  const confirmed = async (ids, m = merge()) => {
    const host = { window: () => ({ platform: "macos" }), exec: async (_command, args) => (ids[args.at(-1)] ? { code: 0, stdout: `${ids[args.at(-1)]}\n` } : { code: 1, stdout: "" }) };
    const { confirmedMerges } = await load("fleet-spaces/projects.js", ["confirmedMerges"], host);
    return clone(await confirmedMerges([m])).length;
  };
  assert.equal(await confirmed({ "/v/App": "1:5", "/v/app": "1:5" }), 1);
  assert.equal(await confirmed({ "/v/App": "1:5", "/v/app": "1:6" }), 0, "two folders on a case-sensitive volume");
  assert.equal(await confirmed({}), 0, "a volume that is not there");
  assert.equal(await confirmed({ "/v/App": "1:5", "/v/app": "1:5" }, merge("mini")), 0, "another computer's");
});
