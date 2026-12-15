/**
 * Quiet alignment for folds made by hand: while you drag, the point you drop the paper on
 * settles on the nearest 5% of the sheet's width and height (so 50% is the centre line).
 * Nothing to type and no numbers on screen; it just lands straight.
 */
import type { V2 } from './paper';

/** one step of the guide grid, as a share of the sheet's width or height */
export const GRID_STEP = 0.05;

const tidy = (v: number) => Math.round(v * 1e9) / 1e9;

/** the nearest grid point; the sheet is centred on 0 (A4: 1 × √2 sheet widths) */
export function gridSnap(p: V2, w = 1, h = Math.SQRT2, step = GRID_STEP): V2 {
  const sx = w * step,
    sy = h * step;
  return [tidy(-w / 2 + Math.round((p[0] + w / 2) / sx) * sx), tidy(-h / 2 + Math.round((p[1] + h / 2) / sy) * sy)];
}

/** where a point sits on the sheet, in % of width and height from the bottom-left corner */
export function gridPercent(p: V2, w = 1, h = Math.SQRT2): [number, number] {
  return [Math.round(((p[0] + w / 2) / w) * 1000) / 10, Math.round(((p[1] + h / 2) / h) * 1000) / 10];
}

const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** the corners and edge middles of every layer: exact places to grab or drop on */
export function cornerPoints(polys: V2[][]): V2[] {
  const pts: V2[] = [];
  for (const c of polys)
    for (let i = 0; i < c.length; i++) {
      const n = c[(i + 1) % c.length];
      pts.push(c[i], [(c[i][0] + n[0]) / 2, (c[i][1] + n[1]) / 2]);
    }
  return pts;
}

/**
 * Drop points that lay the paper edge-to-edge. Folding the point you hold so the crease
 * runs through a corner v keeps it at the same distance from v; landing it on an edge that
 * leaves v puts the folded edge exactly along that edge (a corner folded down onto the
 * side of the sheet makes a clean 45° fold, not a near miss).
 */
export function foldTargets(a: V2, polys: V2[][]): V2[] {
  const out: V2[] = [];
  const add = (p: V2) => {
    if (!out.some((q) => dist(q, p) < 1e-6)) out.push([tidy(p[0]), tidy(p[1])]);
  };
  for (const c of polys)
    for (let i = 0; i < c.length; i++) {
      const v = c[i];
      const r = dist(a, v);
      if (r < 1e-4) continue;
      for (const w of [c[(i + 1) % c.length], c[(i + c.length - 1) % c.length]]) {
        const len = dist(v, w);
        if (len < 1e-6 || r > len + 1e-6) continue;
        const b: V2 = [v[0] + ((w[0] - v[0]) / len) * r, v[1] + ((w[1] - v[1]) / len) * r];
        if (dist(a, b) > 1e-4) add(b);
      }
    }
  return out;
}

/** the closest point on segment a–b */
function onSegment(p: V2, a: V2, b: V2): V2 {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** the nearest paper edge or crease within r, as the point on it closest to p */
export function edgePoint(p: V2, polys: V2[][], r: number): V2 | null {
  let best: V2 | null = null,
    bd = r;
  for (const c of polys)
    for (let i = 0; i < c.length; i++) {
      const q = onSegment(p, c[i], c[(i + 1) % c.length]);
      const d = dist(p, q);
      if (d < bd) (bd = d), (best = q);
    }
  return best;
}

/** snapping radii, in sheet widths */
export const SNAP = { target: 0.05, corner: 0.035, edge: 0.025 };

/**
 * Where a fold lands, in order: an edge-to-edge fold, a corner or edge middle, a point
 * on an edge or crease (at a 5% step along it where that step is on the line), else the
 * 5% grid.
 */
export function dropSnap(p: V2, a: V2, polys: V2[][]): V2 {
  let best: V2 | null = null,
    bd = SNAP.target;
  for (const q of foldTargets(a, polys)) {
    const d = dist(p, q);
    if (d < bd) (bd = d), (best = q);
  }
  if (best) return best;
  bd = SNAP.corner;
  for (const q of cornerPoints(polys)) {
    const d = dist(p, q);
    if (d < bd) (bd = d), (best = q);
  }
  if (best) return best;
  const e = edgePoint(p, polys, SNAP.edge);
  if (e) {
    const g = gridSnap(p);
    const ge = edgePoint(g, polys, 1e-6);
    // the grid step that lies on this edge, if it does; otherwise the edge itself
    if (ge && dist(ge, e) < SNAP.edge * 2) return [tidy(ge[0]), tidy(ge[1])];
    const along = edgePoint(gridSnap(e), polys, SNAP.edge);
    if (along && dist(along, e) < SNAP.edge * 2) return [tidy(along[0]), tidy(along[1])];
    return [tidy(e[0]), tidy(e[1])];
  }
  return gridSnap(p);
}
