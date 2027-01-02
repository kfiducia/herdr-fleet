// Two worktrees of one repository changing the same file: found on real git, said once, noise left out.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { load, clone, temporary, gitOk } from "./helpers.mjs";

const mod = () => load("fleet-spaces/overlap.js", ["OVERLAP_SH", "parseChanges", "overlaps", "newOverlaps", "overlapTitle", "overlapBody"]);
const change = (path, file, repo = "/h/github/app") => ({ repo, path, branch: path.split("/").at(-1), file });

test("a file two worktrees changed is one pair; other repositories, changelogs and lockfiles are not", async () => {
  const { overlaps } = await mod();
  const got = clone(overlaps([change("/w/a", "src/x.js"), change("/w/b", "src/x.js"), change("/w/a", "src/y.js"), change("/w/b", "src/y.js"), change("/w/a", "only.js"),
    change("/w/a", "CHANGELOG.md"), change("/w/b", "CHANGELOG.md"), change("/w/a", "pnpm-lock.yaml"), change("/w/b", "pnpm-lock.yaml"), change("/w/c", "src/x.js", "/h/github/other")]));
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].a.branch, got[0].b.branch, got[0].files], ["a", "b", ["src/x.js", "src/y.js"]]);
  assert.equal(overlaps([change("/w/a", "src/gen.json"), change("/w/b", "src/gen.json")], ["gen.json"]).length, 0, "your own list");
  assert.equal(overlaps([change("/w/a", "x"), change("/w/b", "x"), change("/w/c", "x")]).length, 3, "three at it: each pair");
});

test("a stack, or the same content on both sides, is not a pair", async () => {
  const { overlaps, parseChanges } = await mod();
  const w = (path, content, file = "x.js") => `W\t/r\t${path}\t${path.slice(1)}\t${content}\t${file}`;
  assert.equal(overlaps(parseChanges([w("/a", "h1"), w("/b", "h2")].join("\n"))).length, 1);
  assert.equal(overlaps(parseChanges([w("/a", "h1"), w("/b", "h1")].join("\n"))).length, 0, "a cherry-pick, or each one's .env.local");
  const stack = ["C\t/a\tc1", "C\t/b\tc2", "C\t/b\tc1", w("/a", "h1"), w("/b", "h2")];
  assert.equal(overlaps(parseChanges(stack.join("\n"))).length, 0, "b is built on a");
  assert.equal(overlaps(parseChanges(["C\t/a\tc3", ...stack].join("\n"))).length, 0, "a has moved on since");
});

test("a pair is said once while it lasts, and again only after it was gone", async () => {
  const { overlaps, newOverlaps, overlapTitle, overlapBody } = await mod();
  const one = overlaps([change("/w/a", "src/x.js"), change("/w/b", "src/x.js")]);
  const more = overlaps([change("/w/a", "src/x.js"), change("/w/b", "src/x.js"), change("/w/a", "y"), change("/w/b", "y")]);
  assert.equal(newOverlaps(one, null).length, 1);
  assert.equal(newOverlaps(more, one).length, 0);
  assert.equal(newOverlaps(one, []).length, 1);
  assert.equal(overlapTitle(one[0]), "app: two branches change x.js");
  assert.equal(overlapTitle(more[0]), "app: two branches change 2 of the same files");
  assert.equal(overlapBody(one[0]), "a and b");
});

test("the scan reads committed, uncommitted and new files of worktrees at work, and skips idle and merged ones", { skip: process.platform === "win32" ? "Fleet does not scan on Windows" : !gitOk() }, async (t) => {
  const { OVERLAP_SH, parseChanges } = await mod();
  const home = realpathSync(await temporary(t)), repo = join(home, "github", "app");
  mkdirSync(repo, { recursive: true });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" });
  const write = (dir, file, text) => writeFileSync(join(dir, file), text);
  git(repo, "init", "-q", "-b", "main");
  write(repo, "shared file.js", "1\n"); write(repo, "b.js", "1\n");
  git(repo, "add", "."); git(repo, "commit", "-qm", "start");
  const tree = (name) => { const at = join(home, "github", "app.worktrees", name); git(repo, "worktree", "add", "-q", at, "-b", name); return at; };
  const one = tree("one"), two = tree("two"), idle = tree("idle"), squashed = tree("squashed");
  tree("untouched");
  write(one, "shared file.js", "one\n"); git(one, "commit", "-qam", "one");
  write(two, "shared file.js", "two\n"); write(two, "new.js", "n\n");
  write(idle, "shared file.js", "idle\n");
  const old = new Date(Date.now() - 3 * 86400_000);
  utimesSync(join(idle, "shared file.js"), old, old); utimesSync(join(repo, ".git", "worktrees", "idle", "logs", "HEAD"), old, old);
  write(squashed, "b.js", "2\n"); git(squashed, "commit", "-qam", "b");
  git(repo, "merge", "-q", "--squash", "squashed"); git(repo, "commit", "-qm", "squash b");
  mkdirSync(join(home, "Documents"));
  git(repo, "worktree", "add", "-q", join(home, "Documents", "private"), "-b", "private");
  write(join(home, "Documents", "private"), "b.js", "private\n");
  const objects = () => git(repo, "count-objects", "-v"), before = objects();
  const out = execFileSync("bash", ["-c", OVERLAP_SH, "overlap", home, "1440", "500"], { env, encoding: "utf8" });
  assert.equal(objects(), before, "it writes nothing to the repository");
  assert.deepEqual(clone(parseChanges(out)).map((x) => [x.repo, x.branch, x.file]), [[repo, "one", "shared file.js"], [repo, "two", "shared file.js"], [repo, "two", "new.js"]], "nor the worktree in Documents");
});
