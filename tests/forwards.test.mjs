// Forwards from another computer's server to this computer's localhost: only what is safe to hand ssh gets through.
import test from "node:test";
import assert from "node:assert/strict";
import { load, clone } from "./helpers.mjs";

const fwd = () => load("fleet-panel/forwards.js", ["forwardOf", "forwardsOf", "forwardFor", "freePort", "sshTarget", "forwardArgs", "forwardName", "goneForwards", "strayForwards", "directUrl"]);
const listed = (target) => JSON.stringify({ machines: [{ name: "light", target }] });

test("a forward is this computer's live terminal with a well-formed label; another computer's or a malformed one is not", async () => {
  const { forwardOf, forwardsOf } = await fwd();
  assert.deepEqual(clone(forwardOf({ address: "t9", state: "live", labels: { "fleet.forward": "light:5173:5174" } })), { address: "t9", machine: "light", remote: 5173, local: 5174 });
  assert.equal(forwardOf({ address: "light/t9", state: "live", labels: { "fleet.forward": "light:5173:5173" } }), null, "a label on another computer is not ours");
  assert.equal(forwardOf({ address: "t9", state: "dead", labels: { "fleet.forward": "light:5173:5173" } }), null);
  for (const bad of ["light:0:1", "light:5173:70000", "-oProxy=x:1:1", "light:a:1", "light:5173", ""]) {
    assert.equal(forwardOf({ address: "t9", labels: { "fleet.forward": bad } }), null, bad);
  }
  assert.equal(forwardsOf([{ address: "t1", labels: {} }, null, { address: "t2", labels: { "fleet.forward": "x:1:2" } }]).length, 1);
});

test("the same port number here when free, the next one up when not, and a system port goes to 8000 and up", async () => {
  const { freePort } = await fwd();
  assert.equal(freePort(5173, new Set()), 5173);
  assert.equal(freePort(5173, new Set([5173, 5174])), 5175);
  assert.equal(freePort(80, new Set()), 8080);
  assert.equal(freePort(65535, new Set([65535])), null);
});

test("ssh reaches the computer as Herdr does; a target that could be read as an option or a second host is refused", async () => {
  const { sshTarget } = await fwd();
  assert.deepEqual(clone(sshTarget(listed("jj@light.local"), "light")), ["jj@light.local", null]);
  assert.deepEqual(clone(sshTarget(listed("ssh://jj@light.local:2222"), "light")), ["jj@light.local", 2222]);
  assert.deepEqual(clone(sshTarget(listed("sixteen"), "light")), ["sixteen", null]);
  assert.deepEqual(clone(sshTarget(null, "light")), ["light", null], "unlisted: its own name, as an ssh alias");
  for (const bad of ["-oProxyCommand=x", "jj@-x", "a b", "jj@light;rm", "x@y@z", "light/../x"]) assert.equal(sshTarget(listed(bad), "light"), null, bad);
});

test("the hc run for a forward: its own connection, loopback only, the destination after --", async () => {
  const { forwardArgs } = await fwd();
  const args = clone(forwardArgs("light", ["jj@light.local", 2222], 3000, 3001));
  assert.deepEqual(args.slice(-6), ["-p", "2222", "-L", "127.0.0.1:3001:localhost:3000", "--", "jj@light.local"]);
  assert.ok(args.includes("ControlMaster=no") && args.includes("ControlPath=none"));
  assert.ok(args.includes("fleet.forward=light:3000:3001"));
  assert.equal(forwardArgs("light", null, 3000, 3001), null);
  assert.equal(forwardArgs("-x", ["h", null], 3000, 3001), null);
  assert.equal(forwardArgs("light", ["h", null], 3000, null), null);
});

test("names fit Herdr's 32 characters of a-z 0-9 - _, and a forward is gone only when no listed server has its port", async () => {
  const { forwardName, goneForwards } = await fwd();
  assert.match(forwardName("Mac.Studio_2", 5173), /^[a-z0-9_-]{1,32}$/);
  assert.ok(forwardName("a".repeat(60), 5173).length <= 32);
  const forwards = [{ machine: "light", remote: 5173 }, { machine: "light", remote: 8080 }, { machine: "dark", remote: 5173 }];
  assert.deepEqual(clone(goneForwards(forwards, "light", [5173, 5174])), [{ machine: "light", remote: 8080 }]);
});

test("forwards to a computer no longer listed are strays; the direct fallback is the computer's host without its user", async () => {
  const { strayForwards, directUrl } = await fwd();
  assert.deepEqual(clone(strayForwards([{ machine: "light" }, { machine: "gone" }], ["light"])), [{ machine: "gone" }]);
  assert.equal(directUrl(["jj@light.local", 2222], 5173), "http://light.local:5173");
  assert.equal(directUrl(["sixteen", null], 3000), "http://sixteen:3000");
  assert.equal(directUrl(null, 3000), null);
});
