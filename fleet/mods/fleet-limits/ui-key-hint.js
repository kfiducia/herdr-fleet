// Fleet's panel kit: the key hint, a chord in mono on a thin edge, faint when unset, breathing in the accent while it records. Apache-2.0.
// Kept byte for byte by `npm run sync:share`: edit fleet-panel/ui-key-hint.js.
//
// The shortcut language: anything a key reaches (a tab, a project, the next agent that needs you) shows that key
// beside it, always, so nobody has to guess or click to find it. Read the chord with `hintOf(action)` (ui-tooltip.js),
// never write it out: a rebinding in keys.json then shows everywhere at once, and an unbound action shows nothing.
// `compact` is the form inside a tab or row: no edge, small, faint until its place is the current one.
// `edge: false` is the form on a button: the button is already the box, so the chord is its words alone.
import { div } from "gpui-kit";
import { G, H, R, T, breathe } from "./ui.js";

const inkOf = (c, faint, recording) => {
  if (recording) return c.accent;
  return faint ? c.dim : c.muted;
};

// `font`: the mono family the caller reads from its settings. `ink`: the text it sits on (a solid button's), for its words and edge.
export const keyHint = (c, { text, faint = false, recording = false, font = null, ink = null, compact = false, edge = true } = {}) => {
  const words = (el) => el.whitespace_nowrap().when(Boolean(font), (it) => it.font_family(font)).child(String(text ?? ""));
  const base = div().flex().flex_none().items_center();
  if (compact) return words(base.text_size(T.micro).text_color(ink ?? inkOf(c, faint, false)));
  if (!edge) return words(base.text_size(T.body).text_color(ink ?? inkOf(c, faint, recording)));
  const hint = words(base.h(H.compact).px(G.sm).rounded(R.sm)
    .border_1().border_color(ink ?? (recording ? c.accent : c.border))
    .text_size(T.body).text_color(ink ?? inkOf(c, faint, recording)));
  return recording ? breathe(hint) : hint;
};
