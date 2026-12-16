import { describe, expect, it } from 'vitest';
import { City, isPond } from '../src/world/layout';
import { PLACES } from '../src/world/places';
import { natureProps, MODEL_H } from '../src/world/nature';

describe('nature props', () => {
  for (const place of PLACES)
    it(`stay out of the water, buildings and avenue at ${place.id}`, () => {
      const city = new City(place);
      const props = natureProps(city);
      expect(props.length).toBeGreaterThan(40);
      expect(props.length).toBeLessThan(1500);
      const c = city.canal;
      for (const p of props) {
        expect(Number.isFinite(p.s) && p.s > 0).toBe(true);
        if (p.far) {
          // the horizon is well beyond the play area
          const d = Math.hypot(p.x - (place.kind === 'boat' && c ? c.cx : 0), p.z);
          expect(d).toBeGreaterThan(450);
          continue;
        }
        if (p.m === 'Reed001') {
          expect(c && isPond(c)).toBe(true);
          expect(city.ground(p.x, p.z).water).toBe(true);
          expect(MODEL_H.Reed001 * p.s).toBeLessThan(2.2);
          continue;
        }
        expect(city.ground(p.x, p.z).water).toBe(false);
        expect(city.roofAt(p.x, p.z)).toBe(0);
      }
    });

  it('is the same every time', () => {
    const a = natureProps(new City(PLACES[0]));
    const b = natureProps(new City(PLACES[0]));
    expect(a).toEqual(b);
  });
});
