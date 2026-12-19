// Shared by the scripts: whether one runs from the command line, and whether it only checks.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Node resolves symlinks in a module's url but not in argv[1], so a script reached through one
// (macOS's /var -> /private/var) would otherwise run nothing and still exit 0.
export const isMain = (url) => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url)); } catch { return false; }
};
export const CHECK = process.argv.includes("--check");
export const ROOT_URL = new URL("../", import.meta.url);
export const REPO_ROOT = fileURLToPath(ROOT_URL);

export function generated(name, text, { from, script }) {
  const target = new URL(name, ROOT_URL);
  const current = (() => { try { return readFileSync(target, "utf8"); } catch { return null; } })();
  if (CHECK) {
    if (current !== text) { console.error(`${name} differs from ${from}: run npm run ${script}`); process.exit(1); }
    console.log(`${name} matches ${from}`);
  } else if (current !== text) {
    writeFileSync(target, text);
    console.log(`wrote ${name}`);
  }
}
