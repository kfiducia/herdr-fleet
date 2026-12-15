import test from "node:test";
import assert from "node:assert/strict";
import { machinesToCheck, answered, quietAfter, isQuiet, QUIET_MISSES } from "../fleet/mods/fleet-spaces/machines.js";

test("a computer hc calls connected but with no projects in gets a direct check; one with projects, unreachable, or still loading does not", () => {
  const live = [
    { name: "sixteen", state: "connected" },
    { name: "studio", state: "connected" },
    { name: "twenty7", state: "unreachable" },
    { name: "fresh", state: "connected" },
    { name: "", state: "connected" },
  ];
  const sp = [{ id: "s1", machine: "studio" }, { id: "s2", machine: null }];
  const layouts = [{ name: "sixteen", layout: "ready" }, { name: "fresh", layout: "loading" }];
  assert.deepEqual(machinesToCheck(live, sp, layouts), ["sixteen"]);
  assert.deepEqual(machinesToCheck(live, sp), ["sixteen", "fresh"], "without layouts, nothing is skipped as loading");
  assert.deepEqual(machinesToCheck(null, null), []);
});

test("any reply counts as an answer, even a failing one; only no reply at all is a miss", () => {
  assert.equal(answered({ code: 0, stdout: "" }), true);
  assert.equal(answered({ code: 127, stderr: "'true' is not recognized" }), true, "a Windows computer without `true` is still there");
  assert.equal(answered(null), false);
  assert.equal(answered(undefined), false);
});

test("two misses in a row make a computer quiet; an answer, or not being checked, starts it over", () => {
  assert.equal(QUIET_MISSES, 2);
  const one = quietAfter({}, [["sixteen", false], ["studio", true]]);
  assert.deepEqual(one, { sixteen: 1 });
  assert.equal(isQuiet(one, "sixteen"), false, "one slow reply never flips it");
  const two = quietAfter(one, [["sixteen", false]]);
  assert.equal(isQuiet(two, "sixteen"), true);
  assert.deepEqual(quietAfter(two, [["sixteen", true]]), {}, "an answer clears it");
  assert.deepEqual(quietAfter(two, []), {}, "not checked this round (its projects came in) clears it");
  assert.equal(isQuiet(undefined, "sixteen"), false);
});
