// Files used by more than one mod. Herdr loads a mod's files from its own
// folder only, so the source (the one you edit) is copied into every other
// mod that uses it. `--check` fails instead when a copy differs.
import { readFile, writeFile, readdir, rm } from "node:fs/promises";
import { CHECK, isMain } from "./cli.mjs";

const root = new URL("../", import.meta.url);
// Each shared file (relative to the repo), and where it is copied.
const COMMON = [
  { source: "fleet/mods/fleet-panel/caffeine-model.js", copies: ["fleet/mods/fleet-spaces/caffeine-model.js"] },
  { source: "fleet/mods/fleet-panel/preview-open.js", copies: ["fleet/mods/fleet-open-with/preview-open.js"] },
  { source: "fleet/mods/fleet-panel/share.js", copies: ["fleet/mods/fleet-spend/share.js", "fleet/mods/fleet-guard/share.js", "fleet/mods/fleet-dojo/share.js"] },
  // What can be shown, shown when it has something to say, or hidden. Hide stops the work.
  { source: "fleet/mods/fleet-settings/pieces.js", copies: ["fleet-spaces", "fleet-strip", "fleet-chrome", "fleet-tabs", "fleet-status", "fleet-panel", "fleet-sim", "fleet-menu", "fleet-computers"].map((m) => `fleet/mods/${m}/pieces.js`) },
  { source: "fleet/mods/fleet-panel/explain.js", copies: ["fleet/mods/fleet-spaces/explain.js", "fleet/mods/fleet-computers/explain.js"] },
  // The lines every right-click menu ends with, and Hide with its Undo.
  { source: "fleet/mods/fleet-panel/piece-lines.js", copies: ["fleet-spaces", "fleet-strip", "fleet-chrome", "fleet-tabs", "fleet-status", "fleet-menu"].map((m) => `fleet/mods/${m}/piece-lines.js`) },
  // An agent's program icon and name, and the key caps, the same in the tabs, headers, status bar, sidebar and Send.
  { source: "fleet/mods/fleet-spaces/marks.js", copies: ["fleet/mods/fleet-strip/marks.js", "fleet/mods/fleet-status/marks.js", "fleet/mods/fleet-send/marks.js", "fleet/mods/fleet-settings/marks.js", "fleet/mods/fleet-help/marks.js", "fleet/mods/fleet-panel/marks.js", "fleet/mods/fleet-toast/marks.js", "fleet/mods/fleet-menu/marks.js", "fleet/mods/fleet-chrome/marks.js", "fleet/mods/fleet-goto/marks.js"] },
  // Text for an agent, delivered the same from Send and from Look.
  { source: "fleet/mods/fleet-send/deliver.js", copies: ["fleet/mods/fleet-panel/deliver.js", "fleet/mods/fleet-strip/deliver.js"] },
  // What a file is by its name: the preview panel's text, Look's pictures, Open with's "Preview in the panel".
  { source: "fleet/mods/fleet-panel/kinds.js", copies: ["fleet/mods/fleet-open-with/kinds.js"] },
  // The layout writers' helpers: what each keeps, and how a write puts it all back.
  // Fleet's own updates: the footer shows the row, the tab bar (always on
  // screen, unlike the sidebar) checks, tells you and installs from the toast.
  { source: "fleet/mods/fleet-tabs/update.js", copies: ["fleet/mods/fleet-spaces/update.js"] },
  { source: "fleet/mods/fleet-chrome/notices.js", copies: ["fleet/mods/fleet-tabs/notices.js", "fleet/mods/fleet-spaces/notices.js"] },
  { source: "fleet/mods/fleet-spaces/footer-model.js", copies: ["fleet/mods/fleet-chrome/footer-model.js"] },
  // Order of a beta, a release candidate and a stable tag, shared with that updater.
  { source: "fleet/mods/fleet-chrome/release.js", copies: ["fleet/mods/fleet-tabs/release.js", "fleet/mods/fleet-settings/release.js", "fleet/mods/fleet-spaces/release.js", "fleet/mods/fleet-help/release.js"] },
  // A pull request's checks, read one way in the PR panel and the header.
  { source: "fleet/mods/fleet-panel/ghchecks.js", copies: ["fleet/mods/fleet-strip/ghchecks.js"] },
  // The key a second Cmd+F or Ctrl+F uses to select the query in the open bar.
  { source: "fleet/mods/fleet-panel/find-key.js", copies: ["fleet/mods/fleet-strip/find-key.js"] },
  { source: "fleet/mods/fleet-panel/conversation-at.js", copies: ["fleet/mods/fleet-spaces/conversation-at.js"] },
  { source: "fleet/mods/fleet-panel/conversation-on.js", copies: ["fleet/mods/fleet-spaces/conversation-on.js"] },
  // Hachi, the dōjō's shiba, also on fleet help's way into the dōjō.
  // Your pet and the one to choose, in the dōjō and on fleet help's dōjō page; the choice kept in the dōjō's SQLite.
  // The cap a key press lights for a moment, in the dōjō and on help's keyboard page.
  { source: "fleet/mods/fleet-dojo/lit.js", copies: ["fleet/mods/fleet-help/lit.js"] },
  // The Open with popup, from the terminal's menu and from the strip's pane menu.
  { source: "fleet/mods/fleet-open-with/popup.js", copies: ["fleet/mods/fleet-menu/popup.js", "fleet/mods/fleet-strip/popup.js"] },
  { source: "fleet/mods/fleet-strip/launch.js", copies: ["fleet/mods/fleet-menu/launch.js"] },
  // The way into the arrangements dialog, from the tab bar and from the strip.
  { source: "fleet/mods/fleet-arrange/open.js", copies: ["fleet/mods/fleet-strip/open.js", "fleet/mods/fleet-tabs/open.js"] },
  // The view both rename dialogs are, the one-line and the many-line, and the answer they give: a terminal's label, or a command with the new name.
  { source: "fleet/mods/fleet-prompt/rename.js", copies: ["fleet/mods/fleet-prompt-editor/rename.js"] },
  // A folder's short word, the same in Send and in the strip's pane header.
  { source: "fleet/mods/fleet-send/folder.js", copies: ["fleet/mods/fleet-strip/folder.js"] },
  // This computer's herdr-core name: fleet chrome learns it at start, the menu as a fallback.
  { source: "fleet/mods/fleet-chrome/core-name.js", copies: ["fleet/mods/fleet-menu/core-name.js"] },
  // A folder's own name, or "~" for a home folder: the sidebar's rows and the tab bar's twin labels.
  { source: "fleet/mods/fleet-spaces/folder-word.js", copies: ["fleet/mods/fleet-tabs/folder-word.js"] },
  // The one window fleet help and fleet settings share.
  { source: "fleet/mods/fleet-settings/pages.js", copies: ["fleet/mods/fleet-help/pages.js"] },
  { source: "fleet/mods/fleet-settings/installed.js", copies: ["fleet/mods/fleet-help/installed.js", "fleet/mods/fleet-chrome/installed.js"] },
  // The shell of a full-page mod view: Memory draws in it, Containers the same.
  { source: "fleet/mods/fleet-guard/page.js", copies: ["fleet/mods/fleet-containers/page.js"] },
  // The memory guard's notices: it queues them outside Herdr, the tab bar posts them as Herdr's own.
  { source: "fleet/mods/fleet-guard/guard-notices.js", copies: ["fleet/mods/fleet-tabs/guard-notices.js"] },
  // One SQLite file under the app's folder: the stores of arrangements and of the dōjō (and help's copy of it).
  { source: "fleet/mods/fleet-dojo/file-store.js", copies: ["fleet/mods/fleet-arrange/file-store.js"] },
  // Lists by keyboard (j/k, gg/G, Enter, Esc), the same in every menu and list.
  ...["menu-actions.js", "context-menu.js"].map((file) => ({ source: `fleet/mods/fleet-menu/${file}`, copies: ["fleet-tabs", "fleet-strip", "fleet-spaces"].map((m) => `fleet/mods/${m}/${file}`) })),
  { source: "fleet/mods/fleet-strip/needs.js", copies: ["fleet/mods/fleet-spaces/needs.js", "fleet/mods/fleet-status/needs.js"] },
  ...["schedules.js", "projects.js"].map((file) => ({ source: `fleet/mods/fleet-spaces/${file}`, copies: [`fleet/mods/fleet-tabs/${file}`] })),
  ...["limits-model.js", "clock-model.js", "clock.js", "limits.js"].map((file) => ({ source: `fleet/mods/fleet-strip/${file}`, copies: ["fleet-spaces", "fleet-tabs"].map((m) => `fleet/mods/${m}/${file}`) })),
  { source: "fleet/mods/fleet-menu/listkeys.js", copies: ["fleet/mods/fleet-open-with/listkeys.js", "fleet/mods/fleet-spaces/listkeys.js", "fleet/mods/fleet-arrange/listkeys.js", "fleet/mods/fleet-spend/listkeys.js"] },
  // Opening a tab from data: arrangements; Sleep reads a few of its words.
  { source: "fleet/mods/fleet-arrange/tabkit.js", copies: ["fleet/mods/fleet-sleep/tabkit.js", "fleet/mods/fleet-spaces/tabkit.js"] },
  // Reading `ps`: the sidebar's tasks and liveness, the panel's ports.
  { source: "fleet/mods/fleet-spaces/procs.js", copies: ["fleet/mods/fleet-panel/procs.js", "fleet/mods/fleet-guard/procs.js"] },
  // How a Claude Code command resumes a conversation: Sleep labels and wakes with it, Memory
  // recycles with it (under Node), and a tab opened fresh drops what it names.
  { source: "fleet/mods/fleet-sleep/resume.js", copies: ["fleet/mods/fleet-guard/resume.js", "fleet/mods/fleet-arrange/resume.js", "fleet/mods/fleet-spaces/resume.js", "fleet/mods/fleet-menu/resume.js"] },
  { source: "fleet/mods/fleet-menu/recent.js", copies: ["fleet/mods/fleet-tabs/recent.js", "fleet/mods/fleet-spaces/recent.js"] },
  // The left nav's one database: the sidebar owns it, the panels read the same files.
  { source: "fleet/mods/fleet-spaces/since-left-model.js", copies: ["fleet/mods/fleet-panel/since-left-model.js"] },
  { source: "fleet/mods/fleet-spaces/since-left-store.js", copies: ["fleet/mods/fleet-panel/since-left-store.js"] },
  { source: "fleet/mods/fleet-spaces/kdb.js", copies: ["fleet/mods/fleet-panel/kdb.js", "fleet/mods/fleet-tabs/kdb.js", "fleet/mods/fleet-spend/kdb.js"] },
  // Off is a saved row plus hc machine ls. Spend asks neither file from another mod.
  { source: "fleet/mods/fleet-computers/sign-in.js", copies: ["fleet/mods/fleet-spaces/sign-in.js"] },
  { source: "fleet/mods/fleet-computers/lan-route.js", copies: ["fleet/mods/fleet-spaces/lan-route.js"] },
  { source: "fleet/mods/fleet-computers/reach.js", copies: ["fleet/mods/fleet-spaces/reach.js"] },
  { source: "fleet/mods/fleet-computers/nearby.js", copies: ["fleet/mods/fleet-spaces/nearby.js"] },
  { source: "fleet/mods/fleet-settings/defaults.js", copies: ["fleet/mods/fleet-tabs/defaults.js"] },
  ...["project-row.js", "session-row.js"].map((file) => ({ source: `fleet/mods/fleet-spaces/${file}`, copies: [`fleet/mods/fleet-goto/${file}`] })),
  { source: "fleet/mods/fleet-spaces/machines.js", copies: ["fleet/mods/fleet-spend/machines.js", "fleet/mods/fleet-computers/machines.js", "fleet/mods/fleet-goto/machines.js"] },
  // Which panel is open, and the two hooks every panel uses to keep its own state.
  { source: "fleet/mods/fleet-panel/panel-state.js", copies: ["fleet/mods/fleet-tabs/panel-state.js"] },
  { source: "fleet/mods/fleet-sim/registration.js", copies: ["fleet/mods/fleet-tabs/sim-registration.js"] },
  // One key waiter: the sidebar's commands, and Preview's Save, each while that view is up.
  { source: "fleet/mods/fleet-spaces/sidebar.js", copies: ["fleet/mods/fleet-panel/sidebar.js"] },
  // No reassignment anywhere: retry, range, parseOr... in every mod.
  { source: "fleet/mods/fleet-spaces/pure.js", copies: ["fleet-arrange", "fleet-chrome", "fleet-computers", "fleet-containers", "fleet-dojo", "fleet-goto", "fleet-guard", "fleet-help", "fleet-limits", "fleet-menu", "fleet-panel", "fleet-prompt", "fleet-prompt-editor", "fleet-send", "fleet-settings", "fleet-sim", "fleet-sleep", "fleet-spend", "fleet-status", "fleet-strip", "fleet-tabs", "fleet-toast", "fleet-open-with", "fleet-board"].map((m) => `fleet/mods/${m}/pure.js`).concat(["markdown-panel/mods/markdown-panel/pure.js"]) },
  // Who this computer is, and rows exchanged with the others. Spend runs it; the sidebar turns it on per machine.
  { source: "fleet/mods/fleet-spend/sync.js", copies: ["fleet/mods/fleet-spaces/sync.js"] },
  { source: "fleet/mods/fleet-tabs/layout.js", copies: ["fleet/mods/fleet-strip/layout.js", "fleet/mods/fleet-spaces/layout.js", "fleet/mods/fleet-panel/layout.js", "fleet/mods/fleet-open-with/layout.js"] },
  // The Markdown editor: Fleet's preview panel is the source, the standalone
  // markdown-panel mod a copy.
  { source: "fleet/mods/fleet-panel/doc.js", copies: ["markdown-panel/mods/markdown-panel/doc.js"] },
  { source: "fleet/mods/fleet-panel/edit.js", copies: ["markdown-panel/mods/markdown-panel/edit.js"] },
  // A file on another machine, copied here so a picture can be drawn. The markdown editor uses it too.
  { source: "fleet/mods/fleet-panel/remote-file.js", copies: ["markdown-panel/mods/markdown-panel/remote-file.js"] },
  // One wake when a panel that was behind, or hidden, is in front again.
  { source: "fleet/mods/fleet-panel/front.js", copies: ["fleet/mods/fleet-containers/front.js", "fleet/mods/fleet-sim/front.js"] },
  // An agent's herdr-ask request (the fleet.ask label), read the same in the sidebar and on the board.
  { source: "fleet/mods/fleet-spaces/ask.js", copies: ["fleet/mods/fleet-board/ask.js", "fleet/mods/fleet-goto/ask.js"] },
  { source: "fleet/mods/fleet-spaces/term-labels.js", copies: ["fleet/mods/fleet-board/term-labels.js", "fleet/mods/fleet-strip/term-labels.js"] },
  // The sidebar's session row and section heading, the same on the board.
  { source: "fleet/mods/fleet-spaces/session-row.js", copies: ["fleet/mods/fleet-board/session-row.js"] },
  { source: "fleet/mods/fleet-spaces/section.js", copies: ["fleet/mods/fleet-board/section.js"] },
  { source: "fleet/mods/fleet-spaces/header.js", copies: ["fleet/mods/fleet-chrome/header.js"] },
  { source: "fleet/mods/fleet-status/status-bar.js", copies: ["fleet/mods/fleet-strip/status-bar.js"] },
  { source: "fleet/mods/fleet-panel/blocks.js", copies: ["markdown-panel/mods/markdown-panel/blocks.js"] },
  { source: "fleet/mods/fleet-tabs/markdown-handler.sh", copies: ["markdown-panel/mods/markdown-panel/markdown-handler.sh"] },
];

