import { Sheet, type FoldMode, type Raster, type V2 } from './paper';

/** A4 portrait: 1 × √2 sheet widths; half height */
const HT = Math.SQRT2 / 2;

export type ShapeKind = 'plane' | 'boat';

export interface FoldStep {
  /** bring this point of the paper … */
  a: V2;
  /** … onto this point */
  b: V2;
  text: string;
  /** 'flap': only the flap grabbed at A moves (a lock tucked over the folds) */
  mode?: FoldMode;
}

export interface PlaneFinish {
  /** half-width of the keel (centre fold to the wing folds), sheet widths */
  keel: number;
  /** wing angle above flat, degrees */
  dihedral: number;
  /** trailing-edge bend up, degrees (paper "elevator") */
  tail: number;
}

export interface Recipe {
  id: string;
  name: string;
  kind: ShapeKind;
  blurb: string;
  steps: FoldStep[];
  /** recommended last touch for planes */
  finish?: PlaneFinish;
  /** card colours */
  colors: [string, string];
}

export const RECIPES: Recipe[] = [
  {
    id: 'dart',
    name: 'Paper Dart',
    kind: 'plane',
    blurb: 'The classic jet. Narrow and fast, it likes a hard throw.',
    colors: ['#4aa3ff', '#1d4f99'],
    steps: [
      { a: [-0.5, HT], b: [0, HT - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HT], b: [0, HT - 0.5], text: 'Now the top-right corner to the centre line.' },
      { a: [-0.5, HT - 0.5], b: [0, 0], text: 'Fold the new left edge onto the centre line.' },
      { a: [0.5, HT - 0.5], b: [0, 0], text: 'Same on the right. A sharp nose!' },
    ],
    finish: { keel: 0.13, dihedral: 8, tail: 8 },
  },
  {
    id: 'glider',
    name: 'Long Glider',
    kind: 'plane',
    blurb: 'Blunt, locked nose and wide wings. Slow, floaty and far.',
    colors: ['#7bd88f', '#2f7a45'],
    steps: [
      { a: [-0.5, HT], b: [0, HT - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HT], b: [0, HT - 0.5], text: 'Now the top-right corner to the centre line.' },
      { a: [0, HT], b: [0, -0.05], text: 'Fold the tip down, just past the middle of the sheet.' },
      { a: [-(HT - (HT - 0.05) / 2), (HT - 0.05) / 2], b: [0, -0.05], text: 'Fold the top-left corner to the centre, over the tip.' },
      { a: [HT - (HT - 0.05) / 2, (HT - 0.05) / 2], b: [0, -0.05], text: 'And the top-right corner. The tip locks the folds.' },
    ],
    finish: { keel: 0.09, dihedral: 6, tail: 9 },
  },
  {
    id: 'boat',
    name: 'Paper Boat',
    kind: 'boat',
    blurb: 'Fold a hat, open it into a boat and let the canal take it.',
    colors: ['#ffb52e', '#c2541c'],
    steps: [
      { a: [0, HT], b: [0, -HT], text: 'Fold the sheet in half: top edge down to the bottom edge.' },
      { a: [-0.5, 0], b: [0, -0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, 0], b: [0, -0.5], text: 'And the top-right corner. It looks like a roof.' },
      { a: [0, -HT], b: [0, -1 + HT], text: 'Fold the bottom strip up over the triangle. A hat!' },
    ],
  },
];

/** Nakamura lock: the nose is folded far down, then a little tip locks the corner folds */
const NK_TIP = -0.42;
const NK_C = (HT + NK_TIP) / 2;
/** hammerhead: two bands folded down make a heavy, layered nose */
const HH_C = HT - 0.15 - 0.15;

