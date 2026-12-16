/**
 * People in the city. Walkers stroll the pavements and quays; people by the water stop to watch
 * a boat, point and jump; a few friends stand by you at the launch spot and cheer the throw.
 * When a plane flies close they look round and shout, and if it hits one of them it bounces
 * off (they are solid to the flight) and they shout louder. Seeded and repeatable; this file
 * has no drawing in it, so the tests can run it.
 */
import type { Canal } from '../sim/boat';
import type { Box } from './layout';

export type Mood = 'walk' | 'idle' | 'look' | 'shout' | 'watch' | 'point' | 'jump' | 'cheer' | 'duck';
export type Role = 'walker' | 'water' | 'friend';

export interface Person {
  x: number;
  /** the ground under their feet */
  y: number;
  z: number;
  /** 0 = facing +z, turning towards +x */
  heading: number;
  speed: number;
  mood: Mood;
  /** time left in this mood (s) */
  t: number;
  role: Role;
  /** what they face while reacting */
  look: [number, number, number] | null;
  /** height above the ground while jumping, and its speed */
  hop: number;
  hopV: number;
  /** said something this flight already */
  shouted: boolean;
  /** 0.7 for a child */
  scale: number;
  /** which look (clothes or model) */
  variant: number;
  /** where they may walk: x0, x1, z0, z1 */
  area: [number, number, number, number];
  /** an animal wandering about instead of a person */
  animal?: Animal;
}

export type Animal = 'ibis' | 'bunny';

export interface Shout {
  i: number;
  /** English, shown through t() */
  say: string;
  /** how hard: 0 a remark, 1 a yell */
  loud: number;
}

/** the craft the crowd reacts to */
export interface Watched {
  kind: 'plane' | 'boat';
  pos: [number, number, number];
  /** still moving under its own steam */
  live: boolean;
}

/** what the crowd needs to know about the city */
export interface CrowdWorld {
  ground(x: number, z: number): { h: number; water: boolean };
  roofAt(x: number, z: number): number;
  solid(x: number, y: number, z: number): Box | null;
  readonly boxes: Box[];
  readonly canal: Canal | null;
  readonly throwPoint: [number, number, number];
  readonly boatStart: { x: number; z: number } | null;
  readonly place: { kind: 'plane' | 'boat'; pools: [number, number, number, number][] };
}

const HEIGHT = 1.72;
const G = 9.81;

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length) % a.length];

export class Crowd {
  readonly people: Person[] = [];
  private r: () => number;

  constructor(
    private readonly world: CrowdWorld,
    seed = 7,
    walkers = 34,
  ) {
    this.r = rng(seed * 7919 + 13);
    this.spawnFriends();
    if (world.place.kind === 'boat' && world.canal && world.boatStart) this.spawnQuay(world.canal, world.boatStart, walkers);
    else this.spawnStreets(walkers);
    this.spawnAnimals();
  }

