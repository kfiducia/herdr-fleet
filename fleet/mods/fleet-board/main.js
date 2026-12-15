// Fleet's board: beside the work, the sessions working or waiting on you, waiting first, each with what its screen says.
// Three ways to look at it (⌘⌥V): Cards, List, One at a time. ⌃⌘1–9 goes to that row; ⌘⌥B shows or hides the board.
// A card is pressed whole to go to its session. A choice Claude waits on (a permission, a question) shows its answers
// as buttons that answer it in place; Hyper-Enter gives the front card its default answer once it has been on screen a moment.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, panes, run, theme, shared, setShared, hc, nextCommand, window as appWindow } from "herdr";
import { G, T, R, tokens } from "./ui.js";
import { button, card, code, emptyState, mark, tooltip } from "./kit.js";
import { boundChord, hintOf } from "./ui-tooltip.js";
import { sessionRow } from "./session-row.js";
import { section } from "./section.js";
import { readCommands } from "./pure.js";
import { ASK_KINDS, blockedKind, withAsks } from "./ask.js";
import { MODE_LABEL, SETTLED_LABEL, SNOOZE_LABEL, age, boardRows, candidates, choices, excerpt, grouped, isClaudeScreen, machineOf, nextMode, seen, sentence, settled, unlisted, unreadWaiting, withScreenState } from "./board-model.js";

const MODE_KEY = "fleet.board.mode";
const TICK_MS = 1000;
const READ_MS = 4000;
const SNIFF_MS = 15000;
// Lines of screen a card shows, by group; One at a time shows more of the one in front.
const CARD_LINES = { blocked: 8, unknown: 8, done: 4, working: 2 };
const FRONT_LINES = 18;
// The mark a group's rows carry; a session with no status shows the idle mark and says so in words.
const MARK = { blocked: "blocked", unknown: "idle", done: "done", working: "working", parked: "parked" };
const programOf = (row) => (row.program?.icon ? { icon: row.program.icon, tint: row.program.tint } : "p-claude");
// The key bound to a row's slot, as keys.json has it now (so a rebinding shows), in the platform's glyphs.
const goAction = (slot) => `fleet-board.go-${slot}`;
const chord = (slot) => (slot ? hintOf(goAction(slot)) : null);
const ANSWER_ACTION = "fleet-board.answer";
// How long a note from the board (why a press was held back) stays in its header.
const NOTICE_MS = 4000;
// After a number key, how long Claude gets to take it before the board looks again.
const SETTLE_KEY_MS = 400;
// Answers drawn on a card, at most; a longer menu is answered in the session itself.
const MAX_ANSWERS = 4;
// A press on a button inside a card is that button's, not the card's.
const own = (fn) => (cx) => { cx?.stop_propagation?.(); fn(cx); };

export default class Board extends View {
  since = {};
  screens = new Map();
  // The `at` (when it entered its group) each row's screen was last asked for under, so a row that starts waiting on you
  // is read at once, not on the next READ_MS. Matched, not compared: `at` can come from another Mac's clock.
  readFor = new Map();
  // Terminals Herdr lists as no agent whose screen is Claude Code's: an agent that stopped reporting its status.
  claude = new Set();
  sniffing = false;
  reading = false;
  skip = 0;
  // The front card as last drawn (see `seen`), the card under the pointer, the sessions being answered, a note for the header.
  front = null;
  hovered = null;
  answering = new Set();
  // How many answers each session has had, so a timed read that began before one is dropped (it holds the old question).
  answers = new Map();
  notice = null;

  init(_props, cx) {
    if (!cx) return;
    cx.timer.every(TICK_MS, (next) => { if (this.unread()) this.readScreens(next); next.notify(); });
    cx.timer.every(READ_MS, (next) => this.readScreens(next));
    cx.timer.after(0, (next) => this.readScreens(next));
    cx.timer.every(SNIFF_MS, (next) => this.sniff(next));
    cx.timer.after(0, (next) => this.sniff(next));
    readCommands(cx, () => nextCommand(), (c, next) => { this.command(String(c).replace(/^fleet-board\./, ""), next); next.notify(); });
  }

