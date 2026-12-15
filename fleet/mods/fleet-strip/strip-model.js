export const paged = (cols, { n, view, at = null, opened = false }) => {
  const free = cols.flatMap((c, ci) => (c.pin ? [] : [ci]));
  const pageOf = (k) => Math.floor(k / n);
  const sizeOf = (p) => Math.min(n, free.length - p * n);
  const home = free.indexOf(at);
  const landing = home < 0 ? null : pageOf(home);
  const share = new Map(free.flatMap((ci, k) => (opened && pageOf(k) !== landing ? [] : [[ci, view / sizeOf(pageOf(k))]])));
  const page = landing === null ? null : free.slice(landing * n, landing * n + sizeOf(landing));
  return { cols: cols.map((c, ci) => (share.has(ci) ? { ...c, w: share.get(ci) } : c)), page };
};

// Solo: the focused column fills the strip (one a page) and the rest wait off to the side, until solo is pressed again.
// What solo keeps to go back: the panes a page, where the view was, and each column's width by its first pane.
export const soloFrom = (st) => ({ n: st.n, vx: st.vx ?? 0, w: Object.fromEntries(st.cols.map((c) => [c.panes[0], c.w])) });

// Back from solo: the kept number and widths; a column opened while solo keeps its own width.
export const unsolo = (st) => {
  const { solo, ...rest } = st;
  if (!solo) return st;
  const cols = st.cols.map((c) => {
    const w = c.panes.map((id) => solo.w?.[id]).find((v) => v > 0);
    return w ? { ...c, w } : c;
  });
  return { ...rest, n: solo.n ?? st.n, vx: solo.vx ?? 0, cols };
};
