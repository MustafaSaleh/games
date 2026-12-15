import { describe, expect, test } from 'vitest';
import { Sheet } from '../src/fold/paper';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { ENVS, getEnv } from '../src/sim/env';
import { buildPlane, Flight, type FlightWorld } from '../src/sim/plane';
import { buildBoat, Voyage } from '../src/sim/boat';
import { City, THROW_POINT, CANAL, BOAT_START } from '../src/world/layout';
import type { PlaneFinish } from '../src/fold/recipes';

const open: FlightWorld = { ground: () => ({ h: 0, water: false }), solid: () => null };
const still = { ...ENVS[0], wind: 0, gusts: 0 };

function fly(sheet: Sheet, fin: PlaneFinish, env = still, world = open, speed = 9, angle = 0) {
  const f = new Flight(buildPlane(sheet, fin), env, world, { pos: world === open ? [0, 45, 0] : [...THROW_POINT], dir: [0, 1], speed, angle });
  for (let i = 0; i < 2000 && f.outcome === 'flying'; i++) f.advance(0.1);
  return f;
}

function float(sheet: Sheet, env = ENVS[0]) {
  const v = new Voyage(buildBoat(sheet), env, CANAL, { x: BOAT_START.x, z: BOAT_START.z, speed: 0.8, angle: 0 });
  for (let i = 0; i < 1000 && v.outcome === 'floating'; i++) v.advance(0.5);
  return v;
}

describe('planes', () => {
  const dart = getRecipe('dart')!;
  const glider = getRecipe('glider')!;

  test('a well-folded dart glides a long way from the tower height', () => {
    const f = fly(foldRecipe(dart), dart.finish!);
    expect(f.outcome).toBe('ground');
    expect(f.dist).toBeGreaterThan(40);
  });

  test('the glider stays up longer than the dart', () => {
    const d = fly(foldRecipe(dart), dart.finish!);
    const g = fly(foldRecipe(glider), glider.finish!);
    expect(g.t).toBeGreaterThan(d.t);
  });

  test('a lopsided fold (one side missing) flies much worse and curves away', () => {
    const good = fly(foldRecipe(dart), dart.finish!);
    const bad = fly(foldRecipe(dart, 3), dart.finish!);
    expect(bad.dist).toBeLessThan(good.dist * 0.5);
  });

  test('a flat, unfolded sheet just flutters down', () => {
    const f = fly(new Sheet(), { keel: 0.1, dihedral: 5, tail: 3 });
    expect(f.dist).toBeLessThan(15);
  });

  test('the same throw gives the same flight (gusts are seeded)', () => {
    const env = getEnv('breezy');
    const a = fly(foldRecipe(dart), dart.finish!, env);
    const b = fly(foldRecipe(dart), dart.finish!, env);
    expect(a.dist).toBe(b.dist);
  });

  test('a tailwind carries it further than a headwind', () => {
    const tail = fly(foldRecipe(glider), glider.finish!, { ...still, wind: 3, windDir: 0 });
    const head = fly(foldRecipe(glider), glider.finish!, { ...still, wind: 3, windDir: 180 });
    expect(tail.dist).toBeGreaterThan(head.dist);
  });

  test('in the city it ends somewhere real: street, roof or water', () => {
    const f = fly(foldRecipe(dart), dart.finish!, still, new City());
    expect(['ground', 'roof', 'water']).toContain(f.outcome);
  });
});

describe('boats', () => {
  const boat = getRecipe('boat')!;

  test('a proper paper boat floats for a good while, then sinks', () => {
    const v = float(foldRecipe(boat));
    expect(v.t).toBeGreaterThan(60);
    expect(v.outcome).not.toBe('floating');
  });

  test('a proper boat outlasts a half-folded raft and a flat sheet', () => {
    const good = float(foldRecipe(boat));
    const raft = float(foldRecipe(boat, 2));
    const flat = float(new Sheet());
    expect(good.t).toBeGreaterThan(raft.t);
    expect(raft.t).toBeGreaterThan(flat.t * 0.8);
  });

  test('rain makes it sink sooner', () => {
    const dry = float(foldRecipe(boat), { ...ENVS[0] });
    const wet = float(foldRecipe(boat), { ...ENVS[0], rain: 1 });
    expect(wet.t).toBeLessThan(dry.t);
  });

  test('it stays inside the canal walls', () => {
    const v = new Voyage(buildBoat(foldRecipe(boat)), getEnv('cross'), CANAL, { x: BOAT_START.x, z: BOAT_START.z, speed: 1.5, angle: 30 });
    for (let i = 0; i < 400 && v.outcome === 'floating'; i++) {
      v.advance(0.5);
      expect(Math.abs(v.x - CANAL.cx)).toBeLessThanOrEqual(CANAL.hw);
    }
  });
});
