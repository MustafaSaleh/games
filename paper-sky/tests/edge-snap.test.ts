import { describe, expect, test } from 'vitest';
import { current, Sheet, type V2 } from '../src/fold/paper';
import { dropSnap, foldTargets, gridSnap } from '../src/fold/snap';

const HT = Math.SQRT2 / 2;
const outlines = (s: Sheet) => s.facets.map((f) => current(f));
const allPts = (s: Sheet) => s.facets.flatMap((f) => current(f));

describe('folds land exactly on edges and corners', () => {
  test('a corner dragged near the left side lays the top edge along it', () => {
    const s = new Sheet();
    const a: V2 = [0.5, HT]; // top-right corner
    // where the hand lets go: a little off, inside the sheet
    const b = dropSnap([-0.49, -0.3], a, outlines(s));
    expect(b[0]).toBeCloseTo(-0.5, 9);
    expect(b[1]).toBeCloseTo(HT - 1, 9);
    // the 5% grid alone would have missed: its nearest step is not on the 45° fold
    expect(Math.abs(gridSnap([-0.49, -0.3])[1] - (HT - 1))).toBeGreaterThan(0.005);
    s.fold(a, b);
    // nothing sticks out past the left edge, and the folded corner meets it exactly
    for (const p of allPts(s)) expect(p[0]).toBeGreaterThanOrEqual(-0.5 - 1e-9);
    expect(allPts(s).some((p) => Math.abs(p[0] + 0.5) < 1e-9 && Math.abs(p[1] - (HT - 1)) < 1e-9)).toBe(true);
  });

  test('a drop near a corner lands on the corner', () => {
    const s = new Sheet();
    const b = dropSnap([-0.48, -HT + 0.02], [0.5, HT], outlines(s));
    expect(b).toEqual([-0.5, -HT]);
  });

  test('a drop close to an edge sits exactly on it, at a 5% step along it', () => {
    const s = new Sheet();
    const b = dropSnap([-0.485, 0.2], [0.5, -0.2], outlines(s));
    expect(b[0]).toBe(-0.5);
    const g = gridSnap([-0.485, 0.2]);
    expect(b[1]).toBe(g[1]);
  });

  test('earlier creases count as edges too', () => {
    const s = new Sheet();
    s.fold([0.5, HT], [-0.5, HT - 1]); // the 45° corner fold: its crease runs x + y = HT − 0.5
    const b = dropSnap([0.21, HT - 0.5 - 0.2 + 0.012], [0, -0.5], outlines(s));
    expect(b[0] + b[1]).toBeCloseTo(HT - 0.5, 8);
    expect(foldTargets([0, -0.5], outlines(s)).length).toBeGreaterThan(0);
  });

  test('away from edges the 5% grid and the centre still work', () => {
    const s = new Sheet();
    expect(dropSnap([0.012, -0.01], [0.5, HT], outlines(s))).toEqual(gridSnap([0.012, -0.01]));
    expect(dropSnap([0.012, -0.01], [0.5, HT], outlines(s))).toEqual([0, 0]);
    expect(dropSnap([0.21, 0.33], [0.5, HT], outlines(s))).toEqual(gridSnap([0.21, 0.33]));
  });
});
