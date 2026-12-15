import { describe, expect, test } from 'vitest';
import { footprintIoU, polyArea, current, Sheet } from '../src/fold/paper';
import { foldRecipe, matchesStep, RECIPES, targetRaster } from '../src/fold/recipes';
import { buildBoat } from '../src/sim/boat';

const area = (s: Sheet) => s.facets.reduce((a, f) => a + Math.abs(polyArea(current(f))), 0);

describe('folding', () => {
  test('a fold keeps all the paper (area is conserved)', () => {
    const s = new Sheet();
    const a0 = area(s);
    s.fold([-0.5, Math.SQRT2 / 2], [0, Math.SQRT2 / 2 - 0.5]);
    s.fold([0.3, -0.7], [0.1, 0.2]);
    expect(area(s)).toBeCloseTo(a0, 6);
  });

  test('folding in half halves the footprint and doubles the layers', () => {
    const s = new Sheet();
    s.fold([0, Math.SQRT2 / 2], [0, -Math.SQRT2 / 2]);
    const b = s.bounds();
    expect(b.maxY - b.minY).toBeCloseTo(Math.SQRT2 / 2, 6);
    expect(s.top).toBe(1);
  });

  test('undo goes back one fold', () => {
    const s = new Sheet();
    s.fold([-0.5, 0.7], [0, 0.2]);
    s.undo();
    expect(s.steps).toBe(0);
    expect(s.facets.length).toBe(1);
  });

  test('a fold that misses the paper does nothing', () => {
    const s = new Sheet();
    expect(s.fold([3, 3], [2.5, 3])).toBeNull();
    expect(s.steps).toBe(0);
  });

  test('every recipe folds to a symmetric shape', () => {
    for (const r of RECIPES) {
      const s = foldRecipe(r);
      const b = s.bounds();
      expect(b.minX + b.maxX, r.id).toBeCloseTo(0, 5);
      expect(s.steps).toBe(r.steps.length);
    }
  });

  test('a drag near a recipe step counts as that step', () => {
    const st = RECIPES[0].steps[0];
    expect(matchesStep(st, [st.a[0] + 0.05, st.a[1] - 0.03], [st.b[0] - 0.06, st.b[1]])).toBe(true);
    expect(matchesStep(st, [0.4, 0], st.b)).toBe(false);
  });

  test('the boat recipe is recognised as a boat; a dart is not', () => {
    const boat = buildBoat(foldRecipe(RECIPES.find((r) => r.id === 'boat')!));
    expect(boat.isBoat).toBe(true);
    expect(boat.quality).toBeGreaterThan(0.9);
    const dart = buildBoat(foldRecipe(RECIPES[0]));
    expect(dart.isBoat).toBe(false);
    const boatR = RECIPES.find((r) => r.id === 'boat')!;
    expect(footprintIoU(foldRecipe(boatR, 2).raster(1 / 48), targetRaster(boatR))).toBeLessThan(0.72);
  });
});