// Platform modules and the panels' kit (ui.js, one ui-<piece>.js per piece, and kit.js for shared compositions): a mod gets only the ones it imports.
const PLATFORM = "fleet/mods/fleet-panel/";
export const sharedFile = (name) => /^(?:(?:platform|ui)(?:-[\w-]+)?|kit)\.js$/.test(name);
const imports = (text) => [...text.matchAll(/^import\s+(?:(?:\{[^}]*\}|\w+|\*\s+as\s+\w+)\s+from\s+)?["']\.\/([^"']+)["'];/gm)].map((match) => match[1]);

export function sharedDependencies(modules, canonical) {
  const needed = new Set();
  const visit = (name) => {
    if (!sharedFile(name) || needed.has(name)) return;
    if (!canonical.has(name)) throw new Error(`Unknown shared module: ${name}`);
    needed.add(name);
    imports(canonical.get(name)).forEach(visit);
  };
  modules.flatMap(imports).forEach(visit);
  return needed;
}

// Every mod folder under fleet/mods, as a path from the repository.
export const fleetModFolders = async () => (await readdir(new URL("fleet/mods/", root), { withFileTypes: true })).filter((entry) => entry.isDirectory())
  .map((entry) => `fleet/mods/${entry.name}/`);
// Every folder that can hold a shared copy: each Fleet mod, and the markdown panel's.
export const sharingFolders = async () => (await fleetModFolders()).concat(["markdown-panel/mods/markdown-panel/"]);

