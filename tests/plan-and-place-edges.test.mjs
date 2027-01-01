import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clone, drawingHost, exec, fileExists, KIT_NIGHT, load, temporary } from "./helpers.mjs";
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
  const run = (verb, env = {}) => exec("sh", [script, verb], { cwd: HOME, env: { ...process.env, HOME, HERDR_APP_HOME: app, ...env } });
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

const writable = { skip: unix.skip || (process.getuid?.() === 0 && "root writes anything") };
const CLAUDE = ".claude/settings.json", CODEX = ".codex/config.toml";
const setMode = (s, mode) => Promise.all([CLAUDE, CODEX].map((name) => chmod(join(s.HOME, name), mode)));
const turnedOn = async (t, settings, config) => {
  const s = await switchIn(t, { [CLAUDE]: settings, [CODEX]: config });
  assert.equal((await s.run("install")).stdout.trim(), "on");
  return s;
};
const offReadOnly = async (s) => {
  await setMode(s, 0o444);
  return s.run("uninstall");
};
const ready = `{\n  "env": {\n    "${KEY}": "1"\n  }\n}\n`;

test("Plans turn on for an agent already set up when another can't be changed, and off leaves both as they were", unix, async (t) => {
  const config = "tools = { web_search = true }\n";
  const s = await switchIn(t, { [CLAUDE]: ready, [CODEX]: config });
  await refused(s, /update_plan/);
  assert.equal((await s.run("status")).stdout.trim(), "on");
  assert.equal((await s.run("uninstall")).stdout.trim(), "off");
  assert.deepEqual([await s.text(CLAUDE), await s.text(CODEX)], [ready, config]);
});

test("A setting you turned off yourself is not read as on", unix, async (t) => {
  for (const [name, text] of [[CLAUDE, ready.replace('"1"', '"0"')], [CODEX, "[tools.update_plan]\nenabled = false\n"], [CODEX, "[tools]\nupdate_plan = false\n"]]) {
    const s = await switchIn(t, { [name]: text });
    await refused(s, /yourself/);
    assert.equal((await s.run("status")).stdout.trim(), "off", text);
    assert.equal(await s.text(name), text);
  }
});

test("Turning plans off says which file it could not change, and trying again finishes", writable, async (t) => {
  const settings = '{\n  "env": {\n    "A": "1"\n  }\n}\n', config = 'model = "x"\n';
  const s = await turnedOn(t, settings, config);
  const r = await offReadOnly(s);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /settings\.json.*config\.toml/);
  assert.equal((await s.run("status")).stdout.trim(), "on");
  await setMode(s, 0o644);
  assert.equal((await s.run("uninstall")).stdout.trim(), "off");
  assert.deepEqual([await s.text(CLAUDE), await s.text(CODEX)], [settings, config]);
  assert.equal(await fileExists(join(s.HOME, `${CLAUDE}.fleet-was`)), false);
});

test("Tasks shows the plan of the conversation a terminal is in: after going back to one, and after changing agents", async (t) => {
  const { db } = await temporaryKdb(t);
  const since = Date.now() - 60_000;
  const record = (session, engine, kind, body) => `\x1e${["t1", engine, "", "/w", session, kind].join("\x1f")}\n${body}`;
  const claude = (session, subject) => record(session, "claude", "tasks", `\x1d1.json\n${JSON.stringify({ id: "1", subject, status: "pending" })}\n`);
  const codex = record("cx", "codex", "codex", JSON.stringify({ type: "event_msg", payload: { type: "plan_update", plan: [{ step: "codex step", status: "pending" }] } }));
  const now = { agent: "claude", stdout: "" };
  const terminals = () => [{ address: "t1", agent: now.agent, pid: 1, cwd: "/w", state: "live", created_ms: since }];
  const { Tasks } = await load("fleet-panel/tasks.js", ["Tasks"], { ...drawingHost(), theme: () => KIT_NIGHT, spaces: () => [], home: () => "/h", appHome: () => "/app", terminals, exec: async () => ({ code: 0, stdout: now.stdout, stderr: "" }) });
  const { currentSteps } = await load("fleet-panel/todo-sql.js", ["currentSteps"], {});
  const view = Object.assign(Object.create(Tasks.prototype), { agentsOn: { "": true }, shapes: {}, dbOn: async () => ({ sql: (text) => db.run(text) }) });
  await db.run(`INSERT INTO todos(id,project,folder,text,created,"by",by_since) VALUES('own','','/w','By hand',1,'t1',${since});`);
  for (const [agent, stdout, text] of [["claude", claude("a", "first"), "first"], ["claude", claude("b", "second"), "second"], ["claude", claude("a", "first"), "first"], ["codex", codex, "codex step"], ["claude", claude("a", "first"), "first"]]) {
    Object.assign(now, { agent, stdout });
    await view.readAgentPlans("");
    assert.deepEqual(clone((await db.read(currentSteps(null, terminals()))).map((r) => r.text)).sort(), ["By hand", text].sort());
  }
});

test("Turning plans off finishes when Fleet's entries are already gone, even from files it can't write or read", writable, async (t) => {
  const commented = '{\n  // mine\n  "env": {\n    "A": "1"\n  }\n}\n', settings = commented.replace("  // mine\n", ""), config = 'model = "x"\n';
  for (const left of [settings, commented]) {
    const s = await turnedOn(t, settings, config);
    await Promise.all([writeFile(join(s.HOME, CLAUDE), left), writeFile(join(s.HOME, CODEX), config)]);
    const r = await offReadOnly(s);
    assert.equal(r.stdout.trim(), "off", r.stderr);
    assert.deepEqual([await s.text(CLAUDE), await s.text(CODEX)], [left, config]);
  }
});

test("An update_plan that is on beside a tool that is off is on", unix, async (t) => {
  const s = await switchIn(t, { [CODEX]: "tools = { update_plan = true, web_search = false }\n" });
  assert.equal((await s.run("install")).stdout.trim(), "on");
});

// A cat that stops after one line when it reads a file whose name matches, as a full disk would.
const shortCat = async (t, pattern) => {
  const bin = await temporary(t);
  await writeFile(join(bin, "cat"), `#!/bin/sh\ncase "$1" in ${pattern}) head -n 1 "$1"; exit 1 ;; esac\nexec /bin/cat "$@"\n`, { mode: 0o755 });
  return { PATH: [bin, process.env.PATH].join(delimiter) };
};

test("A settings write that stops partway puts the original back; when that fails too, the kept original is named and never written over", unix, async (t) => {
  const config = 'model = "x"\nother = "y"\n', copy = `${CODEX}.fleet-was`;
  const s = await switchIn(t, { [CODEX]: config });
  assert.notEqual((await s.run("install", await shortCat(t, "*.fleet"))).code, 0);
  assert.equal(await s.text(CODEX), config);
  assert.equal(await fileExists(join(s.HOME, copy)), false);

  assert.match((await s.run("install", await shortCat(t, "*.fleet|*.fleet-was"))).stderr, /config\.toml\.fleet-was/);
  assert.equal(await s.text(copy), config);
  await refused(s, /config\.toml\.fleet-was/);
  assert.equal(await s.text(copy), config, "a retry leaves the kept original alone");
});
