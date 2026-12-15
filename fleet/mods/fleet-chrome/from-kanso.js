// Fleet: a Kanso install's shared state, carried over once. Kanso's own keys are left as they were,
// so Kanso still works beside Fleet; a key Fleet already has is never overwritten.
export const KANSO_KEYS = ["pieces", "pieces.migrated", "row", "needs-you", "panels.all", "battery", "sim.tools",
  "registry", "names", "agents.installed", "find", "shipped.bests", "alias.ask", "toasts"];
export const DONE = "fleet.fromKanso";

export function fromKanso(shared, setShared) {
  if (shared(DONE)) return 0;
  const moving = KANSO_KEYS.filter((key) => shared(`kanso.${key}`) != null && shared(`fleet.${key}`) == null);
  for (const key of moving) setShared(`fleet.${key}`, shared(`kanso.${key}`));
  setShared(DONE, Date.now());
  return moving.length;
}
