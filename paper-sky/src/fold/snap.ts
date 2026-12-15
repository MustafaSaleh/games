/**
 * Quiet alignment for folds made by hand: while you drag, the point you drop the paper on
 * settles on the nearest 5% of the sheet's width and height (so 50% is the centre line).
 * Nothing to type and no numbers on screen; it just lands straight.
 */
import type { V2 } from './paper';

/** one step of the guide grid, as a share of the sheet's width or height */
export const GRID_STEP = 0.05;

const tidy = (v: number) => Math.round(v * 1e9) / 1e9;

/** the nearest grid point; the sheet is centred on 0 (A4: 1 × √2 sheet widths) */
export function gridSnap(p: V2, w = 1, h = Math.SQRT2, step = GRID_STEP): V2 {
  const sx = w * step,
    sy = h * step;
  return [tidy(-w / 2 + Math.round((p[0] + w / 2) / sx) * sx), tidy(-h / 2 + Math.round((p[1] + h / 2) / sy) * sy)];
}

/** where a point sits on the sheet, in % of width and height from the bottom-left corner */
export function gridPercent(p: V2, w = 1, h = Math.SQRT2): [number, number] {
  return [Math.round(((p[0] + w / 2) / w) * 1000) / 10, Math.round(((p[1] + h / 2) / h) * 1000) / 10];
}
