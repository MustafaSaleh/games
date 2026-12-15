import { describe, expect, test } from 'vitest';
import { Sheet, type FoldOp } from '../src/fold/paper';
import { foldRecipe, getRecipe } from '../src/fold/recipes';
import { cleanName, Garage, sheetFromDesign, type Design, type GarageStore } from '../src/core/garage';

/** a store that keeps what it is given, like localStorage would (as JSON) */
function memoryStore(start: unknown = []): GarageStore & { raw: string } {
  const st = {
    raw: JSON.stringify(start),
    read: () => JSON.parse(st.raw) as unknown,
    write: (list: Design[]) => {
      st.raw = JSON.stringify(list);
      return true;
    },
  };
  return st;
}

let clock = 1_000;
const now = () => (clock += 1000);

const dart = getRecipe('dart')!;
const sameShape = (a: Sheet, b: Sheet) => JSON.stringify(a.raster(1 / 40)) === JSON.stringify(b.raster(1 / 40));

function dartInput(name = 'My dart') {
  const s = foldRecipe(dart);
  return { name, kind: 'plane' as const, recipeId: 'dart', offGuideAt: -1, ops: s.ops, finish: { ...dart.finish! }, paper: 'sky' };
}

describe('the sheet remembers its moves', () => {
  test('folds and turns are logged, undo takes the last one off, start over clears them', () => {
    const s = new Sheet();
    s.fold([-0.5, Math.SQRT2 / 2], [0, Math.SQRT2 / 2 - 0.5]);
    s.flip();
    s.fold([0.3, 0], [0, 0], 'flap');
    expect(s.ops.map((o) => o.t)).toEqual(['fold', 'flip', 'fold']);
    expect(s.ops[2]).toMatchObject({ t: 'fold', mode: 'flap' });
    s.undo();
    expect(s.ops.map((o) => o.t)).toEqual(['fold', 'flip']);
    s.reset();
    expect(s.ops).toEqual([]);
  });

  test('a fold that moves nothing is not logged', () => {
    const s = new Sheet();
    s.fold([2, 0], [1.9, 0]); // the crease misses the paper
    expect(s.ops).toEqual([]);
  });

  test('replaying the moves gives the same folded shape', () => {
    const s = foldRecipe(getRecipe('glider')!);
    s.flip();
    s.fold([0.1, -0.4], [0.1, -0.1], 'flap');
    const again = Sheet.fromOps(s.ops);
    expect(again.steps).toBe(s.steps);
    expect(sameShape(again, s)).toBe(true);
    expect(again.facets.length).toBe(s.facets.length);
  });

  test('the logged moves are copies (changing them does not change the sheet)', () => {
    const s = foldRecipe(dart);
    const ops = s.ops as Extract<FoldOp, { t: 'fold' }>[];
    ops[0].a[0] = 99;
    expect((s.ops[0] as Extract<FoldOp, { t: 'fold' }>).a[0]).not.toBe(99);
  });
});

