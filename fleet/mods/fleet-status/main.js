// Derived from the `workspace-status` mod shipped with Herdr (Apache-2.0, https://github.com/herdrdev/herdr-app).
// Modified by 0OZ: no background or top border.
// Modified by José Gutiérrez (minimalistic, 0oz design fork): renamed from oz-status.
// Modified by jlopezlira (Kanso, https://github.com/jlopezlira/herdr-kanso): renamed from mn-status; one quiet line; who is waiting and what they ask (a click goes there, as Cmd+J); low memory from the guard's file; stand-ins that show only while their home is out of sight.
import { View } from "gpui-kit";
import { spaces, agents, terminals, machines, theme, run, props, shared, appHome, home, exec, readTextFile } from "herdr";
import { tokens } from "./ui.js";
import { needsItem, statusItem, tooltip } from "./kit.js";
import { computerItem, paletteDoor, statusBar } from "./status-bar.js";
import { boundChord, hintOf } from "./ui-tooltip.js";
import { afterMount, aliasText, tryOrAsync } from "./pure.js";
import { paths } from "./platform-paths.js";
import { needsOf } from "./needs.js";
import { MEMORY_MS, NEEDS_COMMAND, STATUS_COMMAND, PALETTE_COMMAND, computerOf, computerShown, waitingItem, questionOf, memoryLow, workingItem,
  LIMITS_FILE, LIMITS_MS, LIMITS_FRESH_MS, LIMITS_REMOTE_MS, limitsOf, limitsItem } from "./model.js";
import { pieces, shown, choice, runs } from "./pieces.js";
import { openPieceMenu } from "./piece-lines.js";

