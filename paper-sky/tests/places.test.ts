import { describe, expect, test } from 'vitest';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { ENVS } from '../src/sim/env';
import { buildPlane, Flight } from '../src/sim/plane';
import { buildBoat, Voyage } from '../src/sim/boat';
import { City, isPond, THROW_POINT, CANAL, BOAT_START } from '../src/world/layout';
import { getPlace, launchTiers, placeEnv, PLACES, placesFor } from '../src/world/places';
import { startLang } from '../src/core/i18n';

const still = { ...ENVS[0], wind: 0, gusts: 0 };
const dart = getRecipe('dart')!;
const boatRecipe = getRecipe('boat')!;

describe('launch spots', () => {
  test('there are four plane spots and four boat spots, the city first', () => {
    expect(placesFor('plane').map((p) => p.id)).toEqual(['tower', 'eiffel', 'empire', 'burj']);
    expect(placesFor('boat').map((p) => p.id)).toEqual(['canal', 'amsterdam', 'navigli', 'pond']);
    expect(getPlace('nowhere', 'plane').id).toBe('tower');
    expect(getPlace('eiffel', 'boat').id).toBe('canal');
  });

  test('the city tower is exactly the world it was before', () => {
    const c = new City();
    expect(c.throwPoint).toEqual(THROW_POINT);
    expect(c.canal).toEqual(CANAL);
    expect(c.boatStart).toEqual(BOAT_START);
  });

  test('landmark decks are thrown from their real heights', () => {
    expect(getPlace('eiffel', 'plane').deck).toBe(115);
    expect(getPlace('empire', 'plane').deck).toBe(320);
    expect(getPlace('burj', 'plane').deck).toBe(452);
    for (const p of placesFor('plane')) {
      const c = new City(p);
      expect(c.throwPoint[1]).toBeCloseTo(p.deck + 1.5, 6);
      // the hand is in the open air, just past the edge of the deck
      expect(c.solid(...c.throwPoint)).toBeNull();
      expect(c.solid(c.throwPoint[0], p.deck - 0.5, c.throwPoint[2] - 1)).not.toBeNull();
    }
  });

  test('a good dart leaves every landmark cleanly and comes down somewhere real', () => {
    for (const p of placesFor('plane')) {
      const c = new City(p);
      const f = new Flight(buildPlane(foldRecipe(dart), dart.finish!), placeEnv(still, p), c, { pos: [...c.throwPoint], dir: [0, 1], speed: 9, angle: 0 });
      f.maxT = p.maxT;
      f.advance(1.5);
      expect(f.hits, p.id).toBe(0);
      for (let i = 0; i < 4000 && f.outcome === 'flying'; i++) f.advance(0.25);
      expect(['ground', 'roof', 'water', 'timeout'], p.id).toContain(f.outcome);
      expect(f.dist, p.id).toBeGreaterThan(10);
    }
  });

  test('higher decks fly further than the city tower', () => {
    const dist = (id: string) => {
      const p = getPlace(id, 'plane');
      const c = new City(p);
      const f = new Flight(buildPlane(foldRecipe(dart), dart.finish!), placeEnv(still, p), c, { pos: [...c.throwPoint], dir: [0, 1], speed: 9, angle: 0 });
      f.maxT = p.maxT;
      for (let i = 0; i < 4000 && f.outcome === 'flying'; i++) f.advance(0.25);
      return f.dist;
    };
    expect(dist('burj')).toBeGreaterThan(dist('tower'));
  });

  test('high up there is more wind and thinner air; water spots change the current', () => {
    const e = { ...ENVS[1] };
    const burj = placeEnv(e, getPlace('burj', 'plane'));
    expect(burj.wind).toBeGreaterThan(e.wind);
    expect(burj.air).toBeLessThan(e.air);
    expect(placeEnv(e, getPlace('tower', 'plane')).wind).toBeCloseTo(e.wind, 9);
    expect(placeEnv(e, getPlace('pond', 'boat')).current).toBeLessThan(e.current * 0.2);
    expect(placeEnv(e, getPlace('canal', 'boat')).current).toBe(e.current);
  });

  test('every boat spot starts on the water and the boat floats there', () => {
    for (const p of placesFor('boat')) {
      const c = new City(p);
      const st = c.boatStart!;
      expect(c.ground(st.x, st.z).water, p.id).toBe(true);
      const v = new Voyage(buildBoat(foldRecipe(boatRecipe)), placeEnv(ENVS[0], p), c.canal!, { x: st.x, z: st.z, speed: 0.8, angle: 0 });
      v.advance(20);
      expect(v.outcome, p.id).toBe('floating');
      expect(Math.abs(v.x - c.canal!.cx)).toBeLessThanOrEqual(c.canal!.hw);
    }
  });

  test('the pond has banks all round; the canals run on', () => {
    const pond = new City(getPlace('pond', 'boat'));
    const c = pond.canal!;
    expect(isPond(c)).toBe(true);
    expect(pond.ground(c.cx, c.z1 + 5).water).toBe(false);
    expect(pond.ground(c.cx, c.z0 - 5).water).toBe(false);
    expect(pond.ground(c.cx + c.hw + 5, 0).lawn).toBe(true);
    expect(isPond(new City(getPlace('amsterdam', 'boat')).canal!)).toBe(false);
  });

  test('no building stands in the water, on the lawns, in the lake or inside a landmark', () => {
    for (const p of PLACES) {
      const c = new City(p);
      const { tiers } = launchTiers(p);
      for (const b of c.boxes) {
        if (b.kind !== 'building') continue;
        const [x0, x1, z0, z1] = [b.min[0], b.max[0], b.min[2], b.max[2]];
        if (c.canal) expect(x1 <= c.canal.cx - c.canal.hw || x0 >= c.canal.cx + c.canal.hw, `${p.id} canal`).toBe(true);
        for (const a of [...p.parks, ...p.pools]) expect(x1 <= a[0] || x0 >= a[1] || z1 <= a[2] || z0 >= a[3], `${p.id} park`).toBe(true);
        for (const t of tiers) expect(x1 <= t[0] || x0 >= t[1] || z1 <= t[2] || z0 >= t[3], `${p.id} landmark`).toBe(true);
      }
    }
  });

  test('canal houses line both banks in Amsterdam and Milan, with roofs', () => {
    for (const id of ['amsterdam', 'navigli']) {
      const c = new City(getPlace(id, 'boat'));
      expect(c.roofs.length, id).toBeGreaterThan(100);
      const cx = c.canal!.cx;
      expect(c.roofs.some((r) => r.x1 < cx)).toBe(true);
      expect(c.roofs.some((r) => r.x0 > cx)).toBe(true);
    }
  });
});

describe('language', () => {
  test('new players start in Arabic; a saved choice is kept', () => {
    expect(startLang('')).toBe('ar');
    expect(startLang('en')).toBe('en');
    expect(startLang('ar')).toBe('ar');
  });
});
