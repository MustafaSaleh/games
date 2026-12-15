/**
 * Flat-folding paper model.
 *
 * The sheet is a list of convex facets. Each facet keeps its polygon in the original
 * (unfolded) paper coordinates plus a 2D affine transform that places it where it lies now,
 * a layer number (higher = on top) and whether it shows its back side.
 *
 * A fold is "bring point A onto point B": the fold line is the perpendicular bisector of AB,
 * everything on A's side (every layer) is reflected across it and stacked on top, in reverse
 * order, like a real valley fold. That is enough for planes, gliders and the boat's hat.
 *
 * Coordinates: the sheet is centred on the origin, 1 unit = the sheet's width, +y = the nose.
 */

export type V2 = [number, number];
/** x' = a x + b y + tx ; y' = c x + d y + ty */
export type Aff = [number, number, number, number, number, number];

export interface Facet {
  orig: V2[];
  m: Aff;
  layer: number;
  flipped: boolean;
  /** set by the last fold: this piece moved, and its layer before the fold */
  moved?: boolean;
  prev?: number;
}

export const IDENTITY: Aff = [1, 0, 0, 1, 0, 0];

export function apply(m: Aff, p: V2): V2 {
  return [m[0] * p[0] + m[1] * p[1] + m[4], m[2] * p[0] + m[3] * p[1] + m[5]];
}