const GUARD_NOW = ["data", "fleet-guard", "now.json"];
const SIDEBAR_COLLAPSED = "sidebar.collapsed";
const go = (command) => () => run(command);
// The items on show, each a kit piece with the name its press takes and the command that press runs, if any.
const item = (piece, name = null, command = null, menu = null) => ({ piece: menu ? onMenu(piece, menu) : piece, name, command });
// A right click opens the piece's menu at the pointer.
function onMenu(piece, menu) {
  return (...drawn) => piece(...drawn).on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openPieceMenu(menu); });
}
const pressesOf = (items) => Object.fromEntries(items.filter(({ command }) => command).map(({ name, command }) => [name, go(command)]));

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    if (props()?.side === "left") return;
    // One minute tick for both files (LIMITS_MS is MEMORY_MS).
    const tick = (cx) => { this.readMemory(cx); this.readLimits(cx); };
    afterMount(cx, () => tick(cx));
    cx.timer.every(Math.min(MEMORY_MS, LIMITS_MS), tick);
  }

  // Claude plan limits: this computer's file every minute. Only when it says nothing recent, the
  // other connected computers' too (a plan is one account, whichever computer last heard it).
  readLimits(cx) {
    if (this.limitsReading || choice("status.limits", pieces(shared)) === "hide") return;
    this.limitsReading = true;
    // The flag clears however the read ends: a throw (machines(), a bad file) must not freeze the meter.
    cx.spawn(async (readCx) => {
      try { await this.readLimitsNow(readCx); } finally { this.limitsReading = false; }
    });
  }

  async readLimitsNow(readCx) {
    const files = this.limitFiles?.filter((f) => f.from) ?? [];
    const mine = await tryOrAsync(() => readTextFile(paths.join(home(), ...LIMITS_FILE)));
    const here = [{ from: "", text: mine ?? null }];
    const now = Date.now();
    const fresh = limitsOf(here, now).some((a) => now - a.at < LIMITS_FRESH_MS);
    const ask = !fresh && now - (this.limitsAskedAt ?? 0) > LIMITS_REMOTE_MS;
    if (ask) this.limitsAskedAt = now;
    const names = ask ? (machines() ?? []).filter((m) => m?.name && m.layout !== "unavailable").map((m) => m.name) : [];
    const others = ask ? await Promise.all(names.map(async (on) => {
      const r = await tryOrAsync(() => exec("sh", ["-c", `cat "$HOME/${LIMITS_FILE.join("/")}"`], { on, timeout: 8000 }));
      return { from: on, text: r?.code === 0 ? r.stdout : null };
    })) : files;
    const next = [...here, ...others];
    // Redraw only when what the bar shows changes (the words, or the reading behind the tooltip).
    const shownNow = limitsItem(limitsOf(next, now), now);
    const stamp = shownNow ? JSON.stringify([shownNow.words, shownNow.tone, limitsOf(next, now).map((a) => a.at)]) : "null";
    this.limitFiles = next;
    if (stamp === (this.limitsStamp ?? "null")) return;
    this.limitsStamp = stamp;
    readCx.notify();
  }

  // The guard already writes this file. The bar only reads it.
  readMemory(cx) {
    if (this.reading) return;
    this.reading = true;
    cx.spawn(async (readCx) => {
      const text = await tryOrAsync(() => readTextFile(paths.join(appHome(), ...GUARD_NOW)));
      this.reading = false;
      const next = text ?? null;
      const stamp = JSON.stringify(memoryLow(next));
      if (next === this.memoryText && stamp === this.memoryStamp) return;
      this.memoryText = next;
      this.memoryStamp = stamp;
      readCx.notify();
    });
  }

  render() {
    // Two copies share the row (the strip's minimap sits between): side says which half this one draws.
    const side = props()?.side;
    const left = side !== "right", right = side !== "left";
    const map = pieces(shared);
    const space = left ? spaces().find((s) => s.active) : null;
    const computer = left && choice("status.computer", map) !== "hide"
      ? computerOf(space, machines(), aliasText(shared("fleet.alias"), space?.machine || "")) : null;
    const list = right ? agents() : [];
    const byAgent = new Map(list.map((agent) => [agent.address, agent]));
    const byTerm = new Map((right ? terminals() : []).map((term) => [term.address, term]));
    const rows = right ? (shared("fleet.needs-you")?.rows ?? []) : [];
    const questions = Object.fromEntries(rows.flatMap((row) => {
      const agent = byAgent.get(row?.address);
      return row?.status === "blocked" ? [[row.address, questionOf({
        msg: row.askText || (needsOf(agent, byTerm.get(row.address)?.labels, runs("agents.checks", map)) ?? byTerm.get(row.address)?.report?.msg), title: agent?.title, name: row.name, program: agent?.program,
      })]] : [];
    }));
    const needs = waitingItem(rows, questions);
    const low = right ? memoryLow(this.memoryText) : null;
    const working = workingItem(list);
    const limits = right && shown("status.limits", true, map) ? limitsItem(limitsOf(this.limitFiles ?? [])) : null;
    const lefts = computer && shown("status.computer", computerShown(computer, shared(SIDEBAR_COLLAPSED)), map) ? [item(computerItem(computer), "Refresh", computer.command,
      { id: "status.computer", title: computer.name, actions: computer.command ? [{ icon: "refresh-cw", label: "Refresh", command: computer.command }] : [] })] : [];
    const rights = [
      needs && item(needsItem({ name: needs.name, question: needs.question ?? "", more: needs.more, tip: needs.tooltip }), "blocked", needs.command,
        { title: "Needs you", actions: [{ label: `Go to ${needs.name}`, hint: hintOf(NEEDS_COMMAND), mark: "blocked", command: needs.command }] }),
      low && item(statusItem({ text: low.words, tone: low.tone, tip: low.tooltip }), low.words, low.command,
        { title: "Memory low", actions: [{ icon: "memory-stick", label: "Open Memory", command: low.command }] }),
      limits && item(statusItem({ text: limits.words, tone: limits.tone, tip: limits.tooltip }), "limits", null,
        { id: "status.limits", title: "Claude plan limits" }),
      right && shown("status.agents", working.count > 0, map) && item(statusItem({ mark: working.mark, text: working.words, tip: working.tooltip }), working.mark, working.command,
        { id: "status.agents", title: "Agents at work", actions: [{ label: "Show them", hint: hintOf(STATUS_COMMAND), mark: working.mark, command: working.command }] }),
      right && shown("status.palette", true, map) && item(paletteDoor({ tip: tooltip({ label: "Command palette", chord: boundChord(PALETTE_COMMAND) }) }), "command", PALETTE_COMMAND,
        { id: "status.palette", title: "Command palette key" }),
    ].filter(Boolean);
    return statusBar({ left: lefts.map(({ piece }) => piece), right: rights.map(({ piece }) => piece) })("status", tokens(theme()), { presses: pressesOf([...lefts, ...rights]) });
  }
}
