/**
 * The world around a launch spot, as data: the launch structure, an avenue, blocks of
 * buildings, the water, parks. Seeded and repeatable. The flight asks it for the ground
 * height and solid boxes; the renderer turns the same boxes into meshes.
 *
 * World: y up, the throw goes down the avenue towards +z. 1 unit = 1 m.
 */
import type { Canal } from '../sim/boat';
import type { FlightWorld } from '../sim/plane';
import { boatStart, launchTiers, PLACES, throwPoint, type Area, type Place } from './places';

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
  color: number;
  /** tower: a visible launch tier; landmark: a solid tier drawn by its own mesh */
  kind: 'tower' | 'landmark' | 'building' | 'wall' | 'person';
}

/** a pitched roof on a house: the box it sits on, its height, and which way the ridge runs */
export interface Roof {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
  h: number;
  color: number;
  ridge: 'x' | 'z';
}

// the default city, as before: kept for the tests and the home screen text
export const TOWER = { x0: -9, x1: 9, z0: -12, z1: 6, h: 52 };
export const THROW_POINT: [number, number, number] = [0, TOWER.h + 1.5, TOWER.z1 + 0.4];
export const AVENUE = { half: 20, road: 14, median: 2.5, zEnd: 1500 };
export const STREET_EVERY = 90;
export const STREET_W = 16;
export const CANAL: Canal = PLACES[0].canal!;
export const BOAT_START = { x: CANAL.cx + 5, z: 0 };

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const overlaps = (a: Area, x0: number, x1: number, z0: number, z1: number) => x1 > a[0] && x0 < a[1] && z1 > a[2] && z0 < a[3];
const inside = (a: Area, x: number, z: number) => x > a[0] && x < a[1] && z > a[2] && z < a[3];

/** the water surface of a lake or pool, just above the paving */
export const POOL_LEVEL = 0.05;

/** a canal shorter than this is a pond: water only between its ends */
export const isPond = (c: Canal) => c.z1 - c.z0 < 500;

export class City implements FlightWorld {
  readonly boxes: Box[] = [];
  /** blocks (for sidewalks): x0, x1, z0, z1 */
  readonly blocks: [number, number, number, number][] = [];
  readonly roofs: Roof[] = [];
  readonly canal: Canal | null;
  readonly throwPoint: [number, number, number];
  readonly boatStart: { x: number; z: number } | null;
  /** areas kept free of buildings: around the launch structure, parks, pools */
  readonly open: Area[] = [];
  private grid = new Map<string, number[]>();
  private readonly cell = 30;

  constructor(readonly place: Place = PLACES[0]) {
    const p = place;
    const r = rng(p.seed);
    this.canal = p.canal;
    this.throwPoint = throwPoint(p);
    this.boatStart = p.canal ? boatStart(p) : null;
    // the launch structure
    const { tiers } = launchTiers(p);
    const visible = p.landmark === 'block' || p.landmark === 'empire';
    const towerColor = p.landmark === 'empire' ? 0xc4bba9 : 0x7d93a8;
    for (const [x0, x1, z0, z1, y0, y1] of tiers) this.boxes.push({ min: [x0, y0, z0], max: [x1, y1, z1], color: towerColor, kind: visible ? 'tower' : 'landmark' });
    if (tiers.length) {
      const [x0, x1, z0, z1] = tiers[0];
      this.open.push([x0 - 31, x1 + 31, z0 - 20, z1 + 10]);
    }
    this.open.push(...p.parks, ...p.pools);

    const c = p.canal;
    const band = p.houses !== 'none' ? 32 : 0; // canal houses and their quay
    if (c && p.houses !== 'none') this.canalHouses(r, c);
    if (p.blocks) {
      const right = c ? c.cx + c.hw : -Infinity;
      const left = c ? c.cx - c.hw : 0;
      const cols: [number, number][] = [
        [AVENUE.half + 2, AVENUE.half + 88],
        [AVENUE.half + 104, AVENUE.half + 190],
        [Math.max(-AVENUE.half - 88, right + 10 + band), -AVENUE.half - 2],
        c ? [left - band - 96, left - band - 10] : [-AVENUE.half - 192, -AVENUE.half - 104],
        c ? [left - band - 200, left - band - 112] : [-AVENUE.half - 296, -AVENUE.half - 208],
        [AVENUE.half + 206, AVENUE.half + 292],
      ];
      for (const [x0, x1] of cols) {
        if (x1 - x0 < 20) continue;
        for (let zs = -STREET_EVERY; zs < AVENUE.zEnd; zs += STREET_EVERY) {
          const z0 = zs + STREET_W / 2,
            z1 = zs + STREET_EVERY - STREET_W / 2;
          if (this.open.some((a) => overlaps(a, x0, x1, z0, z1))) continue;
          this.blocks.push([x0, x1, z0, z1]);
          this.fillBlock(r, x0, x1, z0, z1);
        }
      }
    }
    for (let i = 0; i < this.boxes.length; i++) this.index(i);
  }

