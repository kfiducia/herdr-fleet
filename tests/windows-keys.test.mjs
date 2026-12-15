import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shippedKeymap } from "../fleet/mods/fleet-panel/platform-keymap.js";

const read = (file) => readFileSync(new URL(`../fleet/${file}`, import.meta.url), "utf8");

test("Only Windows selects the Windows shipped keymap", () => {
  assert.equal(shippedKeymap("macos"), "fleet/keys.json");
  assert.equal(shippedKeymap("windows"), "fleet/keys.windows.json");
});

test("Windows keys cover exactly the shipped actions without Command, AltGr or plain Ctrl letters", () => {
  const source = read("keys.windows.json"), windows = JSON.parse(source), mac = JSON.parse(read("keys.json"));
  assert.deepEqual(Object.keys(windows), Object.keys(mac));
  for (const [section, bindings] of Object.entries(windows)) {
    assert.deepEqual([...new Set(Object.values(bindings))].sort(), [...new Set(Object.values(mac[section]))].sort(), section);
    for (const chord of Object.keys(bindings)) {
      const parts = chord.split("-");
      assert.ok(!parts.includes("cmd"), chord);
      assert.ok(!(parts.includes("ctrl") && parts.includes("alt")), chord);
      assert.ok(chord === "ctrl-s" || !/^ctrl-[a-z]$/.test(chord), chord);
    }
  }
  const sections = source.matchAll(/"([^"\n]+)": \{([^}]+)\}/g);
  for (const [, section, body] of sections) {
    const chords = [...body.matchAll(/"([^"\n]+)":/g)].map((m) => m[1]);
    assert.equal(new Set(chords).size, chords.length, `${section}: duplicate chord`);
  }
  assert.equal(windows["layout:fleet"]["ctrl-shift-/"], "mod.open:fleet-help");
  assert.equal(windows["layout:fleet"]["ctrl-shift-?"], "mod.open:fleet-help");
});
