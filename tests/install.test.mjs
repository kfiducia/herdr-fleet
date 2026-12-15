import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { copyFiles, fleetName, keepSizes, LIVE, localChanges, mergeKeys, parseArgs } from "../scripts/install.mjs";
import { assertSecondInstallAddsNothing } from "./install-fixtures.mjs";
import SHIPPED_KEYS from "../fleet/keys.json" with { type: "json" };

const SCRIPT = fileURLToPath(new URL("../scripts/install.mjs", import.meta.url));
const quietly = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
// Runs `fn` with an empty app home of its own, removed afterwards.
const withHome = (fn, prefix = "fleet-install-") => {
  const home = mkdtempSync(join(tmpdir(), prefix));
  try { return fn(home); } finally { rmSync(home, { recursive: true, force: true }); }
};
// The same, with Fleet already installed into it.
const withInstalled = (fn, prefix) => withHome((home) => {
  quietly(() => copyFiles(home, false, false));
  return fn(home);
}, prefix);

test("install reads only the options it knows, so a typo or --help never runs a real install", () => {
  assert.deepEqual(parseArgs([]), { dry: false, switchTo: true, overwrite: false });
  assert.deepEqual(parseArgs(["--dry-run", "--no-switch", "--overwrite"]), { dry: true, switchTo: false, overwrite: true });
  assert.deepEqual(parseArgs(["--help"]), { help: true });
  assert.deepEqual(parseArgs(["--dry-run", "-h"]), { help: true });
  assert.match(parseArgs(["--dryrun"]).error, /unknown option: --dryrun/);

  // Run for real, with a home that must stay empty: both exit before touching anything.
  withHome((home) => {
    const env = { ...process.env, HERDR_APP_HOME: home };
    const help = spawnSync("node", [SCRIPT, "--help"], { env, encoding: "utf8" });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--overwrite/);
    const typo = spawnSync("node", [SCRIPT, "--overwrit"], { env, encoding: "utf8" });
    assert.equal(typo.status, 2);
    assert.match(typo.stderr, /unknown option: --overwrit/);
    assert.deepEqual(readdirSync(home), []);
  });
});

const backups = (home) => readdirSync(join(home, "data", "fleet-installer")).filter((d) => d.startsWith("backup-")).sort();
const kept = (home, rel) => readFileSync(join(home, "data", "fleet-installer", backups(home).at(-1), rel), "utf8");

test("install stops with a diff when it would overwrite a theme changed since the last install", () => {
  withHome((home) => {
    const theme = join(home, "themes", "fleet.json");
    assert.equal(quietly(() => copyFiles(home, false, false)), true, "a fresh home installs");
    assert.deepEqual(localChanges(home), [], "nothing changed right after an install");

    writeFileSync(theme, readFileSync(theme, "utf8").replace("{", '{\n  "mine": true,'));
    assert.deepEqual(localChanges(home), [join("themes", "fleet.json")]);
    assert.equal(quietly(() => copyFiles(home, true, false)), undefined, "a dry run reports and carries on");
    assert.equal(quietly(() => copyFiles(home, false, false)), false, "a real run stops");
    assert.match(readFileSync(theme, "utf8"), /"mine": true/, "and leaves the change in place");

    assert.equal(quietly(() => copyFiles(home, false, true)), true, "--overwrite replaces it");
    assert.doesNotMatch(readFileSync(theme, "utf8"), /"mine"/);
    assert.match(kept(home, join("themes", "fleet.json")), /"mine": true/, "after keeping a copy");
    assert.deepEqual(localChanges(home), []);
  });
});

test("install replaces the layout Fleet saves into as you work, keeping a copy, without stopping", () => {
  withInstalled((home) => {
    const layout = join(home, LIVE);
    assert.ok(!existsSync(join(home, "data", "fleet-installer")) || backups(home).length === 0, "nothing to keep on a fresh install");
    writeFileSync(layout, readFileSync(layout, "utf8").replace("{", '{\n  "saved": true,'));
    assert.deepEqual(localChanges(home), [], "a saved arrangement never stops an install");
    assert.equal(quietly(() => copyFiles(home, false, false)), true);
    assert.doesNotMatch(readFileSync(layout, "utf8"), /"saved"/);
    assert.match(kept(home, LIVE), /"saved": true/, "the replaced layout is kept");
  });
});

test("install keeps the sidebar, board and panel sizes you chose, and leaves fixed sizes to Fleet", () => {
  const node = (tree, id) => { if (tree.id === id) return tree; for (const c of tree.children ?? []) { const n = node(c, id); if (n) return n; } };
  withInstalled((home) => {
    const layout = `${home}/${LIVE}`;
    const shipped = JSON.parse(readFileSync(layout, "utf8"));
    const mine = JSON.parse(readFileSync(layout, "utf8"));
    node(mine, "sidebar").size.px = 412;
    node(mine, "sidebar").hidden = true;
    node(mine, "board").size.px = 5000; // past its max
    node(mine, "brand").size.px = 99; // a fixed size: Fleet's wins
    writeFileSync(layout, JSON.stringify(mine));
    assert.equal(quietly(() => copyFiles(home, false, false)), true);
    const after = JSON.parse(readFileSync(layout, "utf8"));
    assert.equal(node(after, "sidebar").size.px, 412);
    assert.equal(node(after, "sidebar").hidden, true);
    assert.equal(node(after, "board").size.px, node(shipped, "board").max, "clamped to the new range");
    assert.equal(node(after, "brand").size.px, node(shipped, "brand").size.px);
    assert.equal(node(after, "panel-body").size.px, node(shipped, "panel-body").size.px, "untouched sizes stay as shipped");
  }, "fleet-sizes-");
});

