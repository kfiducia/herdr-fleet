// Fleet: Resume, in place of the Threads view. The Claude Code conversations on this computer and the connected
// ones that no claude is on any more, searchable by what was said too; a pick starts `claude --resume <id>` in the
// conversation's own folder on its computer. Opened by ⌘⇧R and from the sidebar's + menu.
import { v_flex } from "gpui-base";
import { DIALOG, G } from "./ui.js";
import { row } from "./kit.js";
import { dialog } from "./ui-dialog.js";
import { field, TextField } from "./ui-field.js";
import { LIST_PY, SEARCH_MIN, SEARCH_WAIT_MS, DAYS, MOST, keyOfRow, parseSessions, found, wordsFor, wasCut, shortPath, ago, resumeCommand } from "./resume-search.js";

// What the dialog is and how to use it, said in the dialog itself.
export const HOW = `Claude Code conversations on this computer and the connected ones from the last ${DAYS} days, newest first. Type to narrow by title, first message, folder or computer, then by what was said; ↑ ↓ choose; Enter or a click resumes it on its computer, in its own folder, beside the pane you are in when that is the computer shown. Conversations still open are not listed.`;

// The dialog's own state, made once when it opens (a text field is state: never made while drawing).
export class Resume {
  constructor(cx, { exec, home, machines = () => [] }) {
    this.home = home();
    this.rows = null;
    this.error = null;
    this.at = 0;
    this.hits = []; // what the latest search found
    this.turn = 0; // which search is the latest: an older one's answer is dropped, the same words typed again too
    this.missed = []; // computers the latest search could not read, or not to the end
    this.reading = 0;
    this.searching = false;
    this.query = new TextField({ placeholder: "Search conversations" });
    this.query.on("change", (_e, cx) => { this.at = 0; this.searchSoon(cx); cx.notify(); });
    this.query.focus();
    // This computer, then each connected one; a computer that does not answer costs only its own rows.
    this.places = [null, ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name)];
    this.read = async (on, ...words) => {
      const r = await exec("python3", ["-c", LIST_PY, on ? "" : this.home, String(DAYS), String(MOST), ...words], { timeout: words.length ? 30000 : 20000, ...(on ? { on } : {}) });
      if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").at(-1) || `exit ${r.code}`);
      return { rows: parseSessions(r.stdout, on), cut: wasCut(r.stdout) };
    };
    this.reading = this.places.length;
    this.places.forEach((on) => cx.spawn(async (cx) => {
      try {
        const { rows } = await this.read(on);
        this.keepPick(() => { this.rows = [...(this.rows ?? []), ...rows].toSorted((a, b) => b.at - a.at); });
      } catch (e) {
        this.rows ??= [];
        this.error ??= `Can't read ~/.claude/projects${on ? ` on ${on}` : ""}: ${e?.message ?? e}`;
      }
      this.reading -= 1;
      cx.notify();
    }));
  }

  // Rows that come in late never move the one you chose.
  keepPick(change) {
    const chosen = this.at > 0 ? this.shown()[this.at] : null;
    change();
    if (chosen) this.at = Math.max(0, this.shown().findIndex((r) => keyOfRow(r) === keyOfRow(chosen)));
  }

  // What was said is searched once you stop typing; an answer for words you have since changed is dropped.
  searchSoon(cx) {
    const words = this.query.value().trim(), turn = this.turn + 1;
    this.turn = turn;
    this.hits = [];
    this.missed = [];
    this.searching = words.length >= SEARCH_MIN;
    if (!this.searching) return;
    cx.timer.after(SEARCH_WAIT_MS, (cx) => { if (this.turn === turn) cx.spawn((cx) => this.search(words, turn, cx)); });
  }

  async search(words, turn, cx) {
    await Promise.all(this.places.map(async (on) => {
      const ask = wordsFor(on, words);
      const got = ask ? await this.read(on, ask).catch(() => null) : { rows: [], cut: false };
      if (this.turn !== turn) return;
      if (!got || got.cut) this.missed = [...this.missed, `${on ?? "this computer"}${got ? " (older ones)" : ""}`];
      if (got) this.keepPick(() => { this.hits = [...this.hits, ...got.rows]; });
      cx.notify();
    }));
    if (this.turn === turn) { this.searching = false; cx.notify(); }
  }

  shown() { return found(this.rows ?? [], this.query.value(), this.home, this.hits); }

  // Enter, or a click: the dialog goes, and the conversation starts beside you.
  pick(row, { close, run, active }) {
    if (!row) return;
    close();
    const c = resumeCommand(row, active);
    run(c.name, c.args);
  }

  key(e, cx, act) {
    const n = this.shown().length;
    if (e.key === "down") this.at = Math.min(n - 1, this.at + 1);
    else if (e.key === "up") this.at = Math.max(0, this.at - 1);
    else if (e.key === "enter") this.pick(this.shown()[this.at], act);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  draw(c, act, now = Date.now()) {
    const list = this.shown();
    this.at = Math.min(this.at, Math.max(0, list.length - 1));
    const note = this.rows === null || (!list.length && this.reading > 0) ? { text: "Reading conversations…", tone: "muted" }
      : this.error ? { text: this.error, tone: "error" }
      : this.searching ? { text: "Searching what was said…", tone: "muted" }
      : this.missed.length ? { text: `Not searched: ${this.missed.join(", ")}.`, tone: "error" }
      : !list.length ? { text: this.rows.length ? "No conversation matches." : `No conversations in the last ${DAYS} days.`, tone: "dim" } : null;
    const rows = list.map((r, i) => row({
      name: r.title ?? r.prompt ?? r.id, meta: ago(r.at, now), selected: i === this.at,
      detail: [r.machine, shortPath(r.cwd, this.home), r.said ? `“${r.said}”` : null].filter(Boolean),
    })(`resume-${keyOfRow(r)}`, c, { onClick: () => this.pick(r, act) }));
    return dialog("resume-dialog", c, {
      title: "Resume a conversation",
      body: [
        field("resume-search", this.query, c, { lead: "search", spoken: "Search conversations" }),
        // A scroll needs a bound: the dialog body grows to its content, so the list brings its own height.
        v_flex().id("resume-list").mt(G.sm).h(DIALOG.settingsH / 2).overflow_y_scrollbar().children(rows),
      ],
      notes: [{ text: HOW, tone: "dim" }, note].filter(Boolean),
      secondary: "Cancel", onCancel: act.close, onKey: (e, cx) => this.key(e, cx, act),
    });
  }
}
