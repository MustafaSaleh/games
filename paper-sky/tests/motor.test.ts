import { describe, expect, test } from 'vitest';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { Garage, type Design, type GarageStore } from '../src/core/garage';
import { ENVS } from '../src/sim/env';
import { buildBoat } from '../src/sim/boat';
import { addedMass, clean, NO_POWER, paperMass, PowerRun, runTime, thrust, type Part, type PowerSetup } from '../src/sim/motor';
import { buildPlane, Flight } from '../src/sim/plane';
import { City } from '../src/world/layout';

const glider = getRecipe('glider')!;
const gSheet = foldRecipe(glider);
const kit = (p: Partial<PowerSetup>): PowerSetup => clean({ motors: 1, place: 'front', battery: 50, tape: 2, paper: 80, ...p });

describe('the motor kit', () => {
  test('no motor means the plane is exactly as before: one A4 sheet of 80 g paper', () => {
    const a = buildPlane(gSheet, glider.finish!);
    const b = buildPlane(gSheet, glider.finish!, NO_POWER);
    expect(a.mass).toBeCloseTo(0.005, 6);
    expect(a.parts).toEqual([]);
    expect(b.com).toEqual(a.com);
    expect(b.margin).toBe(a.margin);
  });

  test('the kit weight is added to the paper, and lighter paper weighs less', () => {
    const p = kit({});
    const m = buildPlane(gSheet, glider.finish!, p);
    expect(m.mass).toBeCloseTo(paperMass(80) + addedMass(p), 6);
    expect(paperMass(60)).toBeLessThan(paperMass(80));
    expect(addedMass(kit({ motors: 2 }))).toBeGreaterThan(addedMass(p));
    expect(addedMass(kit({ battery: 100 }))).toBeGreaterThan(addedMass(p));
  });

  test('a bigger battery runs longer, two motors drain it twice as fast', () => {
    expect(runTime(kit({ battery: 100 }))).toBeCloseTo(2 * runTime(kit({ battery: 50 })), 6);
    expect(runTime(kit({ motors: 2 }))).toBeCloseTo(runTime(kit({})) / 2, 6);
  });

  test('push falls as the plane speeds up and as the battery runs down', () => {
    expect(thrust(1, 5)).toBeLessThan(thrust(1, 0));
    expect(thrust(0.1, 0)).toBeLessThan(thrust(1, 0));
  });

  test('a motor on the nose moves the balance forward, one on the tail moves it back', () => {
    const none = buildPlane(gSheet, glider.finish!).margin;
    expect(buildPlane(gSheet, glider.finish!, kit({ place: 'front' })).margin).toBeGreaterThan(none);
    expect(buildPlane(gSheet, glider.finish!, kit({ place: 'back' })).margin).toBeLessThan(none);
  });

  test('two motors spin opposite ways, so their twist cancels', () => {
    const m = buildPlane(gSheet, glider.finish!, kit({ motors: 2, place: 'middle' }));
    const motors = m.parts.filter((p) => p.kind === 'motor');
    expect(motors.length).toBe(2);
    expect(motors[0].spin + motors[1].spin).toBe(0);
    expect(motors[0].at[0]).toBeCloseTo(-motors[1].at[0], 6);
  });

  test('a glider with two motors flies much further than without', () => {
    const c = new City();
    const fly = (p: PowerSetup) => {
      const mk = (k?: boolean[]) => buildPlane(gSheet, glider.finish!, p, k);
      const f = new Flight(mk(), ENVS[0], c, { pos: [...c.throwPoint], dir: [0, 1], speed: 9, angle: 0 }, mk);
      f.maxT = 400;
      while (f.outcome === 'flying') f.advance(0.5);
      return f;
    };
    const plain = fly(NO_POWER);
    const powered = fly(kit({ motors: 2, place: 'middle', tape: 3 }));
    expect(powered.maxDist).toBeGreaterThan(plain.maxDist * 2);
    expect(powered.power!.t).toBeGreaterThan(10);
  }, 60000);
});

describe('the tape', () => {
  const motor = (layers: number): Part => ({ kind: 'motor', at: [0, 0, 0.1], mass: 0.002, layers, prop: 1, spin: 1 });
  const battery: Part = { kind: 'battery', at: [0, 0, 0], mass: 0.0017, layers: 4, prop: 1, spin: 1 };
  const shake = (tape: 1 | 2 | 3, layers: number, secs: number) => {
    const pw = new PowerRun(kit({ tape, battery: 100 }), [motor(layers), battery]);
    for (let i = 0; i < secs * 100; i++) pw.step(0.01);
    return pw;
  };

  test('one strip on a single layer shakes loose, three strips on thick folds hold', () => {
    const weak = shake(1, 1, 60);
    expect(weak.state[0]).toBe('loose');
    expect(weak.events[0].what).toBe('loose');
    const firm = shake(3, 4, 60);
    expect(firm.state[0]).toBe('running');
  });

  test('a hard knock tears off a part that the tape only just holds', () => {
    const pw = new PowerRun(kit({ tape: 1 }), [motor(2), battery]);
    pw.step(0.01, 0);
    expect(pw.attached(0)).toBe(true);
    pw.step(0.01, 400);
    expect(pw.attached(0)).toBe(false);
  });

  test('water in the motor stops it, and a wet battery cuts every motor', () => {
    const pw = new PowerRun(kit({ tape: 3 }), [motor(4), battery]);
    pw.wetten(0, 0.7);
    pw.step(0.01);
    expect(pw.state[0]).toBe('wet');
    expect(pw.anyOn).toBe(false);
    const pw2 = new PowerRun(kit({ motors: 2, tape: 3 }), [motor(4), motor(4), battery]);
    pw2.wetten(2, 0.8);
    pw2.step(0.01);
    expect(pw2.state[2]).toBe('wet');
    expect(pw2.state[0]).toBe('cut');
    expect(pw2.state[1]).toBe('cut');
  });

  test('the battery runs flat after its run time', () => {
    const pw = new PowerRun(kit({ tape: 3, battery: 20 }), [motor(4), battery]);
    for (let i = 0; i < (pw.run + 2) * 100; i++) pw.step(0.01);
    expect(pw.state[0]).toBe('empty');
  });

  test('the boat carries its motor and battery, with tape holding them on', () => {
    const b = buildBoat(foldRecipe(getRecipe('boat')!), kit({ place: 'back' }));
    expect(b.parts.map((p) => p.kind)).toEqual(['motor', 'battery']);
    expect(b.mass).toBeCloseTo(paperMass(80) + addedMass(kit({ place: 'back' })), 6);
  });
});

describe('the garage keeps the motor setup', () => {
  test('saved with the design and read back', () => {
    let raw = '[]';
    const store: GarageStore = { read: () => JSON.parse(raw), write: (l: Design[]) => ((raw = JSON.stringify(l)), true) };
    const g = new Garage(store, () => 1);
    const s = foldRecipe(glider);
    const power = kit({ motors: 2, place: 'back', battery: 20, tape: 3, paper: 60 });
    const { design } = g.add({ name: 'Motor glider', kind: 'plane', recipeId: 'glider', offGuideAt: -1, ops: s.ops, finish: { ...glider.finish! }, paper: 'sky', power });
    expect(new Garage(store, () => 2).get(design.id)!.power).toEqual(power);
  });

  test('a broken setup is cleaned to safe values', () => {
    expect(clean({ motors: 7 as never, battery: 3 as never, place: 'up' as never })).toEqual(NO_POWER);
  });
});
