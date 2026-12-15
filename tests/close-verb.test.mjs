import test from "node:test";
import assert from "node:assert/strict";
import { closeVerb } from "../fleet/mods/fleet-spaces/close-verb.js";

test("a sidebar × says when closing its pane takes the tab or the project with it", () => {
  assert.equal(closeVerb(2, 3), "close", "other panes stay");
  assert.equal(closeVerb(3, 1), "close it and its tab", "the tab's last pane");
  assert.equal(closeVerb(1, 1), "close it and its project", "the project's last terminal");
  assert.equal(closeVerb(0, 0), "close it and its project", "unknown counts warn rather than understate");
});
