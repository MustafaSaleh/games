import { describe, expect, it } from 'vitest';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { ENVS } from '../src/sim/env';
import { buildPlane, Flight, type FlightWorld } from '../src/sim/plane';
import { City } from '../src/world/layout';
import { Crowd } from '../src/world/crowd';
import { PLACES } from '../src/world/places';

const still = { ...ENVS[0], wind: 0, gusts: 0 };

describe('people in the city', () => {
  for (const place of PLACES) {
    it(`${place.id}: friends at the launch and people walking about, all on dry ground`, () => {
      const city = new City(place);
      const crowd = new Crowd(city, place.seed);
      const friends = crowd.people.filter((p) => p.role === 'friend');
      expect(friends.length).toBeGreaterThanOrEqual(2);
      expect(crowd.people.length - friends.length).toBeGreaterThanOrEqual(20);
      for (const p of crowd.people) if (p.role !== 'friend') expect(crowd.walkable(p.x, p.z)).toBe(true);
      // friends stand on the deck next to the throw, not in mid-air
      if (place.kind === 'plane') for (const f of friends) expect(Math.abs(f.y - (city.throwPoint[1] - 1.5))).toBeLessThan(0.4);
      // a minute of strolling keeps everyone on dry ground
      for (let i = 0; i < 600; i++) crowd.update(0.1, null);
      for (const p of crowd.people) if (p.role !== 'friend') expect(crowd.walkable(p.x, p.z)).toBe(true);
    });
  }

  it('a plane flying close makes them look round and shout', () => {
    const city = new City(PLACES[0]);
    const crowd = new Crowd(city, 1);
    const p = crowd.people.find((q) => q.role === 'walker')!;
    const far = crowd.update(0.1, { kind: 'plane', pos: [p.x + 30, p.y + 2, p.z], live: true });
    expect(far.some((s) => crowd.people[s.i] === p)).toBe(false);
    crowd.update(0.1, { kind: 'plane', pos: [p.x + 6, p.y + 2, p.z], live: true });
    expect(p.mood).toBe('look');
    const near = crowd.update(0.1, { kind: 'plane', pos: [p.x + 1.5, p.y + 1.8, p.z], live: true });
    expect(p.mood).toBe('shout');
    expect(near.some((s) => crowd.people[s.i] === p)).toBe(true);
    // they shout once, not every frame
    const again = crowd.update(0.1, { kind: 'plane', pos: [p.x + 1.4, p.y + 1.8, p.z], live: true });
    expect(again.some((s) => crowd.people[s.i] === p)).toBe(false);
  });

  it('people by the water watch the boat, point, then jump as it passes', () => {
    const place = PLACES.find((q) => q.id === 'canal')!;
    const city = new City(place);
    const crowd = new Crowd(city, 3);
    const p = crowd.people.find((q) => q.role === 'water')!;
    const c = city.canal!;
    const boat = (dz: number) => ({ kind: 'boat' as const, pos: [c.cx, c.level, p.z + dz] as [number, number, number], live: true });
    crowd.update(0.1, boat(-25));
    expect(p.mood).toBe('watch');
    crowd.update(0.1, boat(-12));
    expect(p.mood).toBe('point');
    const sh = crowd.update(0.1, boat(-3));
    expect(p.mood).toBe('jump');
    expect(sh.some((s) => crowd.people[s.i] === p)).toBe(true);
    let top = 0;
    for (let i = 0; i < 10; i++) {
      crowd.update(0.05, boat(-2));
      top = Math.max(top, p.hop);
    }
    expect(top).toBeGreaterThan(0.2);
  });

  it('the friends cheer the throw and then follow the plane', () => {
    const city = new City(PLACES[0]);
    const crowd = new Crowd(city, 2);
    const sh = crowd.launch();
    expect(sh.length).toBe(1);
    const f = crowd.people.filter((p) => p.role === 'friend');
    expect(f.every((p) => p.mood === 'cheer')).toBe(true);
    for (let i = 0; i < 30; i++) crowd.update(0.1, { kind: 'plane', pos: [0, 40, 60], live: true });
    expect(f.every((p) => p.mood === 'watch' && p.look)).toBe(true);
  });

  it('a plane that flies into a person bounces off them', () => {
    const city = new City(PLACES[0]);
    const crowd = new Crowd(city, 5);
    const p = crowd.people.find((q) => q.role === 'walker')!;
    p.mood = 'idle';
    p.t = 99;
    const world: FlightWorld = { ground: (x, z) => city.ground(x, z), solid: (x, y, z) => city.solid(x, y, z) ?? crowd.solid(x, y, z) };
    const r = getRecipe('dart')!;
    const f = new Flight(buildPlane(foldRecipe(r), r.finish!), still, world, { pos: [p.x, p.y + 1.3, p.z - 3], dir: [0, 1], speed: 6, angle: 0 }, undefined);
    for (let i = 0; i < 400 && f.outcome === 'flying'; i++) f.advance(0.02);
    expect(f.people).toBeGreaterThan(0);
    expect(f.pos[2]).toBeLessThan(p.z + 1.5);
  });
});
