import { describe, expect, it } from 'vitest';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { ENVS } from '../src/sim/env';
import { addImpact, buildPlane, damagedModel, damageLevel, Flight, NO_DAMAGE, type Damage, type FlightWorld, type PlaneModel } from '../src/sim/plane';

const still = { ...ENVS[0], wind: 0, gusts: 0 };
const open: FlightWorld = { ground: () => ({ h: 0, water: false }), solid: () => null };
const dart = (): PlaneModel => {
  const r = getRecipe('dart')!;
  return buildPlane(foldRecipe(r), r.finish!);
};
const fresh = (): Damage => ({ ...NO_DAMAGE, wings: [0, 0] });
/** a head-on or slanted knock on the nose at speed v, angle a from the wall (90 = straight in) */
function knock(m: PlaneModel, v: number, a = 90): Damage {
  const d = fresh();
  const r = (a * Math.PI) / 180;
  addImpact(m, d, 'nose', v * Math.sin(r), v * Math.cos(r), 1);
  return d;
}
function fly(m: PlaneModel, world = open): Flight {
  const f = new Flight(m, still, world, { pos: [0, 45, 0], dir: [0, 1], speed: 9, angle: 0 }, undefined);
  for (let i = 0; i < 3000 && f.outcome === 'flying'; i++) f.advance(0.1);
  return f;
}

describe('crash damage', () => {
  it('a soft touch does nothing, a glancing one only bends, a hard head-on one crumples, a very hard one wrecks', () => {
    const m = dart();
    expect(damageLevel(knock(m, 1), m.length)).toBe('none');
    const glance = knock(m, 9, 20);
    expect(damageLevel(glance, m.length)).toBe('bent');
    expect(Math.abs(glance.yaw)).toBeGreaterThan(0.02);
    expect(damageLevel(knock(m, 6), m.length)).toBe('crumpled');
    expect(damageLevel(knock(m, 14), m.length)).toBe('wrecked');
  });

  it('crumples more the faster it hits', () => {
    const m = dart();
    const c = [3, 5, 8, 11].map((v) => knock(m, v).crumple);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThan(c[i - 1]);
  });

  it('heavier paper and a thicker nose crumple less', () => {
    const m = dart();
    const base = knock(m, 7).crumple;
    expect(knock({ ...m, power: { ...m.power, paper: 160 } }, 7).crumple).toBeLessThan(base * 0.75);
    expect(knock({ ...m, noseLayers: m.noseLayers * 2 }, 7).crumple).toBeLessThan(base * 0.75);
  });

  it('a damaged plane flies shorter, and a bent wing tip makes it drift', () => {
    const m = dart();
    const clean = fly(m);
    const crushed = fly(damagedModel(m, knock(m, 7)));
    expect(crushed.dist).toBeLessThan(clean.dist * 0.8);
    const bent = fly(damagedModel(m, { ...fresh(), wings: [0.35, 0] }));
    expect(Math.abs(bent.pos[0])).toBeGreaterThan(Math.abs(clean.pos[0]) + 3);
    // a small bend curves it, it does not spin it down
    expect(bent.dist).toBeGreaterThan(clean.dist * 0.6);
  });

  it('flying into a wall records the knock and dents the paper', () => {
    const wall: FlightWorld = {
      ground: () => ({ h: 0, water: false }),
      solid: (x, y, z) => (z > 2.5 && z < 8 && y < 80 && Math.abs(x) < 50 ? { min: [-50, 0, 2.5], max: [50, 80, 8] } : null),
    };
    const f = fly(dart(), wall);
    const air = f.impacts.filter((i) => !i.ground && i.energy > 0);
    expect(air.length).toBeGreaterThan(0);
    expect(air[0].part).toBe('nose');
    expect(f.damageLevel).not.toBe('none');
  });

  it('landing in water does no damage', () => {
    const lake: FlightWorld = { ground: () => ({ h: 0, water: true }), solid: () => null };
    const f = fly(dart(), lake);
    expect(f.outcome).toBe('water');
    expect(f.impacts.length).toBe(0);
    expect(f.damageLevel).toBe('none');
  });

  it('an ordinary glide landing on grass at most bends the nose', () => {
    const grass: FlightWorld = { ground: () => ({ h: 0, water: false, lawn: true }) as { h: number; water: boolean }, solid: () => null };
    const f = fly(dart(), grass);
    expect(['none', 'bent']).toContain(f.damageLevel);
  });
});
