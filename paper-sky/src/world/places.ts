/**
 * Launch spots. A plane is thrown from the top of a tower or a famous landmark; a boat is
 * set down on a famous stretch of water. Each spot decides the launch height, the shape of
 * the launch structure (as solid boxes the flight can hit), the scenery around it, the water
 * and how much stronger the wind is up there. Heights are the real public decks, the
 * scenery is stylised and low-poly.
 */
import type { Canal } from '../sim/boat';
import type { Env } from '../sim/env';

export type Landmark = 'block' | 'eiffel' | 'empire' | 'burj' | 'none';
export type Houses = 'none' | 'gabled' | 'navigli';
export type Bridges = 'flat' | 'arched' | 'foot' | 'none';

/** a solid tier of the launch structure: x0, x1, z0, z1, y0, y1 (m) */
export type Tier = [number, number, number, number, number, number];
/** an axis-aligned area on the ground: x0, x1, z0, z1 */
export type Area = [number, number, number, number];

export interface Place {
  id: string;
  kind: 'plane' | 'boat';
  /** English; shown through t() */
  name: string;
  where: string;
  desc: string;
  seed: number;
  // ---- launch (planes)
  landmark: Landmark;
  /** height of the deck the plane is thrown from (m) */
  deck: number;
  // ---- scenery
  ground: number;
  walk: number;
  palette: number[];
  /** building heights: multiplier and floor */
  heightScale: number;
  heightMin: number;
  /** chance that a lot is left empty */
  empty: number;
  /** generic city blocks around */
  blocks: boolean;
  /** where the avenue (lanes, median, cars) starts; Infinity for none */
  avenueFrom: number;
  /** open lawns, kept free of buildings */
  parks: Area[];
  /** extra water at ground level (a lake or a fountain pool) */
  pools: Area[];
  trees: 'city' | 'palms' | 'park';
  // ---- water
  canal: Canal | null;
  /** English, "the canal" */
  waterName: string;
  waterColor: number;
  wallColor: number;
  bridges: Bridges;
  bridgeEvery: number;
  houses: Houses;
  // ---- weather and rules
  /** the wind up at this spot, compared with the street-level wind you pick */
  windScale: number;
  /** canal current compared with what you pick */
  currentScale: number;
  /** longest flight or voyage before it counts as "still going" (s) */
  maxT: number;
  /** boats: what reaching the end means (English) */
  arrive?: { head: string; sub: string };
}

const CITY_PALETTE = [0xd9c7a7, 0xc9b28f, 0xe3dccf, 0xb7c4cf, 0x9fb2c2, 0xcfa98a, 0xe8d8b8, 0xa9b8a5, 0xd6b9a0, 0xc2c7cc, 0x8fa3b8, 0xe0c9a6];
const CITY_CANAL: Canal = { cx: -125, hw: 7, level: -1.2, z0: -40, z1: 1400 };

const base = {
  seed: 7,
  ground: 0x55585c,
  walk: 0xb9b3a6,
  palette: CITY_PALETTE,
  heightScale: 1,
  heightMin: 0,
  empty: 0.08,
  blocks: true,
  avenueFrom: 20,
  parks: [] as Area[],
  pools: [] as Area[],
  trees: 'city' as const,
  canal: CITY_CANAL,
  waterName: 'the canal',
  waterColor: 0x2f6f86,
  wallColor: 0x8c8474,
  bridges: 'flat' as Bridges,
  bridgeEvery: 90,
  houses: 'none' as Houses,
  windScale: 1,
  currentScale: 1,
  maxT: 150,
};

