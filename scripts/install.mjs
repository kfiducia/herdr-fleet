// Installs Fleet from this checkout into a Herdr home, and carries a Kanso install's state over.
// Kanso is never changed: its data, keys and labels stay, so its layout keeps working beside Fleet.
//   node scripts/install.mjs [--dry-run] [--no-switch] [--overwrite] (--help for what they do)
// HERDR_APP_HOME picks the home (default ~/.config/herdr-app).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./cli.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "fleet");

// Kanso's name in a key, a folder, a file or a label, as Fleet's.
export const fleetName = (name) => name.replaceAll("kanso", "fleet").replaceAll("Kanso", "Fleet");

// keys.json: Fleet's sections, built from the person's own Kanso sections when they have them
// (their edits survive), else from this checkout. Sections Fleet has already are left alone, and a
// shared section (terminal, global) only gains the keys it lacks, or moves a key bound to Kanso's
// version of the same action over to Fleet's (a shared section serves every layout, so one wins).
// Keys Fleet once shipped bound otherwise: still bound so, they take the new action (an edit of yours stays).
// ⌘⌥1-9 went from the board's rows to the sidebar's agents, and ⌃⌘1-9 the other way (⌘⌥ is the easier reach).
const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const MOVED = {
  "layout:fleet": {
    "cmd-shift-w": "fleet-strip.close",
    ...Object.fromEntries(DIGITS.map((n) => [`cmd-alt-${n}`, `fleet-board.go-${n}`])),
    ...Object.fromEntries(DIGITS.map((n) => [`ctrl-cmd-${n}`, `fleet-spaces.go-agent-${n}`])),
  },
};

// Keys Fleet once shipped and no longer does: still bound as shipped, they are removed (an edit of yours stays).
// The board's answer moved from ⌃⌥⇧⌘↩ to ⌃⌥⌘Y: a Caps-as-Hyper setup sends that chord to its own shortcut.
export const RETIRED = {
  "layout:fleet": { "cmd-ctrl-alt-shift-enter": "fleet-board.answer" },
};

// A key's command: keys.json holds either the command alone or an object naming it (with the
// app command the macOS menu should name, when Fleet's own keys carry a hint beside them).
const command = (binding) => (binding && typeof binding === "object" ? binding.command : binding);
const sameCommand = (have, ships) => typeof have === "string" && typeof ships === "object" && ships !== null && ships.command === have;

export function mergeKeys(mine, shipped) {
  const out = structuredClone(mine);
  const added = [];
  for (const [section, binds] of Object.entries(shipped)) {
    const kanso = section.replace("fleet", "kanso");
    if (section.includes("fleet")) {
      // Fleet's own section, already there: only keys it lacks arrive, and keys still bound as Fleet once shipped them move.
      if (out[section]) {
        for (const [key, action] of Object.entries(binds)) {
          const have = out[section][key];
          const moved = have !== undefined && MOVED[section]?.[key] === command(have) && command(have) !== command(action);
          // Bound to what Fleet ships, and the key is still Fleet's own: it takes whatever Fleet
          // ships beside the command now (a hint, when the menu asks for one). An edit is yours.
          const carried = have !== undefined && !moved && sameCommand(have, action);
          if (have !== undefined && !(moved || carried)) continue;
          out[section] = { ...out[section], [key]: structuredClone(action) };
          added.push(`${section} ${key}${moved || carried ? ` (was ${command(have)})` : ""}`);
        }
        continue;
      }
      const from = kanso !== section && mine[kanso] ? JSON.parse(fleetName(JSON.stringify(mine[kanso]))) : binds;
      out[section] = from;
      added.push(section);
      continue;
    }
    for (const [key, action] of Object.entries(binds)) {
      const have = out[section]?.[key];
      const kansos = have !== undefined && JSON.stringify(have) !== JSON.stringify(action) && fleetName(JSON.stringify(have)) === JSON.stringify(action);
      if (have !== undefined && !kansos) continue;
      out[section] = { ...(out[section] ?? {}), [key]: action };
      added.push(kansos ? `${section} ${key} (was Kanso's)` : `${section} ${key}`);
    }
  }
  for (const [section, gone] of Object.entries(RETIRED)) {
    for (const [key, action] of Object.entries(gone)) {
      if (command(out[section]?.[key]) !== command(action) || shipped[section]?.[key] !== undefined) continue;
      const { [key]: _, ...rest } = out[section];
      out[section] = rest;
      added.push(`${section} ${key} removed (was ${action}, no longer shipped)`);
    }
  }
  return { keys: out, added };
}

const say = (line) => console.log(line);

export const USAGE = `Installs Fleet from this checkout into a Herdr home (HERDR_APP_HOME, default ~/.config/herdr-app).

  node scripts/install.mjs [--dry-run] [--no-switch] [--overwrite]

  --dry-run    say what would change and show the diffs; touch nothing
  --no-switch  don't switch Herdr to the fleet layout afterwards
  --overwrite  replace a theme or layout image you changed since the last install (a copy is kept first)
  -h, --help   show this

A theme or layout image changed since the last install stops the install with a diff: nothing is
copied until you rerun with --overwrite. layouts/fleet.json is different: Fleet's mods save their
live arrangement into it as you work, so it is always replaced, after a copy is kept. The sizes
you chose (sidebar, board and side panel widths, and whether the sidebar is hidden) carry over.
Copies go to data/fleet-installer/backup-<time>/ in the Herdr home.`;

