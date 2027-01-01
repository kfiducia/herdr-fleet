// Fleet's panel kit: an agent's state mark, the ensō as working, blocked, done, idle, asleep, parked or limited. Apache-2.0.
// Kept byte for byte by `npm run sync:share`: edit fleet-panel/ui-mark.js.
import { div, svg } from "gpui-kit";
import { ICON, ICON_ROW, ICON_INLINE, SPIN, OPACITY, glyphOf } from "./ui.js";

export const MARK_SIZES = Object.freeze({ sm: ICON_INLINE, md: ICON_ROW, lg: ICON });
// The blocked dot's "!" as a share of the dot.
const BANG = 0.68;
// Why it waits, as Claude Code reports it (OSC 7501): a yes or no, a question to think about, a login. Any other is the "!".
const WAITS = Object.freeze({ question: "?" });

const art = (name, color, side) => svg(glyphOf(name)).size(side).flex_none().text_color(color);
const dot = (color, ink, side, kind) => div().size(side).flex_none().rounded_full().bg(color)
  .text_size(Math.round(side * BANG)).font_bold().text_color(ink).flex().items_center().justify_center()
  .child(kind === "auth" ? art("key", ink, Math.round(side * BANG)) : Object.hasOwn(WAITS, kind ?? "") ? WAITS[kind] : "!");

const MARKS = Object.freeze({
  working: (c, side) => art("working", c.working, side).spin(SPIN),
  blocked: (c, side, kind) => dot(c.blocked, c.chrome, side, kind),
  done: (c, side) => art("enso", c.done, side),
  idle: (c, side) => art("enso-idle", c.idle, side).opacity(OPACITY.idle),
  asleep: (c, side) => art("moon", c.muted, side),
  parked: (c, side) => art("enso-parked", c.parked, side),
  limited: (c, side) => art("clock", c.muted, side),
});

export const busyMark = (c, side) => MARKS.working(c, side);

/** `status`: working, blocked, done, idle, asleep, parked or limited; any other draws nothing. `size`: sm, md or lg. `kind`: why a blocked one waits: permission, question or auth. */
export const mark = (c, { status, size = "md", kind = null } = {}) => (Object.hasOwn(MARKS, status) ? MARKS[status](c, MARK_SIZES[size] ?? MARK_SIZES.md, kind) : null);
