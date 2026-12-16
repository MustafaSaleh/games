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
  /** this step turns the whole sheet over instead of folding (a and b are unused) */
  turn?: boolean;
}

/** a boat's hull, for the water and the 3D model (sizes in sheet widths for a neat fold) */
export type HullShape = 'classic' | 'sampan' | 'punt' | 'duck';

export interface HullSpec {
  shape: HullShape;
  /** length, beam and depth of the hull, in sheet widths */
  len: number;
  beam: number;
  depth: number;
  /** how fast water seeps in, against the classic paper boat */
  leak: number;
  /** what stands above the rim and catches the wind (sail, neck), in hull depths */
  windage: number;
  /** how much of length × beam floats it (a box is fuller than a pointed hull) */
  fullness: number;
  /** water drag against a pointed paper boat */
  drag: number;
}

/** a step after the flat folds that the desk can't fold flat: shown as a picture */
export interface OpenStage {
  text: string;
  pic: string;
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
  /** boats: the hull it opens into */
  hull?: HullSpec;
  /** boats: how to open the flat folds into the boat */
  open?: OpenStage[];
}

const TURN: V2 = [0, 0];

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
    blurb: 'The classic: fold a hat, open it twice and pull it into a boat with a sail.',
    colors: ['#ffb52e', '#c2541c'],
    steps: [
      { a: [0, HT], b: [0, -HT], text: 'Fold the sheet in half: top edge down to the bottom edge.' },
      { a: [-0.5, 0], b: [0, -0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, 0], b: [0, -0.5], text: 'And the top-right corner. It looks like a roof.' },
      { a: [0, -HT], b: [0, -1 + HT], text: 'Fold the front strip at the bottom up over the roof. Only the top layer.', mode: 'flap' },
      { a: TURN, b: TURN, text: 'Turn the paper over.', turn: true },
      { a: [0, -HT], b: [0, -1 + HT], text: 'Fold the other strip up on this side too. A hat!', mode: 'flap' },
    ],
    open: [
      { text: 'Open the hat from the bottom and press it flat the other way, into a square.', pic: 'hat-square' },
      { text: 'Fold the bottom corner up to the top, on the front and on the back. A small triangle.', pic: 'triangle' },
      { text: 'Open the triangle from the bottom and press it flat into a smaller square.', pic: 'square-small' },
      { text: 'Hold the two loose top corners and pull them apart. The boat pops open, with a sail in the middle.', pic: 'boat' },
    ],
    hull: { shape: 'classic', len: 0.71, beam: 0.26, depth: 0.19, leak: 1, windage: 0.6, fullness: 0.62, drag: 1 },
  },
];

/** sampan: cupboard folds, the corners, then the sides again */
const SP_C = HT - 0.25;
/** punt: a border folded in on every side becomes its walls */
const PT_END = 0.12,
  PT_SIDE = 0.16;

const BOATS_MORE: Recipe[] = [
  {
    id: 'sampan',
    name: 'Sampan',
    kind: 'boat',
    blurb: 'A long, low boat with covered ends, turned inside out at the end. Steady, and keeps spray out.',
    colors: ['#a1887f', '#5d4037'],
    steps: [
      { a: [-0.5, 0], b: [0, 0], text: 'Fold the left edge to the centre line.' },
      { a: [0.5, 0], b: [0, 0], text: 'And the right edge. Two doors that meet in the middle.' },
      { a: [-0.25, HT], b: [0, SP_C], text: 'Fold the top-left corner to the centre line.' },
      { a: [0.25, HT], b: [0, SP_C], text: 'And the top-right corner. A point at the top.' },
      { a: [-0.25, -HT], b: [0, -SP_C], text: 'Fold the bottom-left corner to the centre line.' },
      { a: [0.25, -HT], b: [0, -SP_C], text: 'And the bottom-right corner. Points at both ends.' },
      { a: [-0.25, 0], b: [0, 0], text: 'Fold the left side to the centre line once more.' },
      { a: [0.25, 0], b: [0, 0], text: 'And the right side. A long, thin strip.' },
    ],
    open: [
      { text: 'Hold it in the middle and gently pull the inner layers out from underneath, a little at a time, along the whole length.', pic: 'sampan-pull' },
      { text: 'Keep going until the whole boat turns inside out. The ends close into small covered decks. A sampan!', pic: 'sampan' },
    ],
    hull: { shape: 'sampan', len: 0.95, beam: 0.25, depth: 0.12, leak: 0.7, windage: 0.25, fullness: 0.72, drag: 0.85 },
  },
  {
    id: 'punt',
    name: 'Flat Punt',
    kind: 'boat',
    blurb: 'A flat-bottomed box: a border on every side stands up as its walls. Very stable, but slow and leaky at the corners.',
    colors: ['#64b5f6', '#1e5d8c'],
    steps: [
      { a: [0, HT], b: [0, HT - 2 * PT_END], text: 'Fold the top edge down a short way, a narrow band.' },
      { a: [0, -HT], b: [0, -HT + 2 * PT_END], text: 'Fold the bottom edge up the same way.' },
      { a: [-0.5, 0], b: [-0.5 + 2 * PT_SIDE, 0], text: 'Fold the left edge in, a slightly wider band.' },
      { a: [0.5, 0], b: [0.5 - 2 * PT_SIDE, 0], text: 'And the right edge. A frame all the way round.' },
    ],
    open: [
      { text: 'Stand the four bands up as walls, along their folds.', pic: 'punt-walls' },
      { text: 'Pinch each corner where two walls meet and fold the extra paper flat against the end wall. A flat punt!', pic: 'punt' },
    ],
    hull: { shape: 'punt', len: 0.93, beam: 0.36, depth: 0.14, leak: 1.4, windage: 0.1, fullness: 0.92, drag: 1.5 },
  },
  {
    id: 'duck',
    name: 'Paper Duck',
    kind: 'boat',
    blurb: 'A simple duck of our own: a pocket for a body and a point for the neck. Short and steady, but the neck catches the wind.',
    colors: ['#ffe082', '#c79a00'],
    steps: [
      { a: [-0.5, HT], b: [0, HT - 0.5], text: 'Fold the top-left corner down to the centre line.' },
      { a: [0.5, HT], b: [0, HT - 0.5], text: 'And the top-right corner. That point becomes the neck.' },
      { a: [0, -HT], b: [0, HT - 0.5], text: 'Fold the bottom edge up to where the corners end. The body.' },
    ],
    open: [
      { text: 'Fold the point back up a little near its end, for the head, and stand the neck up.', pic: 'duck-neck' },
      { text: 'Open the bottom fold into a round pocket. The duck floats on it.', pic: 'duck' },
    ],
    hull: { shape: 'duck', len: 0.52, beam: 0.36, depth: 0.11, leak: 1.2, windage: 1.6, fullness: 0.75, drag: 1.1 },
  },
];

RECIPES.push(...BOATS_MORE);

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
  for (let i = 0; i < upTo; i++) {
    const st = r.steps[i];
    if (st.turn) s.flip();
    else s.fold(st.a, st.b, st.mode ?? 'all');
  }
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
  if (step.turn) return false;
  return Math.hypot(a[0] - step.a[0], a[1] - step.a[1]) < tolA && Math.hypot(b[0] - step.b[0], b[1] - step.b[1]) < tolB;
}
