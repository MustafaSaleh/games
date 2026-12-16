import { describe, expect, test } from 'vitest';
import { Sheet } from '../src/fold/paper';
import { foldRecipe, getRecipe, RECIPES } from '../src/fold/recipes';
import { getEnv } from '../src/sim/env';
import { buildBoat, Voyage } from '../src/sim/boat';
import { CANAL, BOAT_START } from '../src/world/layout';
import { hullMesh } from '../src/render/paperMesh';
import * as THREE from 'three';

const HT = Math.SQRT2 / 2;
const boats = RECIPES.filter((r) => r.kind === 'boat');

function sail(id: string, env: string) {
  const v = new Voyage(buildBoat(foldRecipe(getRecipe(id)!)), getEnv(env as never), CANAL, { x: BOAT_START.x, z: BOAT_START.z, speed: 0.8, angle: 0 });
  let roll = 0;
  for (let i = 0; i < 1000 && v.outcome === 'floating'; i++) {
    v.advance(0.5);
    roll = Math.max(roll, Math.abs(v.roll));
  }
  return { v, roll };
}

describe('the paper boat', () => {
  const boat = getRecipe('boat')!;

  test('folds like the real one: half, two corners, front brim, turn over, back brim', () => {
    expect(boat.steps.map((s) => (s.turn ? 'turn' : (s.mode ?? 'all')))).toEqual(['all', 'all', 'all', 'flap', 'turn', 'flap']);
    // the hat: as wide as the sheet, half a sheet width tall
    const b = foldRecipe(boat).bounds();
    expect(b.maxX - b.minX).toBeCloseTo(1, 3);
    expect(b.maxY - b.minY).toBeCloseTo(0.5, 3);
  });

  test('each brim takes only its own layer: after the front brim, the back strip still hangs down', () => {
    const s = foldRecipe(boat, 4);
    expect(s.bounds().minY).toBeCloseTo(-HT, 3);
    expect(foldRecipe(boat, 6).bounds().minY).toBeCloseTo(-0.5, 3);
  });

  test('then opens up in pictures: square, triangle, square, boat', () => {
    expect(boat.open!.map((o) => o.pic)).toEqual(['hat-square', 'triangle', 'square-small', 'boat']);
  });

  test('an A4 boat is about 15 cm long and 4 cm deep, with the sail on top', () => {
    const m = buildBoat(foldRecipe(boat));
    expect(m.hull).toBe('classic');
    expect(m.L).toBeGreaterThan(0.13);
    expect(m.L).toBeLessThan(0.17);
    expect(m.D).toBeGreaterThan(0.03);
    expect(m.B / m.L).toBeLessThan(0.45);
  });
});

describe('more boats', () => {
  test('there are four, each with guided folds, pictures to open it and a hull', () => {
    expect(boats.map((r) => r.id)).toEqual(['boat', 'sampan', 'punt', 'duck']);
    for (const r of boats) {
      expect(r.open?.length).toBeGreaterThan(0);
      expect(r.hull).toBeTruthy();
    }
  });

  test('every fold of every boat moves paper', () => {
    for (const r of boats) {
      const s = new Sheet();
      for (const st of r.steps) {
        if (st.turn) s.flip();
        else expect(s.fold(st.a, st.b, st.mode ?? 'all'), `${r.id}: ${st.text}`).not.toBeNull();
      }
    }
  });

  test('each one is recognised as itself, and planes and a flat sheet are not boats', () => {
    for (const r of boats) {
      const m = buildBoat(foldRecipe(r));
      expect(m.isBoat).toBe(true);
      expect(m.recipeId).toBe(r.id);
      expect(m.quality).toBeGreaterThan(0.9);
    }
    for (const r of RECIPES.filter((r) => r.kind === 'plane')) expect(buildBoat(foldRecipe(r)).isBoat, r.id).toBe(false);
    expect(buildBoat(new Sheet()).isBoat).toBe(false);
  });

  test('each behaves its own way on the water', () => {
    const m = (id: string) => buildBoat(foldRecipe(getRecipe(id)!));
    // the duck's neck and the boat's sail catch the wind; the low punt and sampan hardly do
    expect(m('duck').windage).toBeGreaterThan(m('boat').windage);
    expect(m('boat').windage).toBeGreaterThan(m('sampan').windage);
    expect(m('sampan').windage).toBeGreaterThan(m('punt').windage);
    // covered ends: the sampan lasts longest in calm water; the punt's pinched corners leak
    const calm = Object.fromEntries(boats.map((r) => [r.id, sail(r.id, 'calm').v.t]));
    expect(calm.sampan).toBeGreaterThan(calm.boat);
    expect(calm.punt).toBeLessThan(calm.boat);
    // the wide, flat punt rocks far less in a crosswind than the narrow paper boat
    expect(sail('punt', 'cross').roll).toBeLessThan(sail('boat', 'cross').roll * 0.6);
    // the box pushes more water: slower down the canal in the first minute than the sampan
    const d = (id: string) => {
      const v = new Voyage(m(id), getEnv('calm'), CANAL, { x: BOAT_START.x, z: BOAT_START.z, speed: 0.8, angle: 0 });
      v.advance(60);
      return v.dist;
    };
    expect(d('punt')).toBeLessThan(d('sampan'));
  });

  test('each hull builds as a 3D model about as long as the boat', () => {
    for (const r of boats) {
      const m = buildBoat(foldRecipe(r));
      const g = hullMesh(r.hull!.shape, m.L, m.B, m.D, new THREE.MeshBasicMaterial());
      const box = new THREE.Box3().setFromObject(g);
      expect(box.max.z - box.min.z).toBeGreaterThan(m.L * 0.9);
      expect(box.max.z - box.min.z).toBeLessThan(m.L * 1.3);
      expect(g.getObjectByName('bilge')).toBeTruthy();
    }
  });
});