const FLAGS = ["--dry-run", "--no-switch", "--overwrite"];

// The command line, or an error naming the flag it doesn't know (so a typo never runs a real install).
export function parseArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true };
  const unknown = argv.filter((a) => !FLAGS.includes(a));
  if (unknown.length) return { error: `unknown option: ${unknown.join(" ")}` };
  return { dry: argv.includes("--dry-run"), switchTo: !argv.includes("--no-switch"), overwrite: argv.includes("--overwrite") };
}

// The layout Fleet's mods rewrite as you work (fleet-strip's layout.set saves its columns into it
// a second after a switch), so a difference there is expected: it is kept, never a reason to stop.
export const LIVE = join("layouts", "fleet.json");
// The shipped layout with the sizes you chose carried over from the one it replaces: a node you can
// size (a px size within a min and max, like the sidebar, board and side panel) keeps its px from
// the saved layout, clamped to the new range, and the sidebar stays hidden or shown. Fixed sizes and
// everything else are the shipped ones, so Fleet's own changes to them still arrive.
export function keepSizes(shipped, saved) {
  const mine = new Map();
  const index = (n) => { if (n?.id) mine.set(n.id, n); if (Array.isArray(n?.children)) n.children.forEach(index); };
  index(saved);
  const carry = (n) => {
    const old = mine.get(n.id);
    const ranged = typeof n.min === "number" && typeof n.max === "number" && typeof n.size?.px === "number";
    const out = { ...n };
    if (old && ranged && typeof old.size?.px === "number") out.size = { ...n.size, px: Math.min(n.max, Math.max(n.min, old.size.px)) };
    if (old && n.id === "sidebar" && typeof old.hidden === "boolean") out.hidden = old.hidden;
    if (Array.isArray(n.children)) out.children = n.children.map(carry);
    return out;
  };
  return carry(shipped);
}

const readJson = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };

// Files only a person changes, as paths under the home: a change there stops the install. Mods are
// Fleet's own and are replaced whole.
const KEPT = () => [join("layouts", "fleet.png"), ...readdirSync(join(SRC, "themes")).filter((f) => f.endsWith(".json")).map((f) => join("themes", f))];
// What the last install wrote, to tell a change made since from Fleet's own update.
const RECORD = (home) => join(home, "data", "fleet-installer", "installed");
const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));

// Installed files that would be overwritten and differ from what the last install put there. With no
// record of the last install (the first one with this check), any difference from this checkout counts.
export function localChanges(home) {
  return KEPT().filter((rel) => {
    const installed = join(home, rel);
    if (!existsSync(installed) || same(installed, join(SRC, rel))) return false;
    const last = join(RECORD(home), rel);
    return !existsSync(last) || !same(installed, last);
  });
}

function showDiff(home, rel) {
  const args = ["-u", "--label", `installed ${rel}`, "--label", `this checkout's ${rel}`, join(home, rel), join(SRC, rel)];
  try { execFileSync("diff", args, { encoding: "utf8" }); }
  catch (e) { say(e.status === 1 ? e.stdout.trimEnd() : `(no diff available for ${rel})`); }
}

export function copyFiles(home, dry, overwrite) {
  const mods = readdirSync(join(SRC, "mods")).filter((m) => m.startsWith("fleet-"));
  const changed = localChanges(home);
  const live = existsSync(join(home, LIVE)) && !same(join(home, LIVE), join(SRC, LIVE));
  if (changed.length) {
    const first = !existsSync(RECORD(home));
    say(first
      ? `no record of the last install, so every difference counts as yours: ${changed.join(", ")}`
      : `changed since the last install: ${changed.join(", ")}`);
    for (const rel of changed) showDiff(home, rel);
  }
  if (dry) {
    if (live) { say(`${LIVE} differs (Fleet saves its live arrangement there); it would be replaced after a copy is kept:`); showDiff(home, LIVE); }
    return say(`would install ${mods.length} mods, the fleet layout and ${readdirSync(join(SRC, "themes")).length} themes`);
  }
  if (changed.length && !overwrite) {
    say("\nNothing was installed. Rerun with --overwrite to replace them (a copy of each is kept first).");
    return false;
  }
  const replaced = [...(live ? [LIVE] : []), ...changed];
  if (replaced.length) {
    const backup = join(home, "data", "fleet-installer", `backup-${Date.now()}`);
    for (const rel of replaced) {
      mkdirSync(join(backup, rel, ".."), { recursive: true });
      cpSync(join(home, rel), join(backup, rel), { force: false, errorOnExist: true }); // never over an earlier copy
    }
    say(`kept a copy of ${replaced.join(", ")} in ${backup}`);
  }
  const saved = live ? readJson(join(home, LIVE)) : null;
  for (const dir of ["layouts", "themes", "mods"]) mkdirSync(join(home, dir), { recursive: true });
  let carried = null;
  try { carried = saved && `${JSON.stringify(keepSizes(readJson(join(SRC, LIVE)), saved), null, 2)}\n`; } catch { /* the shipped layout, as before */ }
  if (carried) writeFileSync(join(home, LIVE), carried);
  else cpSync(join(SRC, LIVE), join(home, LIVE));
  for (const rel of KEPT()) {
    cpSync(join(SRC, rel), join(home, rel));
    mkdirSync(join(RECORD(home), rel, ".."), { recursive: true });
    cpSync(join(SRC, rel), join(RECORD(home), rel));
  }
  // Whole folders: a file removed from a mod here is removed there too.
  for (const m of mods) {
    rmSync(join(home, "mods", m), { recursive: true, force: true });
    cpSync(join(SRC, "mods", m), join(home, "mods", m), { recursive: true });
  }
  say(`installed ${mods.length} mods, the fleet layout and themes`);
  return true;
}

