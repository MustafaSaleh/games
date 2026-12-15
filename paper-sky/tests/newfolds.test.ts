import { describe, expect, test } from 'vitest';
import { current, polyArea, Sheet } from '../src/fold/paper';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { clampKeel, isHalfDrag, isWingDrag, KEEL_MAX, KEEL_MIN, snapKeel, wingPoint, type WingPose } from '../src/fold/wings';
import { buildPlane, mapFlat, SHEET_W } from '../src/sim/plane';

const HT = Math.SQRT2 / 2;
const area = (s: Sheet) => s.facets.reduce((a, f) => a + Math.abs(polyArea(current(f))), 0);
const layerArea = (s: Sheet, layer: number) => s.facets.filter((f) => f.layer === layer).reduce((a, f) => a + Math.abs(polyArea(current(f))), 0);

/** the boat's first three folds: in half, then both corners down — a roof over a strip */
function roof(): Sheet {
  const s = new Sheet();
  s.fold([0, HT], [0, -HT]);
  s.fold([-0.5, 0], [0, -0.5]);
  s.fold([0.5, 0], [0, -0.5]);
  return s;
}

describe('folding only the flap you grab', () => {
  test('on a flat sheet it is the same as folding every layer', () => {
    const a = new Sheet(),
      b = new Sheet();
    a.fold([-0.5, HT], [0, HT - 0.5]);
    b.fold([-0.5, HT], [0, HT - 0.5], 'flap');
    expect(b.facets.length).toBe(a.facets.length);
    expect(b.bounds()).toEqual(a.bounds());
  });

  test('on a sheet folded in half only the top layer turns', () => {
    const all = new Sheet(),
      flap = new Sheet();
    for (const s of [all, flap]) s.fold([0, HT], [0, -HT]);
    // the open corner (away from the crease): the two layers are not joined there
    const r1 = all.fold([-0.5, -HT], [-0.1, -0.3]);
    const r2 = flap.fold([-0.5, -HT], [-0.1, -0.3], 'flap');
    expect(r1!.moved).toBe(2);
    expect(r2!.moved).toBe(1);
    // the bottom layer is still the whole half sheet
    expect(layerArea(flap, 0)).toBeCloseTo(HT, 6);
    expect(area(flap)).toBeCloseTo(Math.SQRT2, 6);
  });

  test('layers joined by a crease move together, like real paper', () => {
    const s = new Sheet();
    s.fold([0, HT], [0, -HT]);
    // the corner at the crease: both layers are one piece of paper there
    const r = s.fold([-0.5, 0], [0, -0.3], 'flap');
    expect(r!.moved).toBe(2);
  });

  test('a flap carries whatever lies on top of it', () => {
    const s = new Sheet();
    s.fold([0, HT], [0, -HT]); // two layers
    s.fold([-0.5, 0], [0, -0.5], 'flap'); // top layer's corner on top
    // grabbing the top layer near the left edge must bring the corner flap lying on it
    const before = s.facets.length;
    const r = s.fold([-0.5, -0.6], [0.2, -0.6], 'flap');
    expect(r).not.toBeNull();
    expect(r!.moved).toBeGreaterThanOrEqual(2);
    expect(s.facets.length).toBeGreaterThanOrEqual(before);
    expect(area(s)).toBeCloseTo(Math.SQRT2, 6);
  });

  test('the strip under the roof folds up over the top (your screenshot)', () => {
    // every layer: the hat, the strip goes up over the triangle
    const s = roof();
    s.fold([0, -HT], [0, -1 + HT]);
    const b = s.bounds();
    expect(b.minY).toBeCloseTo(-0.5, 6);
    expect(b.maxY).toBeCloseTo(0, 6);
    expect(area(s)).toBeCloseTo(Math.SQRT2, 6);
    // only the top flap: the strip's top layer goes up, the one under it stays down
    const t = roof();
    const r = t.fold([0, -HT], [0, -1 + HT], 'flap');
    expect(r).not.toBeNull();
    expect(t.bounds().minY).toBeCloseTo(-HT, 6);
    expect(area(t)).toBeCloseTo(Math.SQRT2, 6);
  });
});

