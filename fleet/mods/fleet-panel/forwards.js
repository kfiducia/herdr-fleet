// A server on another computer, opened here: an ssh tunnel from this computer's 127.0.0.1 to its localhost.
// Each forward is a Herdr terminal on this computer running `ssh -N -L`, labelled fleet.forward=<computer>:<there>:<here>:
// Herdr keeps it running and lists it (no process of ours to watch), killing it ends the forward,
// and --rm drops it when ssh ends by itself. It binds 127.0.0.1 only: nothing beyond this computer reaches it.
import { tryOr } from "./pure.js";

export const FORWARD_LABEL = "fleet.forward";
const MACHINE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const HOST = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const USER = /^[A-Za-z0-9._-]+$/;
const port = (n) => (Number.isInteger(n) && n > 0 && n < 65536 ? n : null);

// A terminal's forward, or null: only this computer's live ones (another computer's label is not ours to act on).
export function forwardOf(t) {
  const label = t?.labels?.[FORWARD_LABEL];
  if (!label || String(t.address).includes("/") || (t.state && t.state !== "live")) return null;
  const m = /^([^:]+):(\d+):(\d+)$/.exec(String(label));
  const machine = m?.[1], remote = port(Number(m?.[2])), local = port(Number(m?.[3]));
  return m && MACHINE.test(machine) && remote && local ? { address: t.address, machine, remote, local } : null;
}

export const forwardsOf = (terms) => (terms ?? []).map(forwardOf).filter(Boolean);

// The forward of `machine`'s `remote` port, if one runs.
export const forwardFor = (forwards, machine, remote) => forwards.find((f) => f.machine === machine && f.remote === remote) ?? null;

// A port free here: the same number first, then the next ones up. Below 1024, from 8000 + it (a system port is often taken).
export function freePort(want, busy) {
  const start = want < 1024 ? 8000 + want : want;
  return Array.from({ length: Math.max(0, Math.min(100, 65536 - start)) }, (_, i) => start + i).find((p) => !busy.has(p)) ?? null;
}

// How ssh reaches `name`: `hc machine ls`'s target for it ("host", "user@host", "ssh://user@host:22"), as [destination, port] or null.
export function sshTarget(listed, name) {
  const rows = tryOr(() => JSON.parse(String(listed ?? "")).machines) ?? [];
  const raw = String((Array.isArray(rows) ? rows : []).find((m) => m?.name === name)?.target ?? name ?? "").trim().replace(/^ssh:\/\//, "");
  const m = /^(?:([^@/:]+)@)?([^@/:]+)(?::(\d+))?$/.exec(raw);
  if (!m || (m[1] && !USER.test(m[1])) || !HOST.test(m[2])) return null;
  return [m[1] ? `${m[1]}@${m[2]}` : m[2], m[3] ? port(Number(m[3])) : null];
}

export const forwardName = (machine, remote) => `fwd-${machine.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${remote}`.slice(0, 32);

// `hc run` for one forward, or null when something in it is not what it should be.
// Its own connection (no ControlMaster): a forward riding a shared master would outlive this ssh.
export function forwardArgs(machine, target, remote, local) {
  if (!MACHINE.test(machine ?? "") || !target || !port(remote) || !port(local)) return null;
  const [dest, sshPort] = target;
  return ["run", "--bg", "--no-parent", "--rm", "--name", forwardName(machine, remote),
    "--label", `${FORWARD_LABEL}=${machine}:${remote}:${local}`, "--",
    "ssh", "-N", "-o", "BatchMode=yes", "-o", "ControlMaster=no", "-o", "ControlPath=none",
    "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4",
    ...(sshPort ? ["-p", String(sshPort)] : []),
    "-L", `127.0.0.1:${local}:localhost:${remote}`, "--", dest];
}

// `machine`'s forwards whose port no longer listens there (`heard`: every listening port of a fresh read, unfiltered).
export const goneForwards = (forwards, machine, heard) => forwards.filter((f) => f.machine === machine && !heard.includes(f.remote));

// Forwards to a computer Herdr no longer lists (`names`).
export const strayForwards = (forwards, names) => forwards.filter((f) => !names.includes(f.machine));

// The computer's own address for a server that listens beyond its localhost (ssh's destination without its user), or null.
export const directUrl = (target, remote) => (target && port(remote) ? `http://${target[0].replace(/^[^@]*@/, "")}:${remote}` : null);
