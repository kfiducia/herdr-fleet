// Upstream sync: turns a checkout of jlopezlira/herdr-kanso into Fleet's names,
// exactly as the original "Rename Kanso to Fleet" commit (e8bb411d) did:
// run on upstream 0e18b19 it reproduces that commit's tree byte for byte.
//
//   node scripts/rename-from-kanso.mjs <checkout-dir>
//
// It renames paths (kanso -> fleet in any path component, with git mv) and
// rewrites kanso/Kanso/KANSO/kansō in text files. LICENSE, NOTICE,
// CHANGELOG.md and every line that credits jlopezlira stay untouched
// (Apache-2.0 attribution).
//
// Taking a new upstream release. A plain `git merge` of upstream conflicts on
// nearly every file because both sides moved them. Instead, rename upstream
// first and replay it, so that only real overlaps conflict:
//   1. B = upstream commit in the last sync commit's `Upstream-Synced:` trailer.
//      U = the upstream commit to take now.
//   2. In a scratch worktree, detached at B: run this script, commit (R0).
//   3. `git read-tree -u --reset U`, `git clean -fd`, run this script again,
//      commit on top of R0 (R1). Its diff from R0 is upstream's change in
//      Fleet's names.
//   4. In a worktree branched from origin/main:
//      `git cherry-pick --no-commit R1`, then resolve the conflicts.
//   5. Edit only the shared sources (`fleet-panel/ui-*.js` and the other
//      `source:` entries in sync-share.mjs), then run `npm run sync:share`
//      for the copies, and `npm run build:linux-keys`.
//   6. `npm test` (compare its failures with origin/main's own) and
//      `npm run pre-pr -- --checks-only`.
//   7. Commit as ONE signed commit with origin/main as its only parent and a
//      `Upstream-Synced: jlopezlira/herdr-kanso@<U>` trailer. Upstream's
//      commits are mostly unsigned, so their history is not carried.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const root = process.argv[2];
if (!root) throw new Error("usage: node scripts/rename-from-kanso.mjs <checkout-dir>");
const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });

const SKIP = new Set(["LICENSE", "NOTICE", "CHANGELOG.md"]);
const KEEP_LINE = /jlopezlira/;

const word = (s) =>
  s
    .replace(/KANSŌ/g, "FLEET")
    .replace(/Kansō/g, "Fleet")
    .replace(/kansō/g, "fleet")
    .replace(/KANSO/g, "FLEET")
    .replace(/Kanso/g, "Fleet")
    .replace(/kanso/g, "fleet");

const files = git("ls-files", "-z").split("\0").filter(Boolean);
let changed = 0, moved = 0;
for (const f of files) {
  const p = join(root, f);
  if (!SKIP.has(f)) {
    const buf = readFileSync(p);
    if (!buf.includes(0)) {
      const text = buf.toString("utf8");
      if (/kans/i.test(text)) {
        // Two hand follow-ups from e8bb411d: the escaped "kansō" worktree label
        // becomes "fleet"; the pr-inbox fixture keeps modelling upstream's repo.
        const fixture = f === "tests/pr-inbox.test.mjs";
        const line = (l) => {
          if (KEEP_LINE.test(l)) return l;
          if (fixture) return l.split("herdr-kanso").map(word).join("herdr-kanso");
          return word(l.replace(/kans\\u014d/g, "fleet"));
        };
        const out = text.split("\n").map(line).join("\n");
        if (out !== text) { writeFileSync(p, out); changed++; }
      }
    }
  }
  const nf = f.split("/").map(word).join("/");
  if (nf !== f) {
    mkdirSync(dirname(join(root, nf)), { recursive: true });
    git("mv", "-k", f, nf);
    moved++;
  }
}
console.log(`rewrote ${changed} files, moved ${moved}`);
