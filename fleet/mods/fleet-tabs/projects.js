import { localService, localName, serviceOn, placeMatch } from "./platform-host.js";
import { paths } from "./platform-paths.js";
import { fileApi } from "./platform-files.js";
import { repositoryApi } from "./platform-repositories.js";
import { systemApi } from "./platform-system.js";
// Kanso's projects, by jlopezlira (https://github.com/jlopezlira/herdr-kanso). Apache-2.0.
// A project is a folder you added (kdb's projects table): it stays when its last agent closes,
// and its space is only the part of it that is open now.
import { exec, home } from "herdr";

export const REGISTRY = "fleet.registry"; // shared: the projects, as the database last said

export const trimmed = (path) => (String(path ?? "").length > 1 ? paths.normalize(path) : String(path ?? ""));
export const folderName = (path) => path ? paths.basename(trimmed(path)) || "~" : "~";
// Where a space or project is: its machine ("" here) and folder (home when it has none).
export const placeKey = (machine, folder) => `${machine ?? ""}:${trimmed(folder)}`;
export const keyOfSpace = (w, homeDir) => placeKey(w?.machine, w?.folder || homeDir);
export const keyOfProject = (p) => placeKey(p.machine, p.folder);
export const matchKey = (key) => {
  const text = String(key ?? ""), i = text.indexOf(":");
  return placeMatch(`${text.slice(0, Math.max(i, 0))}:${trimmed(text.slice(i + 1))}`);
};
export const samePlace = (a, b) => matchKey(a) === matchKey(b);

// The projects no open space stands for: each shows as a row of its own, with a way to start an agent in it.
export function closedProjects(projects, spaces, homeDir) {
  const open = new Set(spaces.map((w) => matchKey(keyOfSpace(w, homeDir))));
  return projects.filter((p) => !open.has(matchKey(keyOfProject(p))));
}

export function sameFolders(projects) {
  const likelyPerson = (p) => Number(p.added) % 1000 !== 0;
  return [...Map.groupBy(projects, (p) => matchKey(keyOfProject(p))).values()].filter((rows) => rows.length > 1).map((rows) => {
    const [keep, ...drop] = rows.toSorted((a, b) => Number(likelyPerson(b)) - Number(likelyPerson(a)) || Number(a.added) - Number(b.added) || String(a.id).localeCompare(String(b.id)));
    return { keep, drop };
  });
}

// Fleet: a Mac volume can tell App from app. Only this computer's projects merge, and on macOS only folders the disk says are one.
export async function confirmedMerges(merges) {
  const local = merges.filter(({ keep }) => !keep.machine);
  if (!local.length || localName() !== "macos") return local;
  const { identity } = localService(fileApi);
  const checked = await Promise.all(local.map(async ({ keep, drop }) => {
    const [kept, ...ids] = await Promise.all([keep, ...drop].map((p) => identity(p.folder)));
    return { keep, drop: drop.filter((_, i) => kept && ids[i] === kept) };
  }));
  return checked.filter(({ drop }) => drop.length);
}

// Two projects of the same name show their parent folder too.
export function shownNames(projects) {
  const count = projects.reduce((m, p) => new Map([...m, [p.name, (m.get(p.name) ?? 0) + 1]]), new Map());
  return new Map(projects.map((p) => {
    const parent = paths.basename(paths.dirname(p.folder));
    return [p.id, count.get(p.name) > 1 && parent ? `${parent}/${p.name}` : p.name];
  }));
}

// A space still called after where it is (no name, ~, or its folder's name): one you didn't name yourself.
export const autoNamed = (w, cwd) => !w?.name || w.name === "~" || w.name === folderName(cwd);

// The sidebar's rows (`ordered`: each top row, then its worktrees) with the spaces at one place shown as one:
// every auto-named space at the same machine and folder joins the first such space, its sessions listed under
// that space's heading. The first, the leader, carries `joined` (the others' ids, in order); each other one
// carries `follows` (the leader's id) and comes right after the leader, before its worktrees, so its sessions sit
// under the leader's heading. A space you named, and a worktree under its checkout, stays its own.
export function mergePlaces(rows) {
  const keyOf = (r) => (r.tree || !r.place?.key || !autoNamed(r.w, r.place.cwd) ? null : r.place.key);
  const blocks = rows.reduce((acc, r) => (r.tree && acc.length ? [...acc.slice(0, -1), [...acc.at(-1), r]] : [...acc, [r]]), []);
  const leaders = new Map(blocks.map((b) => [keyOf(b[0]), b[0].w.id]).filter(([k]) => k).toReversed());
  const follows = (b) => { const k = keyOf(b[0]); return Boolean(k) && leaders.get(k) !== b[0].w.id; };
  return blocks.filter((b) => !follows(b)).flatMap(([top, ...kids]) => {
    const k = keyOf(top);
    const joined = k ? blocks.filter((b) => follows(b) && keyOf(b[0]) === k) : [];
    if (!joined.length) return [top, ...kids];
    // A follower's own worktrees (it was a checkout too) stay under it, after it.
    return [{ ...top, joined: joined.map((b) => b[0].w.id) }, ...joined.map(([f]) => ({ ...f, follows: top.w.id })), ...kids, ...joined.flatMap(([, ...fk]) => fk)];
  });
}

