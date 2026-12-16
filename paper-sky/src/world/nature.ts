/**
 * Where the low-poly nature models go in a place: hills or mountains round the horizon, bushes
 * and grass on the lawns, reeds and rocks round a pond, and extra trees in the pond park.
 * Seeded and repeatable, and nothing here draws, so the tests can check that no prop stands
 * in the water, in a building or on the avenue.
 */
import { AVENUE, isPond, type City } from './layout';

/** the model names inside models/nature.glb */
export type NatureModel =
  | 'Bush001'
  | 'Grass001'
  | 'Reed001'
  | 'Rock002'
  | 'TreeHigh001'
  | 'TreeHigh002'
  | 'TreeHigh003'
  | 'TreeMed001'
  | 'TreeMed003'
  | 'TreeLow001'
  | 'TreeLow002'
  | 'Hill002'
  | 'Hill003'
  | 'HillSand001'
  | 'HillSand002'
  | 'HillSand003'
  | 'Mountain001'
  | 'Mountain002'
  | 'Mountain003'
  | 'MountainFar002';

export interface Prop {
  m: NatureModel;
  x: number;
  y: number;
  z: number;
  /** uniform scale of the model */
  s: number;
  /** turn about y (rad) */
  r: number;
  /** far scenery: drawn hazy and without fog */
  far: boolean;
}

/** each model's own height in the file (m), measured from nature.glb */
export const MODEL_H: Record<NatureModel, number> = {
  Bush001: 1.4,
  Grass001: 3.84,
  Reed001: 4.08,
  Rock002: 2.19,
  TreeHigh001: 8.49,
  TreeHigh002: 7.9,
  TreeHigh003: 8.01,
  TreeMed001: 5.96,
  TreeMed003: 10.08,
  TreeLow001: 4.32,
  TreeLow002: 4.67,
  Hill002: 0.88,
  Hill003: 1.04,
  HillSand001: 4.88,
  HillSand002: 2.74,
  HillSand003: 1.88,
  Mountain001: 5.92,
  Mountain002: 3.32,
  Mountain003: 2.28,
  MountainFar002: 4.71,
};

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];

/** clear of water, buildings and the avenue's lanes, with a margin (m) */
export function clearGround(city: City, x: number, z: number, margin: number): boolean {
  const p = city.place;
  for (const [dx, dz] of [
    [0, 0],
    [margin, 0],
    [-margin, 0],
    [0, margin],
    [0, -margin],
  ]) {
    const g = city.ground(x + dx, z + dz);
    if (g.water) return false;
    if (city.roofAt(x + dx, z + dz) > 0) return false;
  }
  if (p.avenueFrom < AVENUE.zEnd && Math.abs(x) < AVENUE.half + margin && z > p.avenueFrom - margin && z < AVENUE.zEnd + margin) return false;
  const c = city.canal;
  if (c && Math.abs(x - c.cx) < c.hw + 1.5 + margin && (!isPond(c) || (z > c.z0 - 1.5 - margin && z < c.z1 + 1.5 + margin))) return false;
  return true;
}

