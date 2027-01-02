import { h_flex, v_flex } from "gpui-base";
import { SIDEBAR, sidebarSides, tokens } from "./ui.js";
import { button, failureBlock, skeletonOf, tooltip } from "./kit.js";
import { sessionRow } from "./session-row.js";
import { section } from "./section.js";
import { shared } from "herdr";
import { boundChord, hintOf } from "./ui-tooltip.js";
import { pieces, shown } from "./pieces.js";
import { openBar, programOf } from "./agents.js";
import { waitingReason, queueMessage, cantReach } from "./needs-you.js";

// The key that goes to the next agent that needs you, named in the count's tooltip.
const NEXT_NEEDS = "fleet-spaces.needs-you.next";
// Shown beside Needs you (the shortcut language, ui-key-hint.js), unless shortcuts are hidden.
const nextHint = () => (shown("keys.hints", true, pieces(shared)) ? hintOf(NEXT_NEEDS) : null);

const AS_IS = Object.freeze({ title: (name) => name, retry: () => {} });

export function queueLabel(queue, collapsed, empty, title = AS_IS.title) {
  if (empty) return queueMessage(queue, title);
  if (collapsed) return String(queue.rows.length);
  return `Needs you · ${queue.rows.length}`;
}

// The count: a quiet Button that opens and shuts the queue; its tooltip names the next key.
export function queueControl(t, queue, collapsed, empty, toggle, title = AS_IS.title) {
  const count = queue.rows.length;
  if (!count && !empty) return null;
  const spoken = `Needs you: ${count}`;
  return sidebarSides(h_flex().flex_none(), SIDEBAR.gutter).child(button({ label: queueLabel(queue, collapsed, empty, title), kind: "quiet", size: "sm", spoken,
    hint: collapsed || !count ? null : nextHint(),
    tip: tooltip({ label: spoken, chord: boundChord(NEXT_NEEDS) }) })("needs-you-count", tokens(t), { onClick: toggle }));
}

const sessionOf = (row, age, { selected, recap, current = false }) => sessionRow({ program: programOf({ program: row.icon && { icon: row.icon, tint: row.tint } }), name: row.name,
  activity: waitingReason(row), time: age(row), place: row.project, status: row.status, kind: row.kind ?? null, depth: 0, selected, current, recap, pinnable: false, menu: false });
const stateOf = (queue, c, { title, retry }) => [
  ...(queue.state === "loading" ? [skeletonOf({ shape: "row" })("needs-you-loading", c)] : []),
  ...(queue.unreachable ?? []).map((name) => failureBlock({ text: cantReach([title(name)]), fix: "Refresh" })(`needs-you-unavailable-${name}`, c, { onClick: (cx) => retry(name, cx) })),
];

// Each waiting agent's row, keyed `${id}-${address}`; a press goes to it.
const waitingRows = (queue, rowFor, age, c, id) => queue.rows.map((row) => {
  const { go, ...seen } = rowFor(row);
  const el = sessionOf(row, age, seen)(`${id}-${row.address}`, c, { onClick: go });
  return seen.current ? el.relative().child(openBar(c.accent)) : el;
});

// Above the tree, while someone waits: its section heading and each waiting agent, a press goes to it. The tree stays below.
export function queueInline(t, queue, rowFor, age) {
  const c = tokens(t);
  if (!queue.rows.length) return null;
  return sidebarSides(v_flex().id("needs-you-inline").flex_none(), SIDEBAR.gutter).gap(SIDEBAR.gap).pb(SIDEBAR.groupGap)
    .child(section({ title: `Needs you · ${queue.rows.length}`, status: "blocked", hint: nextHint() })("needs-you-head", c))
    .children(waitingRows(queue, rowFor, age, c, "needs-you-inline"));
}

export function queueList(t, queue, rowFor, age, scroll = null, computer = AS_IS) {
  if (queue.state === "ready" && !queue.rows.length) return null;
  const c = tokens(t);
  return sidebarSides(v_flex().id("needs-you-list").flex_1().min_h(0), SIDEBAR.gutter).gap(SIDEBAR.gap).overflow_y_scrollbar()
    .when(Boolean(scroll), (el) => el.track_scroll(scroll))
    .children(waitingRows(queue, rowFor, age, c, "needs-you"))
    .children(stateOf(queue, c, computer));
}
