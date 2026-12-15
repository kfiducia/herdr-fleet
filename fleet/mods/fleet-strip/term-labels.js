// Fleet's per-terminal words: the labels that park an agent, and a title without the mark a program puts first.
// Shared: the sidebar and the board read them the same way.
// Values: settled "<ms>:<turn>", snooze "<ms>".
export const SETTLED_LABEL = "fleet.settled";
export const SNOOZE_LABEL = "fleet.snooze";
// A request to park, from `/park` (herdr-park) in the session itself: "<ms>". The sidebar parks it once that turn ends,
// so the turn that asked doesn't count as the agent working again.
export const PARK_LABEL = "fleet.park";

// Parked now: settled and not back (working, waiting on you, or a turn since), or snoozed and not waiting on you.
// One rule for the sidebar, the board and the pane header, so they never disagree.
export function parkedNow(labels, status, turn, now) {
  const until = Number(labels?.[SNOOZE_LABEL]) || 0;
  if (until > now && status !== "blocked") return true;
  const [at, was] = String(labels?.[SETTLED_LABEL] ?? "").split(":").map(Number);
  if (!at) return false;
  return !(status === "working" || status === "blocked" || (turn ?? 0) > (was || 0));
}
// Fleet: session-close found nothing left (`herdr-park --closable`): "<ms>", set with the park request. While it stays
// parked (or the request waits for its turn to end), its line says so instead of its last message.
export const CLOSABLE_LABEL = "fleet.closable";
export const CLOSABLE_TEXT = "This session is safe to close";
export function closableNow(labels, status, turn, now) {
  if (!labels?.[CLOSABLE_LABEL]) return false;
  if (labels[PARK_LABEL]) return status !== "working" && status !== "blocked";
  return parkedNow(labels, status, turn, now);
}
// A title without the spinner or mark a program puts in front, nor padding.
export const cleanTitle = (t) => String(t ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