  mode() { const m = shared(MODE_KEY); return MODE_LABEL[m] ? m : "cards"; }

  rows(now = Date.now()) {
    const { rows, since } = boardRows(withScreenState(candidates(withAsks(agents(), terminals()), terminals(), panes(), this.claude), this.screens), this.since, now);
    this.since = since;
    // One at a time: Skip puts the front row behind the others that wait.
    if (this.mode() !== "next" || !this.skip) return rows;
    const waiting = rows.filter((r) => r.group !== "working"), k = this.skip % Math.max(1, waiting.length);
    const turned = [...waiting.slice(k), ...waiting.slice(0, k), ...rows.filter((r) => r.group === "working")];
    return turned.map((r, i) => ({ ...r, slot: i < 9 ? i + 1 : null }));
  }

  unread() { return !this.reading && unreadWaiting(this.rows().slice(0, 9), this.readFor); }

  // Each shown row's screen, read every few seconds; a remote one goes over herdr-core's own connection.
  readScreens(cx) {
    if (this.reading) return;
    const rows = this.rows().slice(0, 9);
    if (!rows.length) return;
    this.reading = true;
    // Stamped when asked, read or not, so a screen that can't be read waits for READ_MS instead of being asked every tick.
    this.readFor = new Map(rows.map((r) => [r.address, r.at]));
    cx.spawn(async (task) => {
      const before = this.answers;
      const read = await Promise.all(rows.map((r) => hc(["read", r.address]).then((res) => [r.address, res?.code === 0 ? res.stdout : null], () => [r.address, null])));
      // Answered while this read was out: its screen is from before the answer, and `answer` already kept a newer one.
      const stale = new Set(rows.map((r) => r.address).filter((a) => this.answers.get(a) !== before.get(a)));
      const keep = new Set(rows.map((r) => r.address));
      this.screens = new Map([...[...this.screens].filter(([a]) => keep.has(a)), ...read.filter(([a, text]) => text != null && !this.answering.has(a) && !stale.has(a))]);
      this.reading = false;
      task.notify();
    });
  }

  sniff(cx) {
    if (this.sniffing) return;
    const quiet = unlisted(agents(), terminals(), panes());
    if (!quiet.length) { this.claude = new Set(); return; }
    this.sniffing = true;
    cx.spawn(async (task) => {
      const read = await Promise.all(quiet.map((a) => hc(["read", a]).then((res) => (res?.code === 0 && isClaudeScreen(res.stdout) ? a : null), () => null)));
      this.claude = new Set(read.filter(Boolean));
      this.sniffing = false;
      task.notify();
    });
  }

  command(name, cx) {
    const go = /^go-(\d)$/.exec(name);
    if (go) { this.go(this.rows().find((r) => r.slot === Number(go[1]))); return; }
    if (name === "mode") { setShared(MODE_KEY, nextMode(this.mode())); this.skip = 0; return; }
    if (name === "skip") { this.skip += 1; return; }
    if (name === "answer") { this.answerFront(cx); return; }
    if (name === "park") { const front = this.rows().find((r) => r.group === "done"); if (front) this.park(front); }
  }

  go(row) {
    if (!row) return;
    this.skip = 0;
    run("pane.focus", { pane: row.pane });
  }

  // Park, as the sidebar does it: settled at this turn, back when it works, waits on you or takes another turn.
  park(row) {
    hc(["label", row.address, `${SETTLED_LABEL}=${Date.now()}:${row.turn ?? 0}`]).catch(() => {});
  }

  // Back from Parked by hand: both ways in (settled, snoozed) go.
  unpark(row) {
    hc(["label", row.address, `${SETTLED_LABEL}=`, `${SNOOZE_LABEL}=`]).catch(() => {});
  }

  // ---- Answering in place ----