export const PLACES: Place[] = [
  // ------------------------------------------------------------------ planes
  {
    ...base,
    id: 'tower',
    kind: 'plane',
    name: 'City tower',
    where: 'Paper Sky city',
    desc: 'The roof of a 52 m tower, straight down the avenue.',
    landmark: 'block',
    deck: 52,
  },
  {
    ...base,
    id: 'eiffel',
    kind: 'plane',
    name: 'Eiffel Tower',
    where: 'Paris',
    desc: 'From the second floor, 115 m up, over the Champ de Mars lawns.',
    seed: 1889,
    landmark: 'eiffel',
    deck: 115,
    ground: 0x6b6862,
    walk: 0xcfc5b2,
    palette: [0xe6dcc6, 0xdccfb4, 0xeee4d0, 0xd3c4a8, 0xe9dfca, 0xcbbd9f],
    heightScale: 0.3,
    heightMin: 18,
    empty: 0.03,
    avenueFrom: 430,
    parks: [[-70, 70, -80, 420]],
    canal: { cx: -125, hw: 22, level: -2.5, z0: -400, z1: 1400 },
    waterName: 'the Seine',
    waterColor: 0x4f7a7c,
    wallColor: 0xb9ab8e,
    bridgeEvery: 270,
    windScale: 1.15,
    maxT: 240,
  },
  {
    ...base,
    id: 'empire',
    kind: 'plane',
    name: 'Empire State Building',
    where: 'New York',
    desc: 'From the 86th-floor deck, 320 m above Manhattan.',
    seed: 1931,
    landmark: 'empire',
    deck: 320,
    palette: [0xb7b2a8, 0x9a958c, 0xc8c1b3, 0x8e9aa6, 0xa8a196, 0x7f8a94, 0xd1c7b4, 0x6f7780],
    heightScale: 2.1,
    heightMin: 24,
    empty: 0.02,
    canal: null,
    waterName: 'the water',
    windScale: 1.35,
    maxT: 480,
  },
  {
    ...base,
    id: 'burj',
    kind: 'plane',
    name: 'Burj Khalifa',
    where: 'Dubai',
    desc: 'From the terrace at 452 m, over the Burj Lake and the desert city.',
    seed: 2010,
    landmark: 'burj',
    deck: 452,
    ground: 0xcdb991,
    walk: 0xe6dcc4,
    palette: [0xc9d6df, 0xb3c4d1, 0xe5dccb, 0x9fb4c4, 0xd8cfbd, 0xa7b9b2],
    heightScale: 1.6,
    heightMin: 20,
    empty: 0.3,
    avenueFrom: 240,
    parks: [[-75, 75, -60, 230]],
    pools: [[-60, 60, 70, 210]],
    trees: 'palms',
    canal: { cx: -125, hw: 14, level: -1.5, z0: -400, z1: 1400 },
    waterName: 'the Dubai Water Canal',
    waterColor: 0x2c8a9a,
    wallColor: 0xd9cdb0,
    bridgeEvery: 360,
    windScale: 1.5,
    maxT: 600,
  },
  // ------------------------------------------------------------------ boats
  {
    ...base,
    id: 'canal',
    kind: 'boat',
    name: 'City canal',
    where: 'Paper Sky city',
    desc: 'The long stone canal under the city bridges.',
    landmark: 'block',
    deck: 52,
    arrive: { head: 'Made it to the harbour!', sub: 'It floated the whole length of the canal.' },
  },
  {
    ...base,
    id: 'amsterdam',
    kind: 'boat',
    name: 'Amsterdam canals',
    where: 'Amsterdam',
    desc: 'A wide, slow canal between tall gabled houses and arched bridges.',
    seed: 1613,
    landmark: 'none',
    deck: 0,
    ground: 0x5d5a57,
    walk: 0x9b8e80,
    palette: [0x6b4334, 0x7d5141, 0x4a3b33, 0x8f5d48, 0xd8cfbf, 0x5b4a3c],
    heightScale: 0.25,
    heightMin: 12,
    empty: 0.02,
    avenueFrom: Infinity,
    trees: 'city',
    canal: { cx: -125, hw: 12, level: -1.4, z0: -40, z1: 1100 },
    waterName: 'the canal',
    waterColor: 0x3d5f5a,
    wallColor: 0x5e4a3e,
    bridges: 'arched',
    bridgeEvery: 110,
    houses: 'gabled',
    currentScale: 0.6,
    maxT: 400,
    arrive: { head: 'Made it to the IJ!', sub: 'It floated the whole canal, out to the big water behind the station.' },
  },
  {
    ...base,
    id: 'navigli',
    kind: 'boat',
    name: 'Navigli',
    where: 'Milan',
    desc: 'The narrow Naviglio Grande, with ochre houses and cafe tables on both sides.',
    seed: 1179,
    landmark: 'none',
    deck: 0,
    ground: 0x6a6159,
    walk: 0xc2b29a,
    palette: [0xd9a55a, 0xc9794e, 0xe3c27d, 0xb8613f, 0xe8d3a8, 0xd08a5c],
    heightScale: 0.22,
    heightMin: 10,
    empty: 0.02,
    avenueFrom: Infinity,
    canal: { cx: -125, hw: 9, level: -1.6, z0: -40, z1: 1000 },
    waterName: 'the Naviglio',
    waterColor: 0x4d6e5a,
    wallColor: 0xa49276,
    bridges: 'foot',
    bridgeEvery: 160,
    houses: 'navigli',
    currentScale: 0.85,
    maxT: 400,
    arrive: { head: 'Made it to the Darsena!', sub: 'It floated all the way to the old harbour basin.' },
  },
  {
    ...base,
    id: 'pond',
    kind: 'boat',
    name: 'Park pond',
    where: 'A city park',
    desc: 'A calm pond among lawns and trees. No current, only the wind pushes.',
    seed: 404,
    landmark: 'none',
    deck: 0,
    ground: 0x6f9a4f,
    walk: 0xcdbf9c,
    blocks: false,
    avenueFrom: Infinity,
    trees: 'park',
    canal: { cx: -125, hw: 22, level: -0.35, z0: -8, z1: 110 },
    waterName: 'the pond',
    waterColor: 0x3f7d6e,
    wallColor: 0x9a9384,
    bridges: 'none',
    houses: 'none',
    currentScale: 0.12,
    maxT: 400,
    arrive: { head: 'Made it across the pond!', sub: 'It reached the far bank.' },
  },
];

