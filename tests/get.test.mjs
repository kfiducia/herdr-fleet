import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SH = fileURLToPath(new URL("../scripts/get.sh", import.meta.url));
const skip = process.platform === "win32" && "needs POSIX sh";

const script = readFileSync(new URL("../scripts/get.sh", import.meta.url), "utf8");
const signers = readFileSync(new URL("../fleet/mods/fleet-tabs/allowed_signers", import.meta.url), "utf8");

test("get.sh trusts the key the updater trusts", () => {
  const key = script.match(/^KEY='(ssh-ed25519 \S+)'$/m)?.[1];
  assert.ok(key, "get.sh has a KEY line");
  assert.equal(signers.trim(), `fleet-release namespaces="fleet-release" ${key}`);
});

test("get.sh is valid sh and refuses a version that is not one", { skip }, () => {
  execFileSync("sh", ["-n", SH]);
  assert.throws(
    () => execFileSync("sh", [SH], { env: { ...process.env, FLEET_VERSION: "1;rm -rf" }, stdio: "pipe" }),
    (e) => /not a release version/.test(String(e.stderr)),
  );
});