test("keepSizes ignores a saved layout that lacks a node or has no px", () => {
  const shipped = { id: "root", children: [{ id: "sidebar", size: { px: 256 }, min: 76, max: 480 }, { id: "board", size: { px: 368 }, min: 280, max: 900 }] };
  const saved = { id: "root", children: [{ id: "sidebar", size: { weight: 1 } }] };
  assert.deepEqual(keepSizes(shipped, saved), shipped);
  assert.deepEqual(keepSizes(shipped, {}), shipped);
  assert.deepEqual(keepSizes(shipped, { id: "root", children: {} }), shipped, "an odd saved tree is ignored, not a crash");
});

test("install with no record of the last one treats any difference as a change of yours", () => {
  withInstalled((home) => {
    rmSync(join(home, "data"), { recursive: true });
    assert.deepEqual(localChanges(home), [], "the same as this checkout: nothing to lose");
    writeFileSync(join(home, "themes", "fleet.json"), "{}\n");
    assert.deepEqual(localChanges(home), [join("themes", "fleet.json")]);
    assert.ok(!existsSync(join(home, "data")), "checking writes nothing");
  });
});

test("install names Kanso's things as Fleet's", () => {
  assert.equal(fleetName("data/kanso-spend/kanso.db"), "data/fleet-spend/fleet.db");
  assert.equal(fleetName("kanso.pin"), "fleet.pin");
});

test("install merges keys: your Kanso edits carry over, nothing of Kanso's is lost, nothing yours is replaced", () => {
  const mine = {
    global: { "ctrl-k": "app.palette" },
    terminal: { "cmd-f": "kanso-strip.find", "ctrl-1": "terminal" },
    "layout:kanso": { "cmd-j": "kanso-spaces.jump", "cmd-e": "mine.edit" },
  };
  const shipped = {
    terminal: { "cmd-f": "fleet-strip.find", "ctrl-1": "space.select:1", "cmd-g": "fleet-strip.next" },
    "layout:fleet": { "cmd-j": "fleet-spaces.jump" },
    "mod:fleet-spend": { "r": "fleet-spend.refresh" },
  };
  const { keys, added } = mergeKeys(mine, shipped);
  assert.deepEqual(keys["layout:fleet"], { "cmd-j": "fleet-spaces.jump", "cmd-e": "mine.edit" }, "built from your Kanso section");
  assert.deepEqual(keys["layout:kanso"], mine["layout:kanso"], "Kanso's section stays");
  assert.equal(keys.terminal["cmd-f"], "fleet-strip.find", "Kanso's find becomes Fleet's");
  assert.equal(keys.terminal["ctrl-1"], "terminal", "your own binding is kept");
  assert.equal(keys.terminal["cmd-g"], "fleet-strip.next", "a missing key is added");
  assert.deepEqual(keys["mod:fleet-spend"], shipped["mod:fleet-spend"]);
  assert.deepEqual(keys.global, mine.global);
  assert.ok(added.includes("terminal cmd-f (was Kanso's)"));

  assertSecondInstallAddsNothing(keys, shipped);
});

test("install moves the agent keys to ⌘⌥1-9 and the board's to ⌃⌘1-9 where you left them as shipped", () => {
  const mine = { "layout:fleet": { "cmd-alt-1": "fleet-board.go-1", "ctrl-cmd-1": "fleet-spaces.go-agent-1", "cmd-alt-2": "mine.two" } };
  const { keys } = mergeKeys(mine, SHIPPED_KEYS);
  assert.equal(keys["layout:fleet"]["cmd-alt-1"], "fleet-spaces.go-agent-1");
  assert.equal(keys["layout:fleet"]["ctrl-cmd-1"], "fleet-board.go-1");
  assert.equal(keys["layout:fleet"]["cmd-alt-2"], "mine.two", "a key you changed stays");
});

test("install moves the board's answer to ⌃⌥⌘Y and drops ⌃⌥⇧⌘↩ where you left it as shipped", () => {
  const old = "cmd-ctrl-alt-shift-enter";
  const asShipped = mergeKeys({ "layout:fleet": { [old]: "fleet-board.answer" } }, SHIPPED_KEYS).keys["layout:fleet"];
  assert.equal(asShipped["cmd-ctrl-alt-y"], "fleet-board.answer");
  assert.equal(old in asShipped, false);
  const yours = mergeKeys({ "layout:fleet": { [old]: "mine.answer" } }, SHIPPED_KEYS).keys["layout:fleet"];
  assert.equal(yours[old], "mine.answer", "a key you changed stays");
});