// New (⌘N): a shell where you are, as a new tab of the space already open at that folder on that computer
// (the focused one first), and a new space only when none is. Herdr's own space.new made a space every time,
// so sessions started at one folder piled up as spaces of the same name. The run calls, in order.
// A space is where the sidebar says it is (`places`: placesOf, its first pane's folder), so ⌘N's tab lands under the
// heading you see. Below the focused space's folder (you cd'd in), the tab joins that space there.
export function newHere(list, focus, homeDir, places = null) {
  const at = list.find((w) => w.id === focus?.space) ?? null;
  const machine = at?.machine ?? "";
  const placeOf = (w) => trimmed(places?.get(w.id)?.cwd || w.folder || (w.machine ? "" : homeDir));
  const folder = trimmed(focus?.cwd || (at ? placeOf(at) : "") || (machine ? "" : homeDir));
  if (!folder) return [{ name: "space.new", args: { machine } }];
  const ours = (w) => (w.machine ?? "") === machine && Boolean(placeOf(w));
  const here = (w) => ours(w) && placeOf(w) === folder;
  const under = at && ours(at) && paths.within(folder, placeOf(at)) ? at : null;
  const open = (at && here(at) ? at : null) ?? list.find(here) ?? under;
  if (!open) return [{ name: "space.new", args: { folder, machine } }];
  return [...(open.active ? [] : [{ name: "space.select", args: { id: open.id } }]), { name: "tab.new", args: { space: open.id, folder } }];
}

// The spaces open when projects came in are your projects. Home is not one.
export function startingProjects(spaces, homeDir) {
  const all = spaces.filter((w) => w.folder && trimmed(w.folder) !== trimmed(homeDir))
    .map((w) => ({ name: folderName(w.folder), folder: trimmed(w.folder), machine: w.machine ?? "" }));
  return all.filter((p, i) => all.findIndex((x) => samePlace(placeKey(x.machine, x.folder), placeKey(p.machine, p.folder))) === i);
}

// git worktree list --porcelain: the first is the main checkout.
export function parseWorktreeList(out) {
  return String(out ?? "").replace(/\r\n/g, "\n").split(/\n\n+/).map((block) => block.split("\n")).filter((lines) => lines[0]?.startsWith("worktree "))
    .map((lines, i) => {
      const field = (name) => lines.find((l) => l === name || l.startsWith(`${name} `));
      const branch = field("branch")?.slice(7).replace(/^refs\/heads\//, "") ?? null;
      return { path: paths.normalize(lines[0].slice(9)), branch, main: i === 0, detached: Boolean(field("detached")), prunable: Boolean(field("prunable")) };
    });
}

// Makes a worktree in Fleet's folder (or finds the one that branch already has) and prints its path.
// $1 the project's folder, $2 the branch, $3 the base folder (empty: ~/.fleet/worktrees, for another machine).
// { path, made } or { error }.
export async function addWorktree({ folder, machine = null, branch, base = "", from = "" }) {
  const name = String(branch ?? "").trim();
  if (!name) return { error: "Name the branch." };
  if (name.startsWith("-")) return { error: "A branch name can't start with -." };
  const repositories = await serviceOn(repositoryApi, machine);
  const r = await repositories.createWorktree(folder, name, base, base ? "" : machine ? await (await serviceOn(systemApi, machine)).userHome() : home(), from).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
  const line = String(r.stdout ?? "").trim().split("\n").at(-1) ?? "";
  const [kind, path] = line.split("\t");
  if (r.code !== 0 || !path) return { error: String(r.stderr ?? "").trim().split("\n").filter(Boolean).at(-1) || "git could not make the worktree." };
  return { path, made: kind === "made" };
}

export async function defaultBranch(folder, machine = null) {
  const on = machine ? { on: machine } : {};
  const remote = await exec("git", ["-C", folder, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], on).catch(() => null);
  if (remote?.code === 0 && remote.stdout.trim()) return remote.stdout.trim().replace(/^origin\//, "");
  const here = await exec("git", ["-C", folder, "rev-parse", "--abbrev-ref", "HEAD"], on).catch(() => null);
  return here?.code === 0 ? here.stdout.trim() : "";
}

export async function worktreesOf(folder, machine = null) {
  const r = await exec("git", ["-C", folder, "worktree", "list", "--porcelain"], machine ? { on: machine } : {}).catch(() => null);
  return r?.code === 0 ? parseWorktreeList(r.stdout) : [];
}

// The local folders of these that are not there any more.
export async function missingFolders(folders) {
  if (!folders.length) return new Set();
  const existing = new Set(await localService(fileApi).existing(folders, "directory"));
  return new Set(folders.filter((folder) => !existing.has(folder)));
}

const PROJECT_FIELDS = ["id", "name", "folder", "machine", "agent", "missing"];
export const sameProjects = (a, b) => Array.isArray(b) && a.length === b.length && a.every((row, i) => PROJECT_FIELDS.every((key) => row[key] === b[i][key]));
