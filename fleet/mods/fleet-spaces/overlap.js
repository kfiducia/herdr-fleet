// Fleet: two worktrees of one repository changing the same file, said before their pull requests conflict.
// Read from the worktrees, not from where an agent sits: one in ~ working in ~/github/x.worktrees/y counts too.
export const OVERLAP = "fleet.overlap";
export const OVERLAP_MS = 5 * 60_000;
// A worktree nobody committed in or wrote to for this long is not at work.
export const OVERLAP_IDLE_MIN = 24 * 60;

// $1 home, $2 idle minutes. Repositories one or two folders under home; never a folder macOS asks permission for, not
// even to list it. Writes nothing: no fetch, no index refresh, no objects.
// Prints `C <worktree> <commit>` for each commit not in the default branch, and `W <repo> <worktree> <branch> <content> <file>`
// for each file a worktree at work changed and the default branch does not have that way.
export const OVERLAP_FILES = 500;
export const OVERLAP_SH = String.raw`
home=$1; idle=$2; most=$3
export GIT_OPTIONAL_LOCKS=0 LC_ALL=C
private() {
  case "$1/" in "$home"/Desktop/*|"$home"/Documents/*|"$home"/Downloads/*|"$home"/Library/*|"$home"/Pictures/*|"$home"/Movies/*|"$home"/Music/*|"$home"/Public/*|"$home"/Applications/*|/Volumes/*) return 0 ;; esac
  return 1
}
for top in "$home"/*; do
  private "$top" && continue
  for g in "$top"/.git/worktrees "$top"/*/.git/worktrees; do
    [ -d "$g" ] || continue
    repo=$(dirname "$(dirname "$g")")
    base=
    for b in "$(git -C "$repo" symbolic-ref -q --short refs/remotes/origin/HEAD 2>/dev/null)" origin/main origin/master main master; do
      [ -n "$b" ] && git -C "$repo" rev-parse -q --verify "$b^{commit}" >/dev/null 2>&1 && { base=$b; break; }
    done
    [ -n "$base" ] || continue
    git -C "$repo" worktree list --porcelain | sed -n 's/^worktree //p' | while IFS= read -r w; do
      private "$w" && continue
      cd "$w" 2>/dev/null || continue
      from=$(git merge-base "$base" HEAD 2>/dev/null) || continue
      new=$(git -c core.quotePath=false ls-files --others --exclude-standard 2>/dev/null)
      mine=$(git -c core.quotePath=false diff --name-only --no-renames "$from" -- 2>/dev/null | sort)
      # What the default branch already has the same way (squash merged, say) is not pending.
      left=$(git -c core.quotePath=false diff --name-only --no-renames "$base" -- 2>/dev/null | sort)
      files=$( { comm -12 <(printf '%s\n' "$mine") <(printf '%s\n' "$left"); printf '%s\n' "$new"; } | sed '/^$/d' | head -n "$most")
      [ -n "$files" ] || continue
      there=$(printf '%s\n' "$files" | while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done)
      live=$(find "$(git rev-parse --absolute-git-dir)/logs/HEAD" -mmin -"$idle" 2>/dev/null)
      if [ -z "$live" ] && [ -n "$there" ]; then
        live=$(printf '%s\n' "$there" | sed 's|^|./|' | tr '\n' '\0' | xargs -0 sh -c 'i=$1; shift; find "$@" -prune -mmin -"$i"' sh "$idle" 2>/dev/null | head -n 1)
      fi
      [ -n "$live" ] || continue
      branch=$(git symbolic-ref -q --short HEAD || echo detached)
      git rev-list --max-count=200 "$from..HEAD" | while IFS= read -r c; do printf 'C\t%s\t%s\n' "$w" "$c"; done
      [ -z "$there" ] || paste <(printf '%s\n' "$there" | git hash-object --stdin-paths 2>/dev/null) <(printf '%s\n' "$there") | while IFS= read -r line; do printf 'W\t%s\t%s\t%s\t%s\n' "$repo" "$w" "$branch" "$line"; done
      printf '%s\n' "$files" | while IFS= read -r f; do [ -f "$f" ] || printf 'W\t%s\t%s\t%s\tdeleted\t%s\n' "$repo" "$w" "$branch" "$f"; done
    done
  done
done
exit 0`;

// Files every branch touches, and git or a tool sorts out: not worth a warning.
const NOISE = /(^|\/)(CHANGELOG(\.md)?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|[^/]*\.lock|go\.sum|\.DS_Store)$/i;

export function parseChanges(out) {
  const lines = String(out ?? "").split("\n").map((line) => line.split("\t"));
  const commits = Map.groupBy(lines.filter(([kind, , commit]) => kind === "C" && commit), ([, path]) => path);
  return lines.filter(([kind, , , , , file]) => kind === "W" && file)
    .map(([, repo, path, branch, content, ...file]) => ({ repo, path, branch, content, file: file.join("\t"), commits: (commits.get(path) ?? []).map(([, , commit]) => commit) }));
}

// A stack shares commits the default branch does not have, also once its parent has moved on. Two branches on one
// unmerged parent count as one too: a missed pair there costs less than a warning for every stack.
const stacked = (a, b) => (a.commits ?? []).some((c) => b.commits?.includes(c));
// The same file the same way (a cherry-pick, each worktree's copy of a local setting) can't conflict.
const clash = (a, b) => (a.content ?? a.path) !== (b.content ?? b.path) && !stacked(a, b);

// `ignored`: file names, or paths in their repository, not to warn about (shared fleet.overlap.ignore).
export function overlaps(changes, ignored = []) {
  const skip = new Set(Array.isArray(ignored) ? ignored : []);
  const kept = changes.filter((x) => !NOISE.test(x.file) && !skip.has(x.file) && !skip.has(x.file.split("/").at(-1)));
  const pairs = [...Map.groupBy(kept, (x) => `${x.repo}\n${x.file}`).values()].flatMap((same) => {
    const list = same.toSorted((a, b) => a.path.localeCompare(b.path));
    return list.flatMap((a, i) => list.slice(i + 1).filter((b) => clash(a, b)).map((b) => ({ key: `${a.path}\n${b.path}`, repo: a.repo, a, b, file: a.file })));
  });
  return [...Map.groupBy(pairs, (p) => p.key)].map(([key, list]) => ({
    key, repo: list[0].repo, a: { path: list[0].a.path, branch: list[0].a.branch }, b: { path: list[0].b.path, branch: list[0].b.branch },
    files: list.map((p) => p.file).toSorted(),
  })).toSorted((x, y) => y.files.length - x.files.length || x.key.localeCompare(y.key));
}

// Said once per pair while it lasts: one more file in a pair already said is not news.
export const newOverlaps = (now, before) => {
  const known = new Set((before ?? []).map((p) => p.key));
  return now.filter((p) => !known.has(p.key));
};

const base = (path) => String(path).split("/").filter(Boolean).at(-1) ?? "";
export const overlapTitle = (p) => `${base(p.repo)}: two branches change ${p.files.length === 1 ? base(p.files[0]) : `${p.files.length} of the same files`}`;
export const overlapBody = (p) => `${p.a.branch} and ${p.b.branch}`;
