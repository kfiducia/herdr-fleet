// Fleet: what a reboot or a crash cut off. Each running Claude's terminal says which conversation it is on, with the
// terminal's own pid. Herdr gives a lost terminal a new shell in place and keeps its labels: back at a shell under
// another pid, it was cut off, and it becomes asleep (resume.js), so Wake brings it back. The same pid: you left it.
import { isClaude, isSessionId, RESUME_LABEL, LOST_LABEL } from "./resume.js";

export const RUN_LABEL = "fleet.run";

export function runOf(labels) {
  const [, pid, session] = /^(\d+):(.+)$/.exec(labels?.[RUN_LABEL] ?? "") ?? [];
  return isSessionId(session) ? { pid: Number(pid), session } : null;
}

// The labels to write for a terminal as `hc get` reads it, {} for none, null when it can't be told yet.
// `session`: Claude's own record of the process in front (~/.claude/sessions/<pid>.json).
export function runLabels(record, session = null) {
  const labels = record?.labels ?? {}, front = record?.foreground;
  if (!record?.pid || !front?.pid || record.state !== "live") return null;
  if (isClaude(front.argv)) {
    if (session?.pid !== front.pid || !isSessionId(session.sessionId)) return null;
    const value = `${record.pid}:${session.sessionId}`;
    return {
      ...(labels[RUN_LABEL] === value ? {} : { [RUN_LABEL]: value }),
      // Started again by hand: it is not cut off any more. A mark Sleep is writing has no LOST_LABEL and stays.
      ...(labels[LOST_LABEL] ? { [LOST_LABEL]: "", [RESUME_LABEL]: "" } : {}),
    };
  }
  const run = runOf(labels);
  if (!run) return {};
  if (run.pid === record.pid) return { [RUN_LABEL]: "" };
  // The new shell is still starting, or runs something: asked again later.
  if (front.pid !== record.pid) return null;
  // Put to sleep before the loss: it keeps the mark Sleep gave it.
  return isSessionId(labels[RESUME_LABEL]) ? { [RUN_LABEL]: "" } : { [RUN_LABEL]: "", [RESUME_LABEL]: run.session, [LOST_LABEL]: "1" };
}

// What a look depends on: a new turn, another program, a label written. The same again needs no look.
export const runSignature = (k, thread) => [k.pid, k.foreground?.pid, k.turn, k.status_ms, k.program?.shell, k.labels?.[RUN_LABEL], k.labels?.[LOST_LABEL], thread?.pid].join("|");

// A look that could not tell is tried again after `retry`, then twice as long each time, up to an hour.
const RETRY_MOST_MS = 3_600_000;
export const lookedNext = (last, sig, at, ok) => ({ sig, at, ok, misses: ok ? 0 : (last?.sig === sig ? last.misses ?? 0 : 0) + 1 });
const wait = (last, retry) => Math.min(retry * 2 ** ((last.misses ?? 1) - 1), RETRY_MOST_MS);

// This computer's terminals to look at: a Claude runs there, or one did.
export function runsDue(terms, threads, looked, now, retry) {
  return terms.filter((k) => !String(k.address).includes("/") && (!k.state || k.state === "live")
    && (k.labels?.[RUN_LABEL] || k.labels?.[LOST_LABEL] || threads?.[k.address]?.kind === "claude"))
    .map((k) => ({ address: k.address, sig: runSignature(k, threads?.[k.address]) }))
    .filter(({ address, sig }) => {
      const last = looked.get(address);
      return !last || last.sig !== sig || (!last.ok && now - last.at >= wait(last, retry));
    });
}

export const lostNote = (n) => `${n} ${n === 1 ? "conversation was" : "conversations were"} cut off`;
