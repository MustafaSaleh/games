/**
 * The last two folds of a paper plane, done in 3D on the desk:
 *   1. fold the sheet in half along the centre line (the halves rise until they meet), then
 *   2. fold each wing down along the wing crease, |x| = keel, until it sits at the wing angle.
 *
 * The result is the same shape the flight model builds (see mapFlat in sim/plane.ts): the strip
 * between the centre line and the crease becomes the keel, the rest becomes the wings. So the
 * crease you pick here is the plane's keel depth.
 *
 * Desk coordinates: x right, y towards the nose, z up off the desk. 1 unit = the sheet's width.
 */
import type { V2 } from './paper';

/** keel depth limits (sheet widths), the same as the slider on the next screen */
export const KEEL_MIN = 0.04;
export const KEEL_MAX = 0.22;

export function clampKeel(k: number): number {
  return Math.max(KEEL_MIN, Math.min(KEEL_MAX, k));
}

/** snap a dragged crease to the recommended one when close, otherwise to every 5% of the sheet's width */
export function snapKeel(k: number, recommended: number | null, within = 0.015): number {
  const c = clampKeel(k);
  if (recommended !== null && Math.abs(c - recommended) < within) return recommended;
  const g = Math.round(c / 0.05) * 0.05;
  return Math.round((g < KEEL_MIN ? g + 0.05 : g > KEEL_MAX ? g - 0.05 : g) * 1000) / 1000;
}

export interface WingPose {
  keel: number;
  /** wing angle above flat at the end, degrees */
  dihedral: number;
  /** 0 = flat on the desk, 1 = folded in half (halves standing up, touching) */
  half: number;
  /** 0 = wings still up against the keel, 1 = wings folded down to the wing angle */
  wings: number;
  /** top layer number of the sheet, to stack layers from the outside in */
  topLayer: number;
}

const GAP = 0.0015;
const LAYER = 0.0011;

/** where a point of the flat folded sheet (x, y, its layer) is, for this pose */
export function wingPoint(x: number, y: number, layer: number, pose: WingPose): [number, number, number] {
  const sg = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const k = pose.keel;
  const phi = (Math.max(0, Math.min(1, pose.half)) * Math.PI) / 2;
  // layer offsets: flat, they stack upwards; standing, the bottom layer is the outside skin
  const tFlat = 0.001 + layer * 0.0035;
  const tSide = GAP + (pose.topLayer - layer) * LAYER;
  if (ax <= k) {
    return [sg * (ax * Math.cos(phi) + tSide * Math.sin(phi)), y, ax * Math.sin(phi) + tFlat * Math.cos(phi)];
  }
  const D = (pose.dihedral * Math.PI) / 180;
  const alpha = phi - Math.max(0, Math.min(1, pose.wings)) * (Math.PI / 2 - D);
  const rx = k * Math.cos(phi),
    rz = k * Math.sin(phi);
  const r = ax - k;
  return [sg * (rx + r * Math.cos(alpha) + tSide * Math.sin(alpha)), y, rz + r * Math.sin(alpha) + tFlat * Math.cos(alpha)];
}

/** is a drag a "fold it in half" gesture? it has to cross most of the way over the centre */
export function isHalfDrag(a: V2, b: V2): boolean {
  return Math.abs(b[0] - a[0]) > 0.25 && Math.sign(a[0]) !== Math.sign(b[0]) && Math.abs(b[1] - a[1]) < Math.abs(b[0] - a[0]);
}

/** is a drag a "fold the wings down" gesture? outwards from the middle */
export function isWingDrag(a: V2, b: V2): boolean {
  return Math.abs(b[0]) - Math.abs(a[0]) > 0.12;
}
