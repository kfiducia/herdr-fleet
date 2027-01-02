import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { installed, staged, started, test, tree, version } from "./update-harness.mjs";

const refusing = async (t, reasons) => {
  const { f, cx } = await started(t);
  await writeFile(join(f.root, "refusals"), `${reasons.join("\n")}\n`);
  return { f, cx, asked: async () => (await f.checks()).filter((name) => name === "fleet-tabs").length };
};
const refused = async ({ f, cx }, error) => {
  const before = await tree(f.home);
  await f.updater.install(cx);
  assert.match(f.updater.error ?? "", error);
  assert.equal(await version(f.home), "1.0.0");
  assert.deepEqual(await tree(f.home), before, "nothing installed changed");
  assert.deepEqual(await staged(f.home), []);
};

test("A mod Herdr cut off on a busy computer is checked again, and the update goes in", async (t) => {
  const { f, cx, asked } = await refusing(t, ["interrupted", "interrupted"]);
  await installed(f, cx);
  assert.equal(await version(f.home), "1.1.0");
  assert.equal(await asked(), 3);
});

test("A mod Herdr cuts off every time is refused after five checks, in words that say what to do", async (t) => {
  const s = await refusing(t, Array(9).fill("interrupted"));
  await refused(s, /^fleet-tabs took too long to load, so nothing changed; try again when this computer is less busy$/);
  assert.equal(await s.asked(), 5);
});

test("A mod that does not load is refused at once with Herdr's reason, not its closing line", async (t) => {
  const s = await refusing(t, ["unexpected token in expression: '}'"]);
  await refused(s, /^fleet-tabs does not load on this Herdr: unexpected token in expression: '}'$/);
  assert.equal(await s.asked(), 1);
});