  /** a few ibises by the water and rabbits on the grass, near the people */
  private spawnAnimals(): void {
    const r = this.r;
    const base = this.people.filter((p) => p.role !== 'friend');
    let ibis = 0,
      bunny = 0;
    for (let tries = 0; tries < 400 && (ibis < 4 || bunny < 3); tries++) {
      const near = pick(r, base);
      if (!near) return;
      const x = near.x + (r() - 0.5) * 8,
        z = near.z + (r() - 0.5) * 8;
      if (!this.walkable(x, z) || this.people.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2)) continue;
      const water = this.nearWater(x, z, 4);
      if (water && ibis < 4) {
        this.add(x, z, 'water', near.area, undefined, 'ibis');
        ibis++;
      } else if (!water && bunny < 3) {
        this.add(x, z, 'walker', near.area, undefined, 'bunny');
        bunny++;
      }
    }
  }

  /** can someone stand here? */
  walkable(x: number, z: number): boolean {
    const w = this.world;
    const g = w.ground(x, z);
    if (g.water) return false;
    if (w.roofAt(x, z) > g.h + 0.3) return false;
    return !w.solid(x, g.h + 1, z);
  }

  private nearWater(x: number, z: number, d = 3): boolean {
    for (const [dx, dz] of [
      [d, 0],
      [-d, 0],
      [0, d],
      [0, -d],
    ])
      if (this.world.ground(x + dx, z + dz).water) return true;
    return false;
  }

  private add(x: number, z: number, role: Role, area: [number, number, number, number], y?: number, animal?: Animal): Person {
    const r = this.r;
    const child = role !== 'friend' && !animal && r() < 0.18;
    const p: Person = {
      x,
      y: y ?? this.world.ground(x, z).h,
      z,
      heading: r() * Math.PI * 2,
      speed: animal ? 0.5 + r() * 0.3 : (child ? 0.9 : 1.1) + r() * 0.5,
      mood: role === 'friend' ? 'idle' : r() < 0.25 ? 'idle' : 'walk',
      t: 1 + r() * 4,
      role,
      look: null,
      hop: 0,
      hopV: 0,
      shouted: false,
      scale: child ? 0.7 : 0.92 + r() * 0.14,
      variant: Math.floor(r() * 1000),
      area,
    };
    if (animal) {
      p.animal = animal;
      p.scale = animal === 'ibis' ? 0.75 + r() * 0.15 : 0.3 + r() * 0.08;
    }
    this.people.push(p);
    return p;
  }

  /** two or three friends beside the launch spot, on the deck or the quay */
  private spawnFriends(): void {
    const w = this.world;
    if (w.place.kind === 'plane') {
      const [tx, ty, tz] = w.throwPoint;
      const deck = ty - 1.5;
      const spots: [number, number][] = [
        [-1.3, -1.4],
        [1.4, -1.8],
        [-0.4, -2.8],
      ];
      for (const [dx, dz] of spots) {
        const x = tx + dx,
          z = tz + dz;
        // stand on the deck itself: the highest top at or just under the throwing height
        let top = -1;
        for (const b of w.boxes)
          if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= deck + 0.3 && b.max[1] > top) top = b.max[1];
        if (top < deck - 1) continue;
        const p = this.add(x, z, 'friend', [x, x, z, z], top);
        p.heading = 0;
      }
    } else if (w.canal && w.boatStart) {
      const c = w.canal,
        st = w.boatStart;
      const side = st.x >= c.cx ? 1 : -1;
      const bank = c.cx + side * (c.hw + 0.9);
      for (const dz of [-1.6, 0.4, -3]) {
        const z = st.z + dz;
        if (!this.walkable(bank + side * 0.6 * Math.abs(dz), z)) continue;
        const p = this.add(bank + side * 0.6 * Math.abs(dz), z, 'friend', [bank, bank, z, z]);
        p.heading = -side * Math.PI / 2;
      }
    }
  }

  /** walkers along the flight path: the pavements and squares in front of the tower */
  private spawnStreets(n: number): void {
    const r = this.r;
    const [tx, , tz] = this.world.throwPoint;
    const area: [number, number, number, number] = [tx - 55, tx + 55, tz - 25, tz + 240];
    let tries = 0;
    while (this.people.filter((p) => p.role !== 'friend').length < n && tries++ < 4000) {
      const x = area[0] + r() * (area[1] - area[0]);
      const z = area[2] + Math.pow(r(), 1.6) * (area[3] - area[2]); // more of them near the tower
      if (!this.walkable(x, z)) continue;
      if (this.people.some((p) => Math.hypot(p.x - x, p.z - z) < 2.5)) continue;
      const water = this.nearWater(x, z, 4);
      this.add(x, z, water ? 'water' : 'walker', area);
    }
  }

  /** walkers along both quays of the canal, ahead of the boat */
  private spawnQuay(c: Canal, st: { x: number; z: number }, n: number): void {
    const r = this.r;
    const z0 = Math.max(c.z0 + 1, st.z - 20),
      z1 = Math.min(c.z1 - 1, st.z + 260);
    let tries = 0;
    while (this.people.filter((p) => p.role !== 'friend').length < n && tries++ < 4000) {
      const side = r() < 0.5 ? -1 : 1;
      const off = c.hw + 0.8 + Math.pow(r(), 2) * 7;
      const x = c.cx + side * off;
      const z = z0 + r() * (z1 - z0);
      if (!this.walkable(x, z)) continue;
      if (this.people.some((p) => Math.hypot(p.x - x, p.z - z) < 2.2)) continue;
      const lo = c.cx + side * (c.hw + 0.7),
        hi = c.cx + side * (c.hw + 9);
      this.add(x, z, off < c.hw + 3.5 ? 'water' : 'walker', [Math.min(lo, hi), Math.max(lo, hi), z0, z1]);
    }
  }

  /** a solid body for the flight: walkers and people by the water, not the friends you throw past */
  solid(x: number, y: number, z: number): Box | null {
    for (const p of this.people) {
      if (p.role === 'friend' || p.animal) continue;
      const h = HEIGHT * p.scale;
      const by = p.y + p.hop;
      if (y < by || y > by + h) continue;
      if (Math.abs(x - p.x) > 0.24 * p.scale || Math.abs(z - p.z) > 0.24 * p.scale) continue;
      return { min: [p.x - 0.24 * p.scale, by, p.z - 0.24 * p.scale], max: [p.x + 0.24 * p.scale, by + h, p.z + 0.24 * p.scale], color: 0, kind: 'person' };
    }
    return null;
  }

  /** the throw: the friends cheer and start following it */
  launch(): Shout[] {
    for (const p of this.people) p.shouted = false;
    const out: Shout[] = [];
    this.people.forEach((p, i) => {
      if (p.role !== 'friend') return;
      this.set(p, 'cheer', 1.6);
      this.jump(p, 2.4);
      if (!out.length) out.push({ i, say: pick(this.r, ['Go!', 'Nice throw!', 'Fly!']), loud: 0.7 });
    });
    return out;
  }

  /** the run is over: the friends cheer a good one */
  finish(good: boolean): Shout[] {
    const out: Shout[] = [];
    this.people.forEach((p, i) => {
      if (p.role !== 'friend') return;
      if (good) {
        this.set(p, 'cheer', 2.5);
        this.jump(p, 2.6);
        if (!out.length) out.push({ i, say: pick(this.r, ['Yes!', 'What a flight!', 'Amazing!']), loud: 0.8 });
      } else this.set(p, 'idle', 3);
    });
    return out;
  }

  /** back to strolling, for a new throw */
  reset(): void {
    for (const p of this.people) {
      p.shouted = false;
      p.look = null;
      p.hop = p.hopV = 0;
      if (p.role === 'friend') {
        p.mood = 'idle';
        p.heading = this.world.place.kind === 'plane' ? 0 : p.heading;
      } else if (p.mood !== 'walk') this.set(p, 'walk', 2 + this.r() * 4);
    }
  }

  private set(p: Person, mood: Mood, t: number): void {
    p.mood = mood;
    p.t = t;
  }

  private jump(p: Person, v: number): void {
    if (p.hop <= 0) p.hopV = v * (0.85 + this.r() * 0.3);
  }

  private face(p: Person, x: number, z: number): void {
    p.heading = Math.atan2(x - p.x, z - p.z);
  }

  /** move everyone on and react to the craft; returns who shouted what */
  update(dt: number, craft: Watched | null): Shout[] {
    const out: Shout[] = [];
    const r = this.r;
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i];
      // a jump in progress
      if (p.hopV !== 0 || p.hop > 0) {
        p.hopV -= G * dt;
        p.hop += p.hopV * dt;
        if (p.hop <= 0) {
          p.hop = 0;
          p.hopV = 0;
          if (p.mood === 'jump' || p.mood === 'cheer') this.jump(p, p.mood === 'cheer' ? 2.2 : 2.6);
        }
      }
      if (craft) this.react(i, p, craft, out);
      p.t -= dt;
      if (p.look) this.face(p, p.look[0], p.look[2]);
      if (p.mood === 'walk') {
        const nx = p.x + Math.sin(p.heading) * p.speed * dt,
          nz = p.z + Math.cos(p.heading) * p.speed * dt;
        const [x0, x1, z0, z1] = p.area;
        if (nx < x0 || nx > x1 || nz < z0 || nz > z1 || !this.walkable(nx, nz)) {
          p.heading += Math.PI * (0.5 + r());
        } else {
          p.x = nx;
          p.z = nz;
          p.y = this.world.ground(nx, nz).h;
        }
        if (p.t <= 0) this.set(p, r() < 0.3 ? 'idle' : 'walk', 2 + r() * 6);
        if (p.mood === 'walk' && r() < dt * 0.15) p.heading += (r() - 0.5) * 1.2;
      } else if (p.t <= 0) {
        // calm down again
        if (p.role === 'friend') {
          this.set(p, craft?.live ? 'watch' : 'idle', 99);
          if (!craft?.live) p.look = null;
        } else {
          p.look = null;
          this.set(p, r() < 0.5 ? 'walk' : 'idle', 2 + r() * 5);
        }
        if (p.mood !== 'jump' && p.mood !== 'cheer') p.hopV = Math.min(p.hopV, 0);
      }
    }
    return out;
  }

  private react(i: number, p: Person, c: Watched, out: Shout[]): void {
    const r = this.r;
    const [cx, cy, cz] = c.pos;
    const head = p.y + p.hop + 1.55 * p.scale;
    const d = Math.hypot(cx - p.x, cy - head, cz - p.z);
    const flat = Math.hypot(cx - p.x, cz - p.z);
    const say = (s: string, loud: number) => {
      if (p.shouted) return;
      p.shouted = true;
      out.push({ i, say: s, loud });
    };
    if (p.animal) {
      // animals just get out of the way: off at a trot, away from it
      if (d < 6 || (c.kind === 'boat' && Math.abs(cz - p.z) < 5 && Math.abs(cx - p.x) < 12)) {
        p.heading = Math.atan2(p.x - cx, p.z - cz) + (r() - 0.5) * 0.6;
        p.look = null;
        if (p.mood !== 'walk' || p.t < 1) this.set(p, 'walk', 2.5);
      }
      return;
    }
    if (p.role === 'friend') {
      // the friends follow it the whole way
      if (p.mood !== 'cheer') this.set(p, 'watch', Math.max(p.t, 0.5));
      p.look = [cx, cy, cz];
      return;
    }
    if (c.kind === 'plane') {
      // it hit them: bounced off a person
      if (flat < 0.45 * p.scale + 0.1 && cy > p.y && cy < head + 0.3) {
        this.set(p, 'duck', 1.2);
        p.look = [cx, cy, cz];
        p.shouted = false;
        say(pick(r, ['Ouch!', 'Hey!', 'Watch it!']), 1);
        return;
      }
      if (d < 3.5 && cy > p.y) {
        if (p.mood !== 'shout' && p.mood !== 'duck') this.set(p, 'shout', 2.2);
        p.look = [cx, cy, cz];
        say(pick(r, ['Whoa!', 'Look out!', 'Hey!']), 0.9);
        return;
      }
      if (d < 9 && (p.mood === 'walk' || p.mood === 'idle')) {
        // heard it go by: look round, then at it
        this.set(p, 'look', 2.4);
        p.look = [cx, cy, cz];
        return;
      }
      // landed near them: point at it
      if (!c.live && flat < 6 && (p.mood === 'walk' || p.mood === 'idle' || p.mood === 'look')) {
        this.set(p, 'point', 2.5);
        p.look = [cx, cy, cz];
        say(pick(r, ['A paper plane!', 'Look at that!']), 0.5);
      }
      return;
    }
    // a boat: people near the water stop, watch, point and jump as it comes level with them
    const along = Math.abs(cz - p.z);
    if (along > 32 || Math.abs(cx - p.x) > 40) return;
    const byWater = p.role === 'water' || this.nearWater(p.x, p.z, 6);
    if (!byWater) {
      if (along < 12 && p.mood === 'walk') {
        this.set(p, 'look', 2);
        p.look = [cx, cy, cz];
      }
      return;
    }
    p.look = [cx, cy, cz];
    if (along < 7 && c.live) {
      if (p.mood !== 'jump') {
        this.set(p, 'jump', 2.2);
        this.jump(p, 2.6);
      } else p.t = Math.max(p.t, 0.3);
      say(pick(r, ['Look at the boat!', 'Go, little boat!', 'It floats!']), 0.8);
    } else if (along < 16) {
      if (p.mood !== 'jump' && p.mood !== 'point') this.set(p, 'point', 2.5);
      else p.t = Math.max(p.t, 0.3);
    } else if (p.mood === 'walk' || p.mood === 'idle' || p.mood === 'look') this.set(p, 'watch', 2);
    else p.t = Math.max(p.t, 0.3);
  }
}