/** a ∘ b (apply b first) */
export function compose(a: Aff, b: Aff): Aff {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[0] * b[4] + a[1] * b[5] + a[4],
    a[2] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** reflection across the line through p with unit normal n */
export function reflection(p: V2, n: V2): Aff {
  const [nx, ny] = n;
  const a = 1 - 2 * nx * nx,
    b = -2 * nx * ny,
    d = 1 - 2 * ny * ny;
  const k = 2 * (nx * p[0] + ny * p[1]);
  return [a, b, b, d, k * nx, k * ny];
}

export function polyArea(pts: V2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function current(f: Facet): V2[] {
  return f.orig.map((p) => apply(f.m, p));
}

/**
 * Split a facet by the line s(p) = n·(p − p0) = 0, evaluated where the facet lies now.
 * Returns [negative side, positive side] in original coordinates (either may be null).
 */
function split(f: Facet, p0: V2, n: V2): [V2[] | null, V2[] | null] {
  const cur = current(f);
  const s = cur.map((p) => n[0] * (p[0] - p0[0]) + n[1] * (p[1] - p0[1]));
  const neg: V2[] = [],
    pos: V2[] = [];
  const EPS = 1e-9;
  for (let i = 0; i < cur.length; i++) {
    const j = (i + 1) % cur.length;
    const si = s[i],
      sj = s[j];
    const oi = f.orig[i],
      oj = f.orig[j];
    if (si <= EPS) neg.push(oi);
    if (si >= -EPS) pos.push(oi);
    if ((si < -EPS && sj > EPS) || (si > EPS && sj < -EPS)) {
      const t = si / (si - sj);
      const q: V2 = [oi[0] + (oj[0] - oi[0]) * t, oi[1] + (oj[1] - oi[1]) * t];
      neg.push(q);
      pos.push(q);
    }
  }
  const ok = (poly: V2[]) => poly.length >= 3 && Math.abs(polyArea(poly)) > 1e-7;
  return [ok(neg) ? neg : null, ok(pos) ? pos : null];
}

export interface FoldResult {
  /** the fold line (point and unit direction along it) */
  p: V2;
  dir: V2;
  /** unit normal pointing from A's side (moving) to the staying side */
  n: V2;
  moved: number;
}

export class Sheet {
  facets: Facet[];
  readonly w: number;
  readonly h: number;
  private history: Facet[][] = [];

  constructor(w = 1, h = Math.SQRT2) {
    this.w = w;
    this.h = h;
    this.facets = [this.blank()];
  }

  private blank(): Facet {
    const x = this.w / 2,
      y = this.h / 2;
    return {
      orig: [
        [-x, -y],
        [x, -y],
        [x, y],
        [-x, y],
      ],
      m: [...IDENTITY] as Aff,
      layer: 0,
      flipped: false,
    };
  }

  clone(): Sheet {
    const s = new Sheet(this.w, this.h);
    s.facets = this.facets.map(cloneFacet);
    return s;
  }

  get steps(): number {
    return this.history.length;
  }

  reset(): void {
    this.history = [];
    this.facets = [this.blank()];
  }

  undo(): boolean {
    const prev = this.history.pop();
    if (!prev) return false;
    this.facets = prev;
    return true;
  }

  /** the top layer number */
  get top(): number {
    let t = 0;
    for (const f of this.facets) t = Math.max(t, f.layer);
    return t;
  }

  /** what a fold bringing a onto b would do, without changing the sheet */
  preview(a: V2, b: V2): { facets: Facet[]; result: FoldResult } | null {
    return foldFacets(this.facets, a, b);
  }

  fold(a: V2, b: V2): FoldResult | null {
    const r = foldFacets(this.facets, a, b);
    if (!r || r.result.moved === 0) return null;
    this.history.push(this.facets);
    this.facets = r.facets;
    return r.result;
  }

  /** turn the whole sheet over (left ↔ right) */
  flip(): void {
    this.history.push(this.facets);
    const top = this.top;
    const R = reflection([0, 0], [1, 0]);
    this.facets = this.facets.map((f) => ({ orig: f.orig, m: compose(R, f.m), layer: top - f.layer, flipped: !f.flipped }));
  }

  /** every vertex where the paper lies now (used for snapping) */
  vertices(): V2[] {
    const out: V2[] = [];
    for (const f of this.facets) for (const p of current(f)) out.push(p);
    return out;
  }

  bounds(): { minX: number; maxX: number; minY: number; maxY: number } {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of this.vertices()) {
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
    return { minX, maxX, minY, maxY };
  }

  /** is the point on the paper? */
  covers(p: V2): boolean {
    for (const f of this.facets) if (inside(current(f), p)) return true;
    return false;
  }

  /** layer count at sample points on a grid (step = cell size, in sheet widths) */
  raster(step = 1 / 64): Raster {
    return rasterize(this.facets, step);
  }
}

export function cloneFacet(f: Facet): Facet {
  return { orig: f.orig.map((p) => [p[0], p[1]] as V2), m: [...f.m] as Aff, layer: f.layer, flipped: f.flipped };
}

export function foldFacets(facets: Facet[], a: V2, b: V2): { facets: Facet[]; result: FoldResult } | null {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return null;
  const n: V2 = [dx / len, dy / len];
  const p: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const R = reflection(p, n);
  let top = 0;
  for (const f of facets) top = Math.max(top, f.layer);
  const out: Facet[] = [];
  let moved = 0;
  for (const f of facets) {
    const [neg, pos] = split(f, p, n);
    if (pos) out.push({ orig: pos, m: f.m, layer: f.layer, flipped: f.flipped, moved: false, prev: f.layer });
    if (neg) {
      moved++;
      out.push({ orig: neg, m: compose(R, f.m), layer: top + 1 + (top - f.layer), flipped: !f.flipped, moved: true, prev: f.layer });
    }
  }
  // compact layer numbers (keep the order)
  const layers = [...new Set(out.map((f) => f.layer))].sort((x, y) => x - y);
  const idx = new Map(layers.map((l, i) => [l, i]));
  for (const f of out) f.layer = idx.get(f.layer)!;
  return { facets: out, result: { p, dir: [-n[1], n[0]], n, moved } };
}

/** point in convex polygon (either winding) */
export function inside(poly: V2[], p: V2): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(c) < 1e-12) continue;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

export interface Raster {
  step: number;
  /** cell centres with at least one layer of paper */
  cells: { x: number; y: number; n: number }[];
  /** area of one cell (sheet widths²) */
  dA: number;
}

export function rasterize(facets: Facet[], step: number): Raster {
  const polys = facets.map(current);
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const poly of polys)
    for (const p of poly) {
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
  // align the grid to the origin so rasters of different shapes compare cell by cell
  const x0 = Math.floor(minX / step) * step + step / 2;
  const y0 = Math.floor(minY / step) * step + step / 2;
  const boxes = polys.map((poly) => {
    let a = Infinity,
      b = -Infinity,
      c = Infinity,
      d = -Infinity;
    for (const p of poly) {
      a = Math.min(a, p[0]);
      b = Math.max(b, p[0]);
      c = Math.min(c, p[1]);
      d = Math.max(d, p[1]);
    }
    return [a, b, c, d];
  });
  const cells: Raster['cells'] = [];
  for (let y = y0; y <= maxY; y += step) {
    for (let x = x0; x <= maxX; x += step) {
      let n = 0;
      const p: V2 = [x, y];
      for (let i = 0; i < polys.length; i++) {
        const bx = boxes[i];
        if (x < bx[0] || x > bx[1] || y < bx[2] || y > bx[3]) continue;
        if (inside(polys[i], p)) n++;
      }
      if (n > 0) cells.push({ x, y, n });
    }
  }
  return { step, cells, dA: step * step };
}

/** overlap of two shapes' footprints (intersection over union, 0..1) */
export function footprintIoU(a: Raster, b: Raster): number {
  const key = (x: number, y: number, s: number) => Math.floor(x / s) + "," + Math.floor(y / s);
  const A = new Set(a.cells.map((c) => key(c.x, c.y, a.step)));
  const B = new Set(b.cells.map((c) => key(c.x, c.y, b.step)));
  let inter = 0;
  for (const k of A) if (B.has(k)) inter++;
  const uni = A.size + B.size - inter;
  return uni ? inter / uni : 0;
}
