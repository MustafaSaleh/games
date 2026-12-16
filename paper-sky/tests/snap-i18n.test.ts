import { describe, expect, test } from 'vitest';
import { gridPercent, gridSnap } from '../src/fold/snap';
import { snapKeel } from '../src/fold/wings';
import { AR } from '../src/core/lang-ar';
import { fill, hasTranslation } from '../src/core/i18n';
import { RECIPES } from '../src/fold/recipes';
import { ENVS, GRAVITY_PRESETS } from '../src/sim/env';
import { PAPERS } from '../src/render/paperMesh';
import { TRACKS } from '../src/core/music';
import { PLACES } from '../src/world/places';
import gameSrc from '../src/game.ts?raw';
import mainSrc from '../src/main.ts?raw';
import i18nSrc from '../src/core/i18n.ts?raw';
import planeSrc from '../src/sim/plane.ts?raw';
import crowdSrc from '../src/world/crowd.ts?raw';

const H = Math.SQRT2;

describe('folds settle on every 5% of the sheet', () => {
  test('near the middle snaps to the exact centre (50%)', () => {
    expect(gridSnap([0.012, 0.03])).toEqual([0, 0]);
    expect(gridPercent(gridSnap([-0.018, -0.02]))).toEqual([50, 50]);
  });

  test('every point lands on a 5% step of width and height', () => {
    for (let i = 0; i < 200; i++) {
      const p: [number, number] = [Math.random() * 1.2 - 0.6, Math.random() * 1.6 - 0.8];
      const g = gridSnap(p);
      const [px, py] = gridPercent(g);
      expect(Math.abs(px / 5 - Math.round(px / 5))).toBeLessThan(1e-6);
      expect(Math.abs(py / 5 - Math.round(py / 5))).toBeLessThan(1e-6);
      // never moves the point more than half a step
      expect(Math.abs(g[0] - p[0])).toBeLessThanOrEqual(0.025 + 1e-9);
      expect(Math.abs(g[1] - p[1])).toBeLessThanOrEqual((H * 0.05) / 2 + 1e-9);
    }
  });

  test('corners and edges are on the grid', () => {
    expect(gridSnap([-0.49, H / 2 - 0.01])).toEqual([-0.5, Math.round((H / 2) * 1e9) / 1e9]);
    expect(gridPercent(gridSnap([0.26, 0]))).toEqual([75, 50]);
  });

  test('the wing crease snaps to 5% steps too, or to the recommended one', () => {
    expect(snapKeel(0.07, null)).toBe(0.05);
    expect(snapKeel(0.08, null)).toBe(0.1);
    expect(snapKeel(0.125, 0.12)).toBe(0.12);
  });
});

describe('Arabic', () => {
  const src = [gameSrc, mainSrc, i18nSrc].join('\n');
  const literals = [...src.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*?)\1/g)].map((m) => m[2].replace(/\\'/g, "'"));
  const camera = ['Chase camera', 'Side camera', 'Tower camera', 'Follow camera', 'Bridge camera', 'Wide camera behind', 'Friends camera'];
  // what people in the street shout: the lists inside say(pick(…)) and push({ say: pick(…) })
  const shouts: string[] = [...crowdSrc.matchAll(/pick\([^,]+,\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']*)'/g)].map((q) => q[1]));
  const planeNotes = [...planeSrc.matchAll(/text: '([^']+)'/g)].map((m) => m[1]);
  const data = [
    ...RECIPES.flatMap((r) => [r.name, r.blurb, ...r.steps.map((s) => s.text), ...(r.open ?? []).map((o) => o.text)]),
    ...ENVS.flatMap((e) => [e.name, e.desc]),
    'Your lab',
    'Changed in the weather lab.',
    ...GRAVITY_PRESETS.map((g) => g.name),
    ...PAPERS.map((p) => p.name),
    ...TRACKS.map((tr) => tr.name),
    ...camera,
    ...shouts,
    ...planeNotes,
    ...PLACES.flatMap((p) => [p.name, p.where, p.desc, p.waterName, ...(p.arrive ? [p.arrive.head, p.arrive.sub] : [])]),
  ];

  test('the game asks for a good number of texts', () => {
    expect(literals.length).toBeGreaterThan(150);
    expect(planeNotes.length).toBeGreaterThan(8);
    expect(shouts.length).toBeGreaterThan(14);
  });

  test('every text on screen has an Arabic translation', () => {
    const missing = [...new Set([...literals, ...data])].filter((k) => !hasTranslation(k, 'ar'));
    expect(missing).toEqual([]);
  });

  test('translations keep every {value} and add none', () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [en, ar] of Object.entries(AR)) expect(vars(ar), en).toEqual(vars(en));
  });

  test('translations are really Arabic, with no leftovers', () => {
    const used = new Set([...literals, ...data]);
    for (const [en, ar] of Object.entries(AR)) {
      expect(/[؀-ۿ]/.test(ar), en).toBe(true);
      expect(used.has(en), `unused: ${en}`).toBe(true);
    }
  });

  test('values are filled in', () => {
    expect(fill(AR['Fold {n} of {total}: {text}'], { n: 2, total: 4, text: 'x' })).toBe('الطيّة 2 من 4: x');
  });
});
