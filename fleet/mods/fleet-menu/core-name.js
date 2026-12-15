// This computer's herdr-core name, read in the background and handed to `keep`. Fleet chrome learns it at
// every start (a renamed computer is caught); the menu asks as a fallback when it hasn't yet.
import { exec } from "herdr";

export const learnCoreName = (cx, keep) => cx.spawn?.(async () => {
  try {
    const name = JSON.parse((await exec("hc", ["server", "status", "--json"], { timeout: 5000 })).stdout)?.core?.name;
    if (name) keep(name);
  } catch { /* the bare address still reaches a terminal on this computer */ }
});