export function natureProps(city: City): Prop[] {
  const p = city.place;
  const r = rng(p.seed + 17);
  const out: Prop[] = [];
  /** h: the height to scale the model to (m) */
  const add = (m: NatureModel, x: number, z: number, h: number, far = false, y = 0) => out.push({ m, x, y, z, s: h / MODEL_H[m], r: r() * Math.PI * 2, far });
  /** far scenery by scale, so wide flat hills don't grow too wide */
  const addFar = (m: NatureModel, x: number, z: number, sc: number) => out.push({ m, x, y: -0.5, z, s: sc, r: r() * Math.PI * 2, far: true });

  // ---- the horizon: a broken ring of hills or mountains far beyond the streets
  const c = city.canal;
  const cx = p.kind === 'boat' && c ? c.cx : 0;
  const cz = p.kind === 'boat' && c ? (isPond(c) ? (c.z0 + c.z1) / 2 : 120) : 60;
  const desert = p.trees === 'palms';
  const flat = p.houses === 'gabled';
  const near: NatureModel[] = desert ? ['HillSand001', 'HillSand002', 'HillSand003'] : flat ? ['Hill002', 'Hill003'] : ['Mountain001', 'Mountain002', 'Mountain003'];
  const back: NatureModel[] = desert ? ['HillSand001', 'HillSand002'] : flat ? ['Hill002', 'Hill003', 'MountainFar002'] : ['MountainFar002', 'Mountain001'];
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2 + r() * 0.08;
    const R = 620 + r() * 120;
    const x = cx + Math.sin(a) * R,
      z = cz + Math.cos(a) * R;
    // keep the long avenue's far end open
    if (p.avenueFrom < AVENUE.zEnd && Math.abs(x) < 90 && z > 0) continue;
    if (c && !isPond(c) && Math.abs(x - c.cx) < c.hw + 40) continue;
    const sc = desert ? 12 + r() * 8 : flat ? 22 + r() * 14 : 24 + r() * 16;
    addFar(pick(r, near), x, z, sc);
    if (r() < 0.6) {
      const R2 = R + 140 + r() * 80;
      addFar(pick(r, back), cx + Math.sin(a + 0.04) * R2, cz + Math.cos(a + 0.04) * R2, sc * (1.2 + r() * 0.4));
    }
  }

  // ---- lawns: bushes along the edges, tufts of grass on the open lawn (not in the desert)
  if (!desert)
    for (const [x0, x1, z0, z1] of p.parks) {
      for (let z = z0 + 54; z < z1 - 4; z += 9 + r() * 6)
        for (const x of [x0 + 9.5, x1 - 9.5]) if (r() < 0.75 && clearGround(city, x, z, 1.5)) add('Bush001', x + (r() - 0.5) * 2, z, 0.9 + r() * 0.5);
      for (let i = 0; i < 160; i++) {
        const x = x0 + 20 + r() * (x1 - x0 - 40),
          z = z0 + 50 + r() * (z1 - z0 - 54);
        if (clearGround(city, x, z, 0.5)) add('Grass001', x, z, 0.35 + r() * 0.25);
      }
    }

  // ---- the pond: reeds standing in the shallows along the banks, rocks and bushes on the bank,
  // grass on the lawns and extra trees of other kinds in the park
  if (c && isPond(c)) {
    const startZ = c.z0 + 2;
    for (const s of [-1, 1])
      for (let z = c.z0 + 1.5; z < c.z1 - 1.5; z += 1.6 + r() * 2.5) {
        if (s > 0 && z < startZ + 10) continue; // the steps down to the water
        if (r() < 0.45) continue;
        const n = 1 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) add('Reed001', c.cx + s * (c.hw - 0.4 - r() * 1.2), z + (r() - 0.5) * 1.2, 1.3 + r() * 0.7, false, c.level);
      }
    for (const z of [c.z0 + 0.8, c.z1 - 0.8])
      for (let x = c.cx - c.hw + 1.5; x < c.cx + c.hw - 1.5; x += 2 + r() * 3) if (r() < 0.5) add('Reed001', x, z + (r() - 0.5) * 0.8, 1.2 + r() * 0.6, false, c.level);
    // just outside the path round the pond
    const ring = c.hw + 9;
    for (let i = 0; i < 70; i++) {
      const side = Math.floor(r() * 4);
      const along = r();
      let x: number, z: number;
      if (side < 2) {
        x = c.cx + (side ? 1 : -1) * (ring + r() * 4);
        z = c.z0 - 8 + along * (c.z1 - c.z0 + 16);
      } else {
        x = c.cx - ring + along * ring * 2;
        z = side === 2 ? c.z0 - 8 - r() * 4 : c.z1 + 8 + r() * 4;
      }
      if (!clearGround(city, x, z, 1)) continue;
      const k = r();
      add(k < 0.35 ? 'Rock002' : 'Bush001', x, z, k < 0.35 ? 0.5 + r() * 0.9 : 0.8 + r() * 0.7);
    }
    const trees: NatureModel[] = ['TreeHigh001', 'TreeHigh002', 'TreeHigh003', 'TreeMed001', 'TreeMed003', 'TreeLow001', 'TreeLow002'];
    const mz = (c.z0 + c.z1) / 2;
    for (let i = 0; i < 400 && out.length < 1400; i++) {
      const x = c.cx + (r() - 0.5) * 380,
        z = mz + (r() - 0.5) * 420;
      const dx = Math.abs(x - c.cx) - c.hw,
        dz = Math.max(c.z0 - z, z - c.z1);
      if (dx < 14 && dz < 14) continue;
      if (!clearGround(city, x, z, 2)) continue;
      if (i % 3 === 0) add(pick(r, trees), x, z, 6 + r() * 6);
      else add(r() < 0.3 ? 'Bush001' : 'Grass001', x, z, r() < 0.3 ? 0.9 + r() * 0.6 : 0.4 + r() * 0.3);
    }
  }
  return out;
}