  private fillBlock(r: () => number, x0: number, x1: number, z0: number, z1: number): void {
    const p = this.place;
    const nearAvenue = Math.min(Math.abs(x0), Math.abs(x1)) < 30;
    const nz = 2 + Math.floor(r() * 2);
    const nx = x1 - x0 > 60 ? 2 : 1;
    const zEdge = (z1 - z0) / nz,
      xEdge = (x1 - x0) / nx;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        if (r() < p.empty) continue; // a little park or plaza
        const gap = 2 + r() * 3;
        const bx0 = x0 + i * xEdge + gap,
          bx1 = x0 + (i + 1) * xEdge - gap;
        const bz0 = z0 + j * zEdge + gap,
          bz1 = z0 + (j + 1) * zEdge - gap;
        const dist = Math.max(0, (z0 + z1) / 2);
        const downtown = Math.max(0.35, 1 - dist / 1100);
        let h = (8 + r() * r() * 62) * downtown + 6;
        if (nearAvenue && r() < 0.18) h += 30 * downtown;
        if (r() < 0.04) h = 75 + r() * 35;
        h = Math.max(p.heightMin, h * p.heightScale);
        h = Math.round(h / 3.2) * 3.2 + 0.6;
        this.boxes.push({ min: [bx0, 0, bz0], max: [bx1, h, bz1], color: p.palette[Math.floor(r() * p.palette.length)], kind: 'building' });
      }
  }

  /** a row of narrow houses along each bank, with gaps where the bridges cross */
  private canalHouses(r: () => number, c: Canal): void {
    const p = this.place;
    const gabled = p.houses === 'gabled';
    const quay = gabled ? 7 : 6;
    const depth = 14;
    const roofCol = gabled ? [0x3a3330, 0x4a3b33, 0x2f2a28] : [0xa65a3a, 0xb7663f, 0x9a5236];
    for (const s of [-1, 1]) {
      const inner = c.cx + s * (c.hw + quay);
      const outer = inner + s * depth;
      const x0 = Math.min(inner, outer),
        x1 = Math.max(inner, outer);
      let z = c.z0 - 60;
      while (z < c.z1 + 60) {
        const w = gabled ? 5.5 + r() * 3.5 : 9 + r() * 8;
        // leave the street at each bridge
        const k = Math.round((z + w / 2) / p.bridgeEvery) * p.bridgeEvery;
        if (Math.abs(z + w / 2 - k) < w / 2 + 7) {
          z = k + 7;
          continue;
        }
        const h = gabled ? 11 + r() * 8 : 9 + Math.floor(r() * 3) * 3.2 + r() * 2;
        const color = p.palette[Math.floor(r() * p.palette.length)];
        this.boxes.push({ min: [x0, 0, z + 0.15], max: [x1, h, z + w - 0.15], color, kind: 'building' });
        this.roofs.push({
          x0,
          x1,
          z0: z + 0.15,
          z1: z + w - 0.15,
          y: h,
          h: gabled ? 3 + r() * 2.5 : 1.6,
          color: gabled ? (r() < 0.5 ? color : roofCol[Math.floor(r() * roofCol.length)]) : roofCol[Math.floor(r() * roofCol.length)],
          // Amsterdam gables face the water; Milan roofs run along the canal
          ridge: gabled ? 'x' : 'z',
        });
        z += w;
      }
    }
  }

  private index(i: number): void {
    const b = this.boxes[i];
    const c = this.cell;
    for (let gx = Math.floor(b.min[0] / c); gx <= Math.floor(b.max[0] / c); gx++)
      for (let gz = Math.floor(b.min[2] / c); gz <= Math.floor(b.max[2] / c); gz++) {
        const k = gx + ',' + gz;
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(i);
      }
  }

  ground(x: number, z: number): { h: number; water: boolean; lawn: boolean } {
    const c = this.canal;
    if (c && Math.abs(x - c.cx) < c.hw && (!isPond(c) || (z >= c.z0 && z <= c.z1))) return { h: c.level, water: true, lawn: false };
    for (const a of this.place.pools) if (inside(a, x, z)) return { h: POOL_LEVEL, water: true, lawn: false };
    const p = this.place;
    const lawn = p.trees === 'park' || (p.trees !== 'palms' && p.parks.some((a) => inside(a, x, z)));
    return { h: 0, water: false, lawn };
  }

  solid(x: number, y: number, z: number): Box | null {
    const a = this.grid.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (!a) return null;
    for (const i of a) {
      const b = this.boxes[i];
      if (x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && z >= b.min[2] && z <= b.max[2]) return b;
    }
    return null;
  }

  /** the box whose top a resting point sits on, if any */
  boxUnder(x: number, y: number, z: number): Box | null {
    const a = this.grid.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (!a) return null;
    let best: Box | null = null;
    for (const i of a) {
      const b = this.boxes[i];
      if (x >= b.min[0] - 0.5 && x <= b.max[0] + 0.5 && z >= b.min[2] - 0.5 && z <= b.max[2] + 0.5 && Math.abs(y - b.max[1]) < 1.5) best = b;
    }
    return best;
  }

  /** the roof height under a point (0 if street) */
  roofAt(x: number, z: number): number {
    const a = this.grid.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (!a) return 0;
    let h = 0;
    for (const i of a) {
      const b = this.boxes[i];
      if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2]) h = Math.max(h, b.max[1]);
    }
    return h;
  }

  /** what the home screen's camera circles around */
  get focus(): { x: number; y: number; z: number; r: number; look: number } {
    const p = this.place;
    if (p.kind === 'plane' && p.landmark !== 'none') return { x: 0, y: p.deck + 25, z: -20, r: Math.max(70, p.deck * 0.75), look: p.deck * 0.6 };
    const c = this.canal!;
    return { x: c.cx, y: 18, z: 20, r: 45 + c.hw, look: 2 };
  }
}