async function importedShares() {
  const canonical = new Map(await Promise.all((await readdir(new URL(PLATFORM, root))).filter(sharedFile)
    .map(async (name) => [name, await readFile(new URL(PLATFORM + name, root), "utf8")])));
  const shared = new Map([...canonical.keys()].map((name) => [name, { source: PLATFORM + name, copies: [] }]));
  const overrides = new Map(COMMON.flatMap(({ source, copies }) => copies.map((copy) => [copy, source])));
  const folders = await sharingFolders();
  const obsolete = [];
  for (const folder of folders) {
    if (folder === PLATFORM) continue;
    const names = await readdir(new URL(folder, root));
    const planned = [...new Set([...names, ...[...overrides.keys()].filter((copy) => copy.startsWith(folder)).map((copy) => copy.slice(folder.length))])];
    const modules = await Promise.all(planned.filter((name) => /\.m?js$/.test(name) && !sharedFile(name))
      .map((name) => readFile(new URL(overrides.get(folder + name) ?? folder + name, root), "utf8")));
    const needed = sharedDependencies(modules, canonical);
    for (const name of needed) shared.get(name).copies.push(folder + name);
    obsolete.push(...names.filter((name) => sharedFile(name) && !needed.has(name)).map((name) => folder + name));
  }
  return { shared: [...shared.values()].filter(({ copies }) => copies.length), obsolete };
}
const imported = await importedShares();
export const SHARED = [...COMMON, ...imported.shared];

if (isMain(import.meta.url)) {
  let stale = 0;
  for (const copy of imported.obsolete) {
    if (CHECK) { console.error(`${copy} is unused: run npm run sync:share`); stale += 1; }
    else { await rm(new URL(copy, root)); console.log(`removed unused ${copy}`); }
  }
  for (const { source: from, copies } of SHARED) {
    const source = await readFile(new URL(from, root), "utf8");
    for (const copy of copies) {
      const target = new URL(copy, root);
      const current = await readFile(target, "utf8").catch(() => null);
      if (current === source) continue;
      if (CHECK) { console.error(`${copy} differs from ${from}: run npm run sync:share`); stale += 1; }
      else { await writeFile(target, source); console.log(`copied ${from} to ${copy}`); }
    }
  }
  process.exit(stale ? 1 : 0);
}