describe('the garage', () => {
  test('save, then load it back from storage in a new session', () => {
    const store = memoryStore();
    const g = new Garage(store, now);
    const { design, stored } = g.add(dartInput());
    expect(stored).toBe(true);
    expect(g.count).toBe(1);

    const later = new Garage(store, now);
    const d = later.get(design.id)!;
    expect(d.name).toBe('My dart');
    expect(d.kind).toBe('plane');
    expect(d.recipeId).toBe('dart');
    expect(d.paper).toBe('sky');
    expect(d.finish).toEqual(dart.finish);
    expect(sameShape(sheetFromDesign(d), foldRecipe(dart))).toBe(true);
  });

  test('newest first, and names are tidied', () => {
    const g = new Garage(memoryStore(), now);
    g.add(dartInput('  first   one '));
    g.add(dartInput(''));
    const all = g.all();
    expect(all[0].name).toBe('My design');
    expect(all[1].name).toBe('first one');
    expect(cleanName('x'.repeat(80)).length).toBe(40);
  });

  test('clone makes an independent copy under a new name', () => {
    const store = memoryStore();
    const g = new Garage(store, now);
    const { design: orig } = g.add({ ...dartInput('Dart'), best: { score: 30, env: 'calm' } });
    const copy = g.clone(orig.id, 'Dart, longer wings')!;
    expect(copy.id).not.toBe(orig.id);
    expect(copy.name).toBe('Dart, longer wings');
    expect(copy.from).toBe(orig.id);
    expect(copy.best).toBeNull();
    expect(copy.ops).toEqual(orig.ops);

    // change the copy: one more fold, deeper keel
    const s = sheetFromDesign(copy);
    s.fold([0, -0.7], [0, -0.5]);
    g.update(copy.id, { ops: s.ops, finish: { ...copy.finish, keel: 0.15 } });

    const again = new Garage(store, now);
    expect(again.get(orig.id)!.ops.length).toBe(4);
    expect(again.get(orig.id)!.finish.keel).toBe(dart.finish!.keel);
    expect(again.get(orig.id)!.best?.score).toBe(30);
    expect(again.get(copy.id)!.ops.length).toBe(5);
    expect(again.get(copy.id)!.finish.keel).toBe(0.15);
  });

  test('a copy with no name given gets a free one', () => {
    const g = new Garage(memoryStore(), now);
    const { design } = g.add(dartInput('Dart'));
    expect(g.clone(design.id)!.name).toBe('Dart copy');
    expect(g.clone(design.id)!.name).toBe('Dart copy 2');
    expect(g.freeName('Dart')).toBe('Dart 2');
  });

  test('changing the folds clears the old best; a better result is kept', () => {
    const g = new Garage(memoryStore(), now);
    const { design } = g.add({ ...dartInput(), best: { score: 20, env: 'calm' } });
    expect(g.recordResult(design.id, 15, 'calm')).toBe(false);
    expect(g.recordResult(design.id, 25, 'breezy')).toBe(true);
    expect(g.get(design.id)!.best).toEqual({ score: 25, env: 'breezy' });
    g.update(design.id, { paper: 'mint' });
    expect(g.get(design.id)!.best?.score).toBe(25);
    g.update(design.id, { ops: [...design.ops, { t: 'flip' }] });
    expect(g.get(design.id)!.best).toBeNull();
  });

  test('rename and delete', () => {
    const store = memoryStore();
    const g = new Garage(store, now);
    const a = g.add(dartInput('A')).design;
    const b = g.add(dartInput('B')).design;
    g.rename(a.id, 'Alpha');
    expect(g.get(a.id)!.name).toBe('Alpha');
    expect(g.remove(b.id)).toBe(true);
    expect(g.remove(b.id)).toBe(false);
    const again = new Garage(store, now);
    expect(again.all().map((d) => d.name)).toEqual(['Alpha']);
  });

  test('broken or strange saved data is skipped, not a crash', () => {
    const good = new Garage(memoryStore(), now).add(dartInput('Good')).design;
    const store = memoryStore([
      good,
      null,
      { id: 'x', name: 'No ops', kind: 'plane', finish: { keel: 0.1, dihedral: 5, tail: 5 } },
      { ...good, id: 'y', kind: 'rocket' },
      { ...good, id: 'z', ops: [{ t: 'fold', a: [0, 'a'], b: [0, 0], mode: 'all' }] },
      'hello',
    ]);
    const g = new Garage(store, now);
    expect(g.all().map((d) => d.name)).toEqual(['Good']);
    expect(new Garage(memoryStore({ not: 'a list' }), now).count).toBe(0);
  });

  test('a store that cannot keep it says so', () => {
    const g = new Garage({ read: () => [], write: () => false }, now);
    expect(g.add(dartInput()).stored).toBe(false);
    expect(g.count).toBe(1);
  });
});