describe('folding in half and making the wings', () => {
  const pose = (half: number, wings: number, keel = 0.12, dihedral = 8): WingPose => ({ keel, dihedral, half, wings, topLayer: 3 });

  test('before folding, the sheet lies flat where it was', () => {
    for (const x of [-0.4, -0.1, 0.05, 0.3]) {
      const p = wingPoint(x, 0.2, 1, pose(0, 0));
      expect(p[0]).toBeCloseTo(x, 6);
      expect(p[1]).toBe(0.2);
      expect(p[2]).toBeLessThan(0.01);
    }
  });

  test('folded in half, both halves stand up and meet in the middle', () => {
    for (const x of [-0.4, -0.1, 0.1, 0.4]) {
      const p = wingPoint(x, 0, 0, pose(1, 0));
      expect(Math.abs(p[0])).toBeLessThan(0.01);
      expect(p[2]).toBeCloseTo(Math.abs(x), 2);
    }
  });

  test('with the wings down it is the same shape the flight model flies', () => {
    const k = 0.12,
      D = 8;
    const finish = { keel: k, dihedral: D, tail: 0 };
    const spine = wingPoint(0.0001, 0, 0, pose(1, 1, k, D));
    const spine3 = mapFlat(0.0001, 0, finish);
    for (const x of [0.05, 0.12, 0.2, 0.35, 0.45]) {
      const p = wingPoint(x, 0, 0, pose(1, 1, k, D));
      const q = mapFlat(x, 0, finish);
      // height above the spine, and distance out from it, in sheet widths
      expect(p[2] - spine[2]).toBeCloseTo((q[1] - spine3[1]) / SHEET_W, 2);
      expect(Math.abs(p[0]) - Math.abs(spine[0])).toBeCloseTo((Math.abs(q[0]) - Math.abs(spine3[0])) / SHEET_W, 2);
    }
  });

  test('the folds are smooth: no jump between the two steps', () => {
    for (const x of [-0.3, 0.08, 0.3]) {
      const a = wingPoint(x, 0.1, 2, pose(1, 0)),
        b = wingPoint(x, 0.1, 2, pose(1, 1e-6));
      for (let i = 0; i < 3; i++) expect(b[i]).toBeCloseTo(a[i], 5);
    }
  });

  test('the wing crease is kept in range and snaps to the recommended one', () => {
    expect(clampKeel(0)).toBe(KEEL_MIN);
    expect(clampKeel(1)).toBe(KEEL_MAX);
    expect(snapKeel(0.135, 0.13)).toBe(0.13);
    expect(snapKeel(0.18, 0.13)).toBe(0.2);
    expect(snapKeel(0.11, null)).toBe(0.1);
    expect(snapKeel(0.5, null)).toBe(0.2);
    expect(snapKeel(0.5, null)).toBeLessThanOrEqual(KEEL_MAX);
    expect(snapKeel(0.01, null)).toBe(0.05);
  });

  test('gestures: across the middle folds in half, outwards folds the wings', () => {
    expect(isHalfDrag([-0.4, 0], [0.3, 0.05])).toBe(true);
    expect(isHalfDrag([-0.4, 0], [-0.1, 0])).toBe(false);
    expect(isHalfDrag([0, -0.5], [0.05, 0.4])).toBe(false);
    expect(isWingDrag([0.02, 0], [0.3, 0])).toBe(true);
    expect(isWingDrag([0.3, 0], [0.05, 0])).toBe(false);
  });

  test('the crease you pick is the keel the plane flies with', () => {
    const dart = getRecipe('dart')!;
    const s = foldRecipe(dart);
    const deep = buildPlane(s, { ...dart.finish!, keel: snapKeel(0.2, dart.finish!.keel) });
    const shallow = buildPlane(s, { ...dart.finish!, keel: snapKeel(0.135, dart.finish!.keel) });
    expect(shallow.finish.keel).toBe(dart.finish!.keel);
    expect(deep.finish.keel).toBe(0.2);
    // a deeper keel leaves less wing
    expect(deep.wingArea).toBeLessThan(shallow.wingArea);
  });
});
