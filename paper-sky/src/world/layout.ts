/**
 * The city, as data: the launch tower, a long avenue, blocks of buildings, a canal.
 * Seeded and repeatable. The flight asks it for the ground height and solid boxes;
 * the renderer turns the same boxes into meshes.
 *
 * World: y up, the throw goes down the avenue towards +z. 1 unit = 1 m.
 */
import type { Canal } from '../sim/boat';
import type { FlightWorld } from '../sim/plane';

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
  color: number;
  kind: 'tower' | 'building' | 'wall';
}

export const TOWER = { x0: -9, x1: 9, z0: -12, z1: 6, h: 52 };
export const THROW_POINT: [number, number, number] = [0, TOWER.h + 1.5, TOWER.z1 + 0.4];
export const AVENUE = { half: 20, road: 14, median: 2.5, zEnd: 1500 };
export const STREET_EVERY = 90;
export const STREET_W = 16;
export const CANAL: Canal = { cx: -125, hw: 7, level: -1.2, z0: -40, z1: 1400 };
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

const PALETTE = [0xd9c7a7, 0xc9b28f, 0xe3dccf, 0xb7c4cf, 0x9fb2c2, 0xcfa98a, 0xe8d8b8, 0xa9b8a5, 0xd6b9a0, 0xc2c7cc, 0x8fa3b8, 0xe0c9a6];

export class City implements FlightWorld {
  readonly boxes: Box[] = [];
  /** blocks (for sidewalks): x0, x1, z0, z1 */
  readonly blocks: [number, number, number, number][] = [];
  private grid = new Map<string, number[]>();
  private readonly cell = 30;

  constructor(seed = 7) {
    const r = rng(seed);
    // the launch tower
    this.boxes.push({ min: [TOWER.x0, 0, TOWER.z0], max: [TOWER.x1, TOWER.h, TOWER.z1], color: 0x7d93a8, kind: 'tower' });
    // block columns either side of the avenue, and beyond the canal
    const cols: [number, number][] = [
      [AVENUE.half + 2, AVENUE.half + 88],
      [AVENUE.half + 104, AVENUE.half + 190],
      [-AVENUE.half - 88, -AVENUE.half - 2],
      [CANAL.cx - CANAL.hw - 96, CANAL.cx - CANAL.hw - 10],
      [CANAL.cx - CANAL.hw - 200, CANAL.cx - CANAL.hw - 112],
      [AVENUE.half + 206, AVENUE.half + 292],
    ];
    for (const [x0, x1] of cols) {
      if (x1 - x0 < 20) continue;
      for (let zs = -STREET_EVERY; zs < AVENUE.zEnd; zs += STREET_EVERY) {
        const z0 = zs + STREET_W / 2,
          z1 = zs + STREET_EVERY - STREET_W / 2;
        // keep the tower's plaza open
        if (z1 > TOWER.z0 - 20 && z0 < TOWER.z1 + 10 && x0 < 40 && x1 > -40) continue;
        this.blocks.push([x0, x1, z0, z1]);
        this.fillBlock(r, x0, x1, z0, z1);
      }
    }
    for (let i = 0; i < this.boxes.length; i++) this.index(i);
  }

  private fillBlock(r: () => number, x0: number, x1: number, z0: number, z1: number): void {
    const nearAvenue = Math.min(Math.abs(x0), Math.abs(x1)) < 30;
    const nz = 2 + Math.floor(r() * 2);
    const nx = x1 - x0 > 60 ? 2 : 1;
    const zEdge = (z1 - z0) / nz,
      xEdge = (x1 - x0) / nx;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        if (r() < 0.08) continue; // a little park or plaza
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
        h = Math.round(h / 3.2) * 3.2 + 0.6;
        this.boxes.push({ min: [bx0, 0, bz0], max: [bx1, h, bz1], color: PALETTE[Math.floor(r() * PALETTE.length)], kind: 'building' });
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

  ground(x: number, _z: number): { h: number; water: boolean } {
    if (Math.abs(x - CANAL.cx) < CANAL.hw) return { h: CANAL.level, water: true };
    return { h: 0, water: false };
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
}