  // The choice a waiting row's screen shows, when a key can answer it.
  choiceOf(row) {
    if (!row || (row.group !== "blocked" && row.group !== "unknown")) return null;
    const screen = this.screens.get(row.address);
    return screen ? choices(screen) : null;
  }

  // The front card and its question, as one key; null when the front card has no choice drawn (List draws none).
  frontKey(rows) {
    const r = rows[0], ch = this.mode() === "list" ? null : this.choiceOf(r);
    return ch ? `${r.address}\n${ch.key}` : null;
  }

  say(text) { this.notice = { text, at: Date.now() }; }

  // The hotkey: the front card's default answer, only once that card and question have been on screen SETTLE_MS.
  answerFront(cx) {
    const now = Date.now(), rows = this.rows(now), r = rows[0], ch = this.mode() === "list" ? null : this.choiceOf(r);
    if (this.mode() === "list") { this.say("List draws no answers: switch to Cards or One at a time"); return; }
    if (!ch || ch.options.length > MAX_ANSWERS) { this.say("The front card has no choice to answer here"); return; }
    if (!ch.pick) { this.say(`${r.name}: no recommended answer, so pick one on its card`); return; }
    if (ch.guarded) { this.say(`${r.name}: a guard hook asked for this one, so answer it with a click`); return; }
    if (appWindow()?.visible === false || !settled(this.front, this.frontKey(rows), now)) { this.say("Held back: the front card only just showed. Look, then press again"); return; }
    this.answer(r, ch, ch.pick, cx);
  }

  // Presses option `n` in the session, after reading its screen again to check it still asks the same question.
  // No Enter follows: should the number only move the cursor, an Enter could land on whatever asks next, so it says so instead.
  answer(row, ch, n, cx) {
    if (!cx || this.answering.has(row.address)) return;
    this.answering.add(row.address);
    this.answers = new Map([...this.answers, [row.address, (this.answers.get(row.address) ?? 0) + 1]]);
    const fresh = async () => { const res = await hc(["read", row.address]).catch(() => null); return res?.code === 0 ? res.stdout : null; };
    const keep = (screen) => { this.screens = new Map([...this.screens, [row.address, screen]]); };
    cx.spawn(async (task) => {
      const done = (text) => { if (text) this.say(text); this.answering.delete(row.address); task.notify(); };
      try {
        const before = await fresh();
        if (before == null) return done(`${row.name}: its screen could not be read, so nothing was pressed`);
        keep(before);
        if (choices(before)?.key !== ch.key) return done(`${row.name}: its question changed, so nothing was pressed`);
        const pressed = await hc(["keys", row.address, String(n)]).catch(() => null);
        if (pressed?.code !== 0) return done(`${row.name}: the key could not be sent`);
        await task.sleep(SETTLE_KEY_MS);
        const after = await fresh();
        const still = after == null ? null : choices(after);
        if (after != null) keep(after);
        // The answer moved on: the next prompt from this session starts its own wait before the hotkey can answer it.
        this.front = null;
        return done(still && still.key === ch.key ? `${row.name}: it didn't take the key, so answer it in the session` : null);
      } catch { return done(`${row.name}: answering failed`); }
    });
  }

  where(row) { return [row.place && row.place !== "~" ? row.place : null, machineOf(row.address) || null].filter(Boolean).join(" · ") || null; }

  // ---- Drawing ----

  render(_cx) {
    const t = theme(), c = tokens(t), now = Date.now(), rows = this.rows(now), mode = this.mode();
    const key = this.frontKey(rows);
    this.front = key ? seen(this.front, key, now) : null;
    const body = mode === "list" ? this.listView(rows, c, now) : mode === "next" ? this.nextView(rows, c, now) : this.cardsView(rows, c, now);
    return v_flex().id("board").size_full().min_h(0).bg(c.background).text_color(c.text)
      .child(this.header(rows, c, mode))
      .child(v_flex().id("board-body").flex_1().min_h(0).overflow_y_scrollbar().px(G.md).pb(G.md).gap(G.sm).children(body));
  }