export const DEFAULT_PLACE: Record<'plane' | 'boat', string> = { plane: 'tower', boat: 'canal' };

export function placesFor(kind: 'plane' | 'boat'): Place[] {
  return PLACES.filter((p) => p.kind === kind);
}

export function getPlace(id: string | undefined, kind: 'plane' | 'boat'): Place {
  return PLACES.find((p) => p.id === id && p.kind === kind) ?? PLACES.find((p) => p.id === DEFAULT_PLACE[kind])!;
}

/**
 * The weather as it is at this spot: the wind you pick is the wind at street level; high
 * decks get more of it, and thinner air. Canal current scales with the water.
 */
export function placeEnv(env: Env, p: Place): Env {
  if (p.kind === 'plane') {
    return { ...env, wind: env.wind * p.windScale, gusts: Math.min(1, env.gusts * (1 + (p.windScale - 1) * 0.5)), air: env.air * Math.exp(-p.deck / 8400) };
  }
  return { ...env, current: env.current * p.currentScale };
}

/**
 * The launch structure as solid tiers, and the deck edge the plane leaves from.
 * The plane is always thrown towards +z from x = 0, a little past the deck edge.
 */
export function launchTiers(p: Place): { tiers: Tier[]; edge: number } {
  switch (p.landmark) {
    case 'block':
      return { tiers: [[-9, 9, -12, 6, 0, p.deck]], edge: 6 };
    case 'eiffel': {
      // second-floor platform (40 m square) centred so its front edge is at z = 6;
      // the first-floor platform (70 m square, 57 m up) sticks out further below
      const c = -14;
      return {
        tiers: [
          [-35, 35, c - 35, c + 35, 57, 62],
          [-20, 20, c - 20, c + 20, p.deck - 3, p.deck],
          [-9, 9, c - 9, c + 9, p.deck, 200],
          [-4, 4, c - 4, c + 4, 200, 276],
        ],
        edge: c + 20,
      };
    }
    case 'empire': {
      // setbacks; the deck is the roof of the setback at 320 m
      const c = -10;
      return {
        tiers: [
          [-45, 45, c - 30, c + 30, 0, 25],
          [-32, 32, c - 22, c + 22, 25, 90],
          [-22, 22, c - 16, c + 16, 90, 300],
          [-16, 16, c - 16, c + 16, 300, p.deck],
          [-10, 10, c - 8, c + 8, p.deck, 362],
          [-6, 6, c - 5, c + 5, 362, 380],
        ],
        edge: c + 16,
      };
    }
    case 'burj': {
      // tiers stepping in; the terrace sits on the setback at 452 m
      const c = -12;
      const t = (hw: number, y0: number, y1: number): Tier => [-hw, hw, c - hw, c + hw, y0, y1];
      return { tiers: [t(42, 0, 160), t(33, 160, 280), t(25, 280, 390), t(18, 390, p.deck), t(12, p.deck, 530), t(8, 530, 600), t(5, 600, 660)], edge: c + 18 };
    }
    default:
      return { tiers: [], edge: 0 };
  }
}

/** where the plane is thrown from */
export function throwPoint(p: Place): [number, number, number] {
  const { edge } = launchTiers(p);
  return [0, p.deck + 1.5, edge + 0.4];
}

/** where the boat is set down */
export function boatStart(p: Place): { x: number; z: number } {
  const c = p.canal!;
  return { x: c.cx + Math.min(5, c.hw - 2), z: 0 };
}
