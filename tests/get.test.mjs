import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../scripts/get.sh", import.meta.url), "utf8");
const signers = readFileSync(new URL("../fleet/mods/fleet-tabs/allowed_signers", import.meta.url), "utf8");

test("get.sh trusts the key the updater trusts", () => {
  const key = script.match(/^KEY='(ssh-ed25519 \S+)'$/m)?.[1];
  assert.ok(key, "get.sh has a KEY line");
  assert.equal(signers.trim(), `fleet-release namespaces="fleet-release" ${key}`);
});

test("get.sh is valid sh and refuses a version that is not one", () => {
  execFileSync("sh", ["-n", new URL("../scripts/get.sh", import.meta.url).pathname]);
  assert.throws(
    () => execFileSync("sh", [new URL("../scripts/get.sh", import.meta.url).pathname], { env: { ...process.env, FLEET_VERSION: "1;rm -rf" }, stdio: "pipe" }),
    (e) => /not a release version/.test(String(e.stderr)),
  );
});