  header(rows, c, mode) {
    const n = (g) => rows.filter((r) => r.group === g).length;
    const counts = [["blocked", "need you"], ["unknown", "unknown"], ["done", "finished"], ["working", "working"]]
      .filter(([g]) => n(g)).map(([g, word]) => `${n(g)} ${word}`).join(" · ") || "Nothing going on";
    const note = this.notice && Date.now() - this.notice.at < NOTICE_MS ? this.notice.text : null;
    return h_flex().id("board-head").flex_none().items_center().gap(G.sm).px(G.md).py(G.sm)
      .child(div().flex_none().text_size(T.card).font_medium().child("Board"))
      .child(div().flex_1().min_w(0).truncate().text_size(T.body).text_color(note ? c.accent : c.dim).child(note ?? counts))
      .child(button({ label: MODE_LABEL[mode], kind: "quiet", size: "sm", tip: tooltip({ label: "Change the view", chord: boundChord("fleet-board.mode") }) })("board-mode", c, { onClick: (cx) => { this.command("mode", cx); cx?.notify?.(); } }));
  }

  // Cards and List: each group under its heading, each row drawn by `draw`.
  groupedView(rows, c, draw) {
    if (!rows.length) return [emptyState({ text: "Nobody is working or waiting on you" })("board-empty", c)];
    return grouped(rows).flatMap((g) => [
      section({ title: g.label, status: g.id === "unknown" ? "none" : MARK[g.id], count: g.rows.length })(`board-head-${g.id}`, c),
      ...g.rows.map(draw),
    ]);
  }

  cardsView(rows, c, now) { return this.groupedView(rows, c, (r) => this.cardOf(r, c, now, CARD_LINES[r.group])); }

  // A card: the mark, name, where and how long, its key; then what its screen says; Park on a finished one, Unpark on a parked one.
  cardOf(r, c, now, lines, front = false) {
    const screen = this.screens.get(r.address) ?? null;
    const text = excerpt(r, screen, lines);
    const said = text.length ? text.join("\n") : sentence(r, screen);
    const edge = r.group === "blocked" ? c.blocked : r.group === "unknown" ? c.accent : r.group === "parked" ? c.parked : null;
    const top = h_flex().w_full().min_w(0).items_center().gap(G.sm)
      .child(mark({ status: MARK[r.group], kind: blockedKind(r) })(`board-mark-${r.address}`, c))
      .child(div().flex_1().min_w(0).truncate().text_size(front ? T.title : T.card).font_medium().child(r.name))
      .when(Boolean(this.where(r)), (el) => el.child(div().flex_none().text_size(T.body).text_color(c.dim).child(this.where(r))))
      .child(div().flex_none().text_size(T.body).text_color(r.group === "blocked" ? c.blocked : c.dim).child(age(r.at, now)))
      .when(Boolean(r.slot), (el) => el.child(div().flex_none().px(G.xs).rounded(R.sm).border_1().border_color(c.border).text_size(T.micro).text_color(c.muted).child(chord(r.slot))));
    const note = r.ask ? `${ASK_KINDS[r.ask.kind] ?? ASK_KINDS.action}:`
      : r.group === "unknown" ? "No status reported, and its screen doesn't say — read it below"
      : r.unreported ? "Status read from its screen: it reports none (restart it to fix)" : null;
    const unknown = note ? div().text_size(T.body).text_color(r.ask ? c.blocked : c.accent).child(note) : null;
    const answers = this.answersOf(r, c);
    const parkable = r.group === "done" || r.group === "parked";
    const tools = answers.length || parkable || front ? h_flex().flex_wrap().gap(G.sm)
      .children(answers)
      .when(r.group === "done", (el) => el.child(button({ label: "Park", kind: "quiet", size: "sm", tip: "Down to Parked until it does something" })(`board-park-${r.address}`, c, { onClick: own(() => this.park(r)) })))
      .when(r.group === "parked", (el) => el.child(button({ label: "Unpark", kind: "quiet", size: "sm", tip: "Back with the others" })(`board-unpark-${r.address}`, c, { onClick: own(() => this.unpark(r)) })))
      .when(front, (el) => el.child(button({ label: "Skip", kind: "quiet", size: "sm" })(`board-skip-${r.address}`, c, { onClick: own((cx) => { this.skip += 1; cx?.notify?.(); }) }))) : null;
    const content = [top, unknown, code({ text: said, kind: "log" }), tools].filter(Boolean);
    // The whole card goes to its session; under the pointer it lifts a shade to say so.
    const lit = this.hovered === r.address;
    const drawn = card({ content })(`board-card-${r.address}`, lit ? { ...c, canvas: c.subtle } : c);
    const pressable = button({ label: `Go to ${r.name}`, kind: "bare", content: [drawn] })(`board-go-${r.address}`, c, { onClick: () => this.go(r) })
      .w_full().on_hover((over, cx) => { const was = this.hovered; this.hovered = over ? r.address : was === r.address ? null : was; if (was !== this.hovered) cx?.notify?.(); });
    return div().id(`board-row-${r.address}`).w_full().rounded(R.card)
      .when(Boolean(edge), (el) => el.border_l_2().border_color(edge)).child(pressable);
  }

