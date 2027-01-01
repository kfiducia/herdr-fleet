import test from "node:test";
import assert from "node:assert/strict";
import { load, repoText } from "./helpers.mjs";
import { outsideKit } from "./mod-sources.mjs";
import { SHARED } from "../scripts/sync-share.mjs";

const BINDINGS = [
  { section: "app", keys: "cmd-shift-p", action: "app.palette" },
  { section: "layout:fleet", keys: "ctrl-alt-s", action: "fleet-spaces.view-agents" },
  { section: "layout:fleet", keys: "cmd-shift--", action: "fleet-strip.fewer" },
];
const host = (platform) => ({ window: () => ({ platform }), keys: () => BINDINGS });
const kit = async (platform = "macos") => ({
  ...await load("fleet-panel/kit.js", ["tooltip"], host(platform)),
  ...await load("fleet-panel/ui-tooltip.js", ["boundChord"], host(platform)),
});

const STATES = {
  "the label alone": [{ label: "More" }, "More"],
  "with its detail": [{ label: "Adding up", detail: "14 repositories to go" }, "Adding up · 14 repositories to go"],
  "with its chord": [{ label: "Command palette", chord: "cmd-shift-p" }, "Command palette ⇧⌘P"],
  "with chord and detail": [{ label: "2 per view", chord: "cmd-shift-0", detail: "click to even out" }, "2 per view ⇧⌘0 · click to even out"],
};

for (const [state, [props, words]] of Object.entries(STATES)) {
  test(`Tooltip, ${state}: the app writes its words`, async () => {
    const { tooltip } = await kit();
    assert.equal(tooltip(props), words);
  });
}

test("A long tooltip breaks between words at the tooltip measure and keeps every word", async () => {
  const { tooltip } = await kit();
  const { TIP_MEASURE } = await load("fleet-panel/ui.js", ["TIP_MEASURE"], host("macos"));
  const label = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
  const lines = tooltip({ label }).split("\n");
  assert.ok(lines.length > 1);
  assert.ok(lines.every((line) => line.length <= TIP_MEASURE));
  assert.equal(lines.join(" "), label);
  assert.equal(tooltip({ label: "First line\nsecond line" }), "First line\nsecond line");
});

test("A tooltip's chord is written as this computer writes it", async () => {
  assert.equal((await kit("windows")).tooltip({ label: "Command palette", chord: "cmd-shift-p" }), "Command palette Shift+Win+P");
  assert.equal((await kit("linux")).tooltip({ label: "Agents", chord: "ctrl-alt-s" }), "Agents Ctrl+Alt+S");
});

test("The chord comes from the key table, and an action with no key shows none", async () => {
  const { tooltip, boundChord } = await kit();
  assert.equal(boundChord("app.palette"), "cmd-shift-p");
  assert.equal(boundChord("fleet-spaces.view-threads"), "");
  assert.equal(tooltip({ label: "Agents", chord: boundChord("fleet-spaces.view-agents") }), "Agents ⌃⌥S");
  assert.equal(tooltip({ label: "Threads", chord: boundChord("fleet-spaces.view-threads") }), "Threads");
});

test("The tooltip takes label, detail and chord, and throws on anything else", async () => {
  const { tooltip } = await kit();
  assert.throws(() => tooltip({ label: "More", key: "⌘K" }), /label, detail and chord, not key/);
  assert.throws(() => tooltip({ text: "More" }), /not text/);
});

// Every mod source but the kit (kit.js and its ui-*.js drawing files, which pass on the words a caller made).
const sources = outsideKit;

test("Outside the kit, every .tooltip( takes the kit's tooltip, never a string written at the call", () => {
  const loose = sources().flatMap((file) => [...repoText(file).matchAll(/\.tooltip\((?!tooltip\()/g)].map((m) => `${file}: ${repoText(file).slice(m.index, m.index + 60)}`));
  assert.deepEqual(loose, []);
});

test("No tooltip writes a chord by hand: the old hand-written tips and the view switch's own key table are gone", () => {
  for (const [file, gone] of [
    ["fleet/mods/fleet-status/model.js", ["paletteTip", "⌘⇧P", "Ctrl+Shift+P"]],
    ["fleet/mods/fleet-status/main.js", ["paletteTip"]],
    ["fleet/mods/fleet-tabs/main.js", ["⌥⌘T", "⌘⇧/", "⌃⇧,", "Ctrl+Shift+"]],
    ["fleet/mods/fleet-spaces/sidebar-rows.js", ["VIEW_CHORDS", "viewChord"]],
    ["fleet/mods/fleet-spaces/main.js", ["viewChord", "glyphs("]],
  ]) for (const text of gone) assert.equal(repoText(file).includes(text), false, `${file} still has ${text}`);
  const glyph = /["'`][^"'`\n]*[⌘⌥⇧⌃][^"'`\n]*["'`]/;
  const tipLines = sources().flatMap((file) => repoText(file).split("\n").filter((line) => /\.tooltip\(|\btip\s*[:=]/.test(line) && glyph.test(line)).map((line) => `${file}: ${line.trim()}`));
  assert.deepEqual(tipLines, []);
});

test("The view switch, the palette, the tab bar's tools and the strip's stepper read their chords from the key table", () => {
  const uses = {
    "fleet/mods/fleet-spaces/main.js": ["boundChord(`fleet-spaces.view-${key}`, bindings)"],
    "fleet/mods/fleet-status/main.js": ["boundChord(PALETTE_COMMAND)"],
    "fleet/mods/fleet-tabs/main.js": ['boundChord("fleet-strip.arrange", bindings)', 'boundChord("mod.open:fleet-help", bindings)'],
    "fleet/mods/fleet-strip/main.js": ['boundChord("fleet-strip.fewer")', 'boundChord("fleet-strip.more")', 'boundChord("fleet-strip.fit")'],
    "fleet/mods/fleet-spaces/needs-you-view.js": ["boundChord(NEXT_NEEDS)"],
  };
  for (const [file, calls] of Object.entries(uses)) for (const call of calls) assert.ok(repoText(file).includes(call), `${file} calls ${call}`);
  const bound = new Set(Object.values(JSON.parse(repoText("fleet/keys.json"))).flatMap((section) => Object.values(section)));
  for (const action of ["fleet-strip.arrange", "mod.open:fleet-help", "fleet-tabs.settings", "fleet-strip.fewer", "fleet-strip.more", "fleet-strip.fit", "fleet-spaces.needs-you.next", "fleet-spaces.view-spaces", "fleet-spaces.view-agents", "fleet-spaces.view-threads"]) {
    assert.ok(bound.has(action), `keys.json binds ${action}`);
  }
});

test("Every copy of ui-tooltip.js is its source", () => {
  const entry = SHARED.find(({ source }) => source === "fleet/mods/fleet-panel/ui-tooltip.js");
  assert.ok(entry?.copies.length, "ui-tooltip.js is shared");
  for (const copy of entry.copies) assert.equal(repoText(copy), repoText(entry.source), copy);
});
