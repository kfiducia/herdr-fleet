import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { lands, refuses, small, started, test, windowsOnly } from "./update-harness.mjs";

const refusing = async (t, reasons) => {
  const { f, cx } = await started(t);
  await writeFile(join(f.root, "refusals"), `${reasons.join("\n")}\n`);
  return { f, cx, asked: async () => (await f.checks()).filter((name) => name === "fleet-tabs").length };
};
test("A mod Herdr cut off on a busy computer is checked again, and the update goes in", async (t) => {
  const { f, cx, asked } = await refusing(t, ["interrupted", "interrupted"]);
  await lands(f, cx);
  assert.equal(await asked(), 3);
});

test("A mod Herdr cuts off every time is refused after five checks, in words that say what to do", async (t) => {
  const s = await refusing(t, Array(9).fill("interrupted"));
  await refuses(s, /^fleet-tabs took too long to load, so nothing changed; try again when this computer is less busy$/);
  assert.equal(await s.asked(), 5);
});

test("A mod that does not load is refused at once with Herdr's reason, not its closing line", async (t) => {
  const s = await refusing(t, ["unexpected token in expression: '}'"]);
  await refuses(s, /^fleet-tabs does not load on this Herdr: unexpected token in expression: '}'$/);
  assert.equal(await s.asked(), 1);
});

windowsOnly("Windows PowerShell 5.1, with no newer one installed, reads Herdr's reason the same way", async (t) => {
  const s = await small(t);
  const PATH = process.env.PATH.split(delimiter).filter((dir) => !existsSync(join(dir, "pwsh.exe"))).join(delimiter);
  const run = async (name, reasons) => {
    await writeFile(join(s.root, "refusals"), `${reasons.join("\n")}\n`);
    return s.run(await s.fresh(name), 0, { env: { PATH, Path: PATH } });
  };
  assert.equal(await run("cut-off", ["interrupted", "interrupted"]), "ok");
  assert.equal(await run("broken", ["unexpected token"]), "failed: fleet-tabs does not load on this Herdr: unexpected token");
});