  // A waiting card's answers, one button per option a key can give; the default one filled, and on the front card it
  // shows the hotkey that gives it. A press reads the screen again first, so a changed question is never answered.
  answersOf(r, c) {
    const ch = this.choiceOf(r);
    if (!ch || ch.options.length > MAX_ANSWERS) return [];
    const busy = this.answering.has(r.address), isFront = this.front?.key === `${r.address}\n${ch.key}`;
    return ch.options.map((o) => {
      const pick = o.n === ch.pick;
      const hot = pick && isFront && !ch.guarded;
      const tip = hot ? tooltip({ label: `Answer “${o.label}” without leaving`, chord: boundChord(ANSWER_ACTION) }) : `Answer “${o.label}” without leaving`;
      // Never disabled while busy: a disabled button drops its press, which would fall through to the card's Go. `answer` ignores the repeat.
      return button({ label: o.label, kind: busy ? "quiet" : pick ? "solid" : "tonal", size: "sm", truncate: true, tip, hint: hot ? hintOf(ANSWER_ACTION) : null })(
        `board-answer-${r.address}-${o.n}`, c, { onClick: own((cx) => this.answer(r, ch, o.n, cx)) });
    });
  }

  listView(rows, c, now) { return this.groupedView(rows, c, (r) => this.rowOf(r, c, now)); }

  rowOf(r, c, now) {
    const screen = this.screens.get(r.address) ?? null;
    return sessionRow({ program: programOf(r), name: r.name, activity: sentence(r, screen), time: age(r.at, now), place: this.where(r),
      status: MARK[r.group], kind: blockedKind(r), depth: 0, pinnable: false, menu: false, commands: r.slot ?? 0, commandsTip: chord(r.slot) })(`board-line-${r.address}`, c, { onClick: () => this.go(r) });
  }

  // One at a time: the session that has waited longest, big, with its screen; the rest as a list under it.
  nextView(rows, c, now) {
    const [front, ...rest] = rows;
    const waiting = rows.filter((r) => r.group !== "working");
    const head = front && front.group !== "working"
      ? [this.cardOf(front, c, now, FRONT_LINES, true)]
      : [emptyState({ text: "Nobody is waiting on you" })("board-none-waiting", c)];
    const others = (front && front.group !== "working" ? rest : rows);
    const working = others.filter((r) => r.group === "working").length, also = others.length - working;
    const more = [also ? `${also} more waiting` : null, working ? `${working} working` : null].filter(Boolean).join(" \u00b7 ") || null;
    return [...head,
      ...(others.length ? [section({ title: more ?? "Working", status: also ? "blocked" : "working", count: 0 })("board-rest", c)] : []),
      ...others.map((r) => this.rowOf(r, c, now))];
  }
}
