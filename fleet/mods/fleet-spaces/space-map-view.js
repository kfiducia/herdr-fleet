// A space's tab maps, drawn: a small tile per tab, its panes as blocks with a hairline between them.
import { div } from "gpui-kit";
import { G, T, alpha } from "./ui.js";
import { tooltip } from "./kit.js";
import { button } from "./ui-button.js";
import { mapsTip } from "./space-map.js";

// A tile is a little wider than tall, like a window. Panes keep one px apart.
export const MAP = { w: 16, h: 11, gap: 1 };

// Pixel edges from fractions. Snapped first, so a boundary Herdr summed two ways (x + w on one side, x on the
// other) lands on the same pixel for both neighbours instead of leaving a seam or an overlap.
const edge = (f, size) => Math.round((Math.round(f * 1e4) / 1e4) * size);
const block = (r, ink) => {
  const x0 = edge(r[0], MAP.w), x1 = edge(r[0] + r[2], MAP.w), y0 = edge(r[1], MAP.h), y1 = edge(r[1] + r[3], MAP.h);
  return div().absolute().left(x0 + MAP.gap).top(y0 + MAP.gap).w(Math.max(1, x1 - x0 - MAP.gap)).h(Math.max(1, y1 - y0 - MAP.gap)).bg(ink);
};

// The tab its space shows stands out; the others are quiet. A guessed shape (no rects from Herdr) is fainter still,
// so it never passes for the real split.
const inkOf = (m, c) => (m.exact ? (m.active ? alpha(c.muted, 0.9) : alpha(c.dim, 0.45)) : (m.active ? alpha(c.dim, 0.6) : alpha(c.dim, 0.25)));
const tile = (m, c) => div().relative().flex_none().w(MAP.w + MAP.gap).h(MAP.h + MAP.gap)
  .children(m.rects.map((r) => block(r, inkOf(m, c))));

// With `pick`, a tile is a press: it opens its tab (the row under it neither opens nor folds), and says which tab it is.
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// A kit button around the tile, so Tab reaches it and it takes the kit's hover and focus ring.
const pressable = (id, m, c, pick) => {
  const label = `${m.name}: ${plural(m.rects.length, "pane")}`;
  return button(`${id}-${m.id}`, label, (cx) => { cx.stop_propagation(); pick(m.id); }, c,
    { kind: "quiet", content: [tile(m, c)], tip: tooltip({ label, detail: "open it" }) })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
};

// `maps` from spaceMaps(); null when there is nothing to draw. `pick(tabId)`: what a press on a tile does.
export const spaceMapView = (id, c, maps, pick = null) => {
  if (!maps?.maps?.length) return null;
  return div().id(id).flex_none().flex().items_center().gap(G.hair)
    .when(!pick, (el) => el.tooltip(tooltip({ label: mapsTip(maps) })))
    .children([
      ...maps.maps.map((m) => (pick ? pressable(id, m, c, pick) : tile(m, c))),
      maps.more ? div().id(`${id}-more`).flex_none().text_size(T.micro).text_color(c.dim).tooltip(tooltip({ label: mapsTip(maps) })).child(`+${maps.more}`) : null,
    ].filter(Boolean));
};