const PLANES_MORE: Recipe[] = [
  {
    id: 'nakamura',
    name: 'Nakamura Lock',
    kind: 'plane',
    blurb: 'A classic by Eiichi Nakamura. A small locked tip keeps the nose tight. Steady and far.',
    colors: ['#c792ea', '#6b3fa0'],
    steps: [
      { a: [-0.5, HT], b: [0, HT - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HT], b: [0, HT - 0.5], text: 'Now the top-right corner to the centre line.' },
      { a: [0, HT], b: [0, NK_TIP], text: 'Fold the tip down, well below the middle, about a finger above the bottom.' },
      { a: [-0.5, NK_C], b: [0, NK_C - 0.5], text: 'Fold the new top-left corner to the centre line. Leave the tip showing below.' },
      { a: [0.5, NK_C], b: [0, NK_C - 0.5], text: 'Same with the top-right corner.' },
      { a: [0, NK_TIP], b: [0, NK_TIP + 0.1], text: 'Fold the little tip up over the corners. It locks them.', mode: 'flap' },
    ],
    finish: { keel: 0.1, dihedral: 6, tail: 6 },
  },
  {
    id: 'bulldog',
    name: 'Bulldog Dart',
    kind: 'plane',
    blurb: 'A dart with its point folded back: a blunt, sturdy nose that flies straight.',
    colors: ['#ff8a65', '#a63d1d'],
    steps: [
      { a: [-0.5, HT], b: [0, HT - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HT], b: [0, HT - 0.5], text: 'Now the top-right corner to the centre line.' },
      { a: [0, HT], b: [0, HT - 0.5], text: 'Fold the point down to where the folds meet. A flat nose.' },
      { a: [-0.5, HT - 0.5], b: [0, 0], text: 'Fold the left edge onto the centre line.' },
      { a: [0.5, HT - 0.5], b: [0, 0], text: 'Same on the right. Short and tough.' },
    ],
    finish: { keel: 0.13, dihedral: 6, tail: 7 },
  },
  {
    id: 'hammer',
    name: 'Hammerhead',
    kind: 'plane',
    blurb: 'The top is folded down twice into a heavy, layered nose. A solid flier for a hard throw.',
    colors: ['#90a4ae', '#37474f'],
    steps: [
      { a: [0, HT], b: [0, HT - 0.3], text: 'Fold the top edge down a short way, a band across the sheet.' },
      { a: [0, HT - 0.15], b: [0, HT - 0.45], text: 'Fold the band down once more. The nose gets heavy.' },
      { a: [-0.5, HH_C], b: [0, HH_C - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HH_C], b: [0, HH_C - 0.5], text: 'And the top-right corner.' },
    ],
    finish: { keel: 0.12, dihedral: 8, tail: 6 },
  },
  {
    id: 'stunt',
    name: 'Loop Stunt',
    kind: 'plane',
    blurb: 'Only two folds and big wings, with the tail bent up high. It climbs, flips over and loops.',
    colors: ['#ffd54f', '#b8860b'],
    steps: [
      { a: [-0.5, HT], b: [0, HT - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HT], b: [0, HT - 0.5], text: 'Now the top-right corner. That is all the folding!' },
    ],
    finish: { keel: 0.13, dihedral: 4, tail: 18 },
  },
];

// planes first in the list, the boat last
RECIPES.splice(2, 0, ...PLANES_MORE);

export function getRecipe(id: string): Recipe | undefined {
  return RECIPES.find((r) => r.id === id);
}

/** fold a sheet through every step of a recipe (exact points) */
export function foldRecipe(r: Recipe, upTo = r.steps.length): Sheet {
  const s = new Sheet();
  for (let i = 0; i < upTo; i++) s.fold(r.steps[i].a, r.steps[i].b, r.steps[i].mode ?? 'all');
  return s;
}

const targetCache = new Map<string, Raster>();
/** the finished shape's footprint, for "how close is your shape to …" */
export function targetRaster(r: Recipe, step = 1 / 48): Raster {
  const k = r.id + step;
  let t = targetCache.get(k);
  if (!t) {
    t = foldRecipe(r).raster(step);
    targetCache.set(k, t);
  }
  return t;
}

/** does a drag (a → b) match a recipe step? Within reach it snaps to the exact fold. */
export function matchesStep(step: FoldStep, a: V2, b: V2, tolA = 0.12, tolB = 0.14): boolean {
  return Math.hypot(a[0] - step.a[0], a[1] - step.a[1]) < tolA && Math.hypot(b[0] - step.b[0], b[1] - step.b[1]) < tolB;
}