// Any file under dir: a folder a mod only made (herdr-app check makes them too) holds nothing.
const hasFiles = (dir) => existsSync(dir) && readdirSync(dir, { recursive: true, withFileTypes: true }).some((e) => e.isFile());

// data/kanso* -> data/fleet*, only where Fleet has nothing yet. Databases go through sqlite's
// backup, which is consistent while Kanso still writes them; everything else is copied.
function copyData(home, dry) {
  const data = join(home, "data");
  if (!existsSync(data)) return;
  for (const dir of readdirSync(data).filter((d) => d.startsWith("kanso"))) {
    const to = join(data, fleetName(dir));
    if (hasFiles(to)) { say(`data/${dir}: Fleet already has data/${fleetName(dir)}, left as it is`); continue; }
    if (!hasFiles(join(data, dir))) continue;
    if (dry) { say(`would copy data/${dir} to data/${fleetName(dir)}`); continue; }
    const walk = (from, into) => {
      mkdirSync(into, { recursive: true });
      for (const name of readdirSync(from)) {
        const src = join(from, name), dst = join(into, fleetName(name));
        if (statSync(src).isDirectory()) walk(src, dst);
        else if (name.endsWith(".db")) execFileSync("sqlite3", [src, `.backup '${dst.replaceAll("'", "''")}'`]);
        else if (!/\.db-(wal|shm)$/.test(name)) cpSync(src, dst);
      }
    };
    walk(join(data, dir), to);
    say(`copied data/${dir} to data/${fleetName(dir)}`);
  }
}

function mergeKeysFile(home, dry) {
  const file = join(home, "keys.json");
  const mine = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const { keys, added: changes } = mergeKeys(mine, JSON.parse(readFileSync(join(SRC, "keys.json"), "utf8")));
  if (!changes.length) return say("keys.json: nothing to change");
  if (dry) return say(`would change in keys.json: ${changes.join(", ")}`);
  if (existsSync(file)) cpSync(file, `${file}.pre-fleet-${Date.now()}`);
  writeFileSync(`${file}.tmp`, `${JSON.stringify(keys, null, 2)}\n`);
  renameSync(`${file}.tmp`, file);
  say(`keys.json: changed ${changes.join(", ")} (the old file is kept beside it)`);
}

// Labels Kanso keeps on terminals (names, pins, settled, snoozed, sleeping conversations), on every
// machine, copied to Fleet's names. Kanso's labels stay.
function copyLabels(dry) {
  const hc = (...args) => execFileSync("hc", args, { encoding: "utf8" });
  let listed;
  try { listed = JSON.parse(hc("ls", "--json")); } catch { return say("labels: hc is not answering, skipped"); }
  let n = 0;
  for (const { address } of listed.terminals ?? []) {
    let labels;
    try { labels = JSON.parse(hc("get", address, "--json")).labels ?? {}; } catch { continue; }
    const missing = Object.entries(labels).filter(([k]) => k.startsWith("kanso.") && labels[fleetName(k)] === undefined);
    if (!missing.length) continue;
    n += missing.length;
    if (!dry) hc("label", address, ...missing.map(([k, v]) => `${fleetName(k)}=${v}`));
  }
  say(`${dry ? "would copy" : "copied"} ${n} terminal labels`);
}

if (isMain(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { say(USAGE); process.exit(0); }
  if (args.error) { console.error(`${args.error}\n\n${USAGE}`); process.exit(2); }
  const { dry, overwrite } = args;
  const home = process.env.HERDR_APP_HOME || join(homedir(), ".config", "herdr-app");
  if (copyFiles(home, dry, overwrite) === false) process.exit(1);
  copyData(home, dry);
  mergeKeysFile(home, dry);
  copyLabels(dry);
  if (!dry && args.switchTo) execFileSync("herdr-app", ["do", "layout.switch", "--name", "fleet"], { stdio: "inherit" });
}
