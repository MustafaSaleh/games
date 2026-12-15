import { describe, expect, test } from 'vitest';
import { foldRecipe, getRecipe, RECIPES } from '../src/fold/recipes';
import { ENVS } from '../src/sim/env';
import { buildPlane, Flight } from '../src/sim/plane';
import { City } from '../src/world/layout';

const fly = (id: string) => {
  const r = getRecipe(id)!;
  const c = new City();
  const f = new Flight(buildPlane(foldRecipe(r), r.finish!), ENVS[0], c, { pos: [...c.throwPoint], dir: [0, 1], speed: 9, angle: 0 });
  f.maxT = 200;
  let turns = 0,
    last: number | null = null;
  while (f.outcome === 'flying') {
    f.advance(0.02);
    const q = f.quat;
    const p = Math.atan2(2 * (q[0] * q[1] + q[2] * q[3]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]));
    if (last !== null) {
      let d = p - last;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      turns += d / (2 * Math.PI);
    }
    last = p;
  }
  return { f, turns };
};

describe('more paper planes', () => {
  test('six planes to pick from, each with its own guided folds and finishing touches', () => {
    const planes = RECIPES.filter((r) => r.kind === 'plane');
    expect(planes.map((r) => r.id)).toEqual(['dart', 'glider', 'nakamura', 'bulldog', 'hammer', 'stunt']);
    for (const r of planes) expect(r.finish, r.id).toBeDefined();
  });

  test('the Nakamura lock tucks only the little tip up over the corners', () => {
    const r = getRecipe('nakamura')!;
    const before = foldRecipe(r, r.steps.length - 1);
    const after = foldRecipe(r);
    expect(r.steps[r.steps.length - 1].mode).toBe('flap');
    // the sheet keeps its outline: only the small tip moved, the bottom of the sheet stayed put
    expect(after.bounds()).toEqual(before.bounds());
    expect(after.facets.length).toBeGreaterThan(before.facets.length);
  });

  test('the Nakamura lock flies further than the dart, the stunt plane loops', () => {
    const dart = fly('dart');
    const nk = fly('nakamura');
    expect(nk.f.maxDist).toBeGreaterThan(dart.f.maxDist * 1.2);
    const st = fly('stunt');
    expect(Math.abs(st.turns)).toBeGreaterThan(1.5);
    expect(Math.abs(dart.turns)).toBeLessThan(0.5);
  }, 60000);
});
