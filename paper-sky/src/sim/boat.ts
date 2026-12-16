/**
 * Paper boat on the canal.
 *
 * The folded hat opens into a hull. How well it was folded decides the hull's depth and how
 * fast water seeps in; paper also soaks over time (faster in rain). The boat floats while it
 * has freeboard: displacement = boat + water inside. Waves rock it; if it rolls past the edge
 * of its freeboard, water pours in. Wind pushes on what sticks out of the water, the canal's
 * current carries it, the walls bounce it. Once pushed, it is on its own.
 */
import type { Sheet } from '../fold/paper';
import { footprintIoU } from '../fold/paper';
import { RECIPES, targetRaster, type HullShape, type Recipe } from '../fold/recipes';
import type { Env } from './env';
import { Wind } from './env';
import { SHEET_W } from './plane';
import { batteryMass, motorMass, NO_POWER, PART, paperMass, PowerRun, thrust, type Part, type PowerSetup } from './motor';

export interface BoatModel {
  /** hull length, beam, depth (m) */
  L: number;
  B: number;
  D: number;
  mass: number;
  /** how close the fold is to the paper boat (0..1) */
  quality: number;
  /** seep multiplier (1 = perfect folds) */
  leak: number;
  /** sideways offset of the weight (m) */
  offset: number;
  /** a proper boat, or just a folded raft */
  isBoat: boolean;
  /** paper only (kg); mass is paper plus any motor parts */
  paperMass: number;
  /** how fast this paper soaks compared with 80 g/m² printer paper */
  soakRate: number;
  power: PowerSetup;
  /** motors and battery: at = [across, up from the keel, along (+ = bow)] (m) */
  parts: Part[];
  /** which boat it is: a hull shape, or a flat raft */
  hull: HullShape | 'raft';
  /** the recipe it matched best (null for a raft) */
  recipeId: string | null;
  /** height of what stands above the rim and catches the wind (sail, neck) (m) */
  windage: number;
  /** share of length × beam that floats it */
  fullness: number;
  /** water drag against a pointed paper boat */
  drag: number;
}

/**
 * Motors are taped to the rim (front, middle on the tall middle triangle, or back), two of them
 * side by side; the battery sits in the middle, halfway up inside the hull.
 */
export function boatParts(L: number, B: number, D: number, p: PowerSetup, layers: number, middleUp = 1.6): Part[] {
  if (!p.motors) return [];
  const z = p.place === 'front' ? L * 0.3 : p.place === 'back' ? -L * 0.3 : 0;
  const y = p.place === 'middle' ? D * middleUp : D;
  // the ends of the hat are many layers thick; the middle triangle is two
  const lay = p.place === 'middle' ? 2 : layers;
  const xs = p.motors === 2 ? [B * 0.3, -B * 0.3] : [0];
  const out: Part[] = xs.map((x, i) => ({ kind: 'motor', at: [x, y, z], mass: motorMass(p), layers: lay, prop: p.place === 'back' ? -1 : 1, spin: i ? -1 : 1 }) as Part);
  out.push({ kind: 'battery', at: [0, D * 0.6, 0], mass: batteryMass(p), layers: 2, prop: 1, spin: 1 });
  return out;
}

/** the boat recipes, for matching a folded shape */
const BOATS = (): Recipe[] => RECIPES.filter((r) => r.kind === 'boat' && r.hull);

export function buildBoat(sheet: Sheet, power: PowerSetup = NO_POWER): BoatModel {
  const ras = sheet.raster(1 / 48);
  // the boat design this fold is closest to
  let best: Recipe | null = null,
    q = 0;
  for (const r of BOATS()) {
    const v = footprintIoU(ras, targetRaster(r, 1 / 48));
    if (v > q) (q = v), (best = r);
  }
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    layers = 0,
    cx = 0;
  for (const c of ras.cells) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y);
    layers += c.n;
    cx += c.x * c.n;
  }
  cx /= Math.max(1, layers);
  const avgLayers = layers / Math.max(1, ras.cells.length);
  const W = (maxX - minX) * SHEET_W,
    H = (maxY - minY) * SHEET_W;
  const isBoat = !!best && q > 0.72;
  const quality = Math.max(0, Math.min(1, (q - 0.55) / 0.43));
  const pm = paperMass(power.paper);
  const soakRate = Math.pow(80 / power.paper, 0.7);
  const ends = Math.max(1, Math.round(avgLayers * 1.5));
  if (isBoat && best?.hull) {
    const hs = best.hull;
    // a fold a little bigger or smaller than the design makes a boat to match
    const t = targetRaster(best, 1 / 48);
    let tx0 = Infinity,
      tx1 = -Infinity,
      ty0 = Infinity,
      ty1 = -Infinity;
    for (const c of t.cells) {
      tx0 = Math.min(tx0, c.x);
      tx1 = Math.max(tx1, c.x);
      ty0 = Math.min(ty0, c.y);
      ty1 = Math.max(ty1, c.y);
    }
    const scale = (W + H) / Math.max(1e-6, (tx1 - tx0 + ty1 - ty0) * SHEET_W);
    const L = hs.len * SHEET_W * scale,
      B = hs.beam * SHEET_W * scale,
      D = hs.depth * SHEET_W * scale;
    const parts = boatParts(L, B, D, power, ends, hs.shape === 'classic' ? 1.6 : 1);
    return {
      L,
      B,
      D,
      mass: pm + parts.reduce((a, p) => a + p.mass, 0),
      quality,
      leak: (1 + 5 * (1 - quality)) * hs.leak,
      offset: cx * SHEET_W * 0.6,
      isBoat,
      paperMass: pm,
      soakRate,
      power,
      parts,
      hull: hs.shape,
      recipeId: best.id,
      windage: hs.windage * D,
      fullness: hs.fullness,
      drag: hs.drag,
    };
  }
  // anything else floats like a folded raft: a little rim from the layered edges
  const L = Math.max(0.05, Math.max(W, H)),
    B = Math.max(0.04, Math.min(W, H) * 0.8),
    D = Math.min(0.02, 0.003 + 0.0016 * avgLayers);
  const parts = boatParts(L, B, D, power, ends);
  return {
    L,
    B,
    D,
    mass: pm + parts.reduce((a, p) => a + p.mass, 0),
    quality: quality * 0.4,
    leak: 3.5,
    offset: cx * SHEET_W * 0.6,
    isBoat,
    paperMass: pm,
    soakRate,
    power,
    parts,
    hull: 'raft',
    recipeId: null,
    windage: 0.002,
    fullness: 0.7,
    drag: 1.2,
  };
}

export interface Canal {
  /** centre x, half width (m), water level y, start and end z */
  cx: number;
  hw: number;
  level: number;
  z0: number;
  z1: number;
}

export type BoatOutcome = 'floating' | 'sunk' | 'capsized' | 'harbour' | 'timeout';

export class Voyage {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  roll = 0;
  rollRate = 0;
  pitch = 0;
  water = 0;
  soak = 0;
  t = 0;
  dist = 0;
  outcome: BoatOutcome = 'floating';
  /** how long before it counts as still afloat (s) */
  maxT = 400;
  bumps = 0;
  lastBump = -1;
  splashT = -1;
  readonly startZ: number;
  private wind: Wind;
  private wv: [number, number, number] = [0, 0, 0];
  private flood = 0;
  readonly power: PowerRun | null;
  /** parts that dropped into the water */
  drops: { i: number; x: number; y: number; z: number; t: number }[] = [];
  private lost = 0;

  constructor(
    readonly model: BoatModel,
    readonly env: Env,
    readonly canal: Canal,
    start: { x: number; z: number; speed: number; angle: number },
  ) {
    this.x = start.x;
    this.z = start.z;
    this.startZ = start.z;
    const a = (start.angle * Math.PI) / 180;
    // angle: 0 = straight down the canal (+z), + = towards −x
    this.vx = -Math.sin(a) * start.speed;
    this.vz = Math.cos(a) * start.speed;
    this.heading = Math.atan2(this.vx, this.vz);
    this.wind = new Wind(env, 0, 1);
    this.power = model.power.motors && model.parts.length ? new PowerRun(model.power, model.parts) : null;
  }

  /** boat, motors and battery still on board (kg) */
  get mass(): number {
    return this.model.mass - this.lost;
  }

  /** the parts still on board */
  private onBoard(): Part[] {
    const pw = this.power;
    return pw ? this.model.parts.filter((_, i) => pw.attached(i)) : [];
  }

  /** how far the bow (+) or stern (−) dips from the weight of parts taped near an end (rad) */
  get trim(): number {
    const m = this.model;
    let mom = 0;
    for (const p of this.onBoard()) mom += p.mass * p.at[2];
    return mom / (1000 * m.fullness * ((m.B * m.L ** 3) / 12));
  }

  /** height of the weight above the keel (m) */
  get weightHeight(): number {
    const m = this.model;
    let mh = m.paperMass * m.D * 0.35;
    for (const p of this.onBoard()) mh += p.mass * p.at[1];
    return mh / this.mass;
  }

  /** most water it can hold before the rim reaches the surface (kg) */
  get capacity(): number {
    return Math.max(0.001, 1000 * this.waterplane * this.depth - this.mass);
  }
  get waterplane(): number {
    return this.model.fullness * this.model.L * this.model.B;
  }
  /** hull depth: soaked paper sags */
  get depth(): number {
    return this.model.D * (1 - 0.35 * this.soak);
  }
  get draft(): number {
    return (this.mass + this.water) / (1000 * this.waterplane);
  }
  /** at the lowest end of the rim */
  get freeboard(): number {
    return this.depth - this.draft - (Math.abs(this.trim) * this.model.L) / 2;
  }
  /** wave height (m) from wind and rain */
  get waves(): number {
    return 0.003 + 0.0045 * this.env.wind * (0.6 + this.env.gusts) + 0.002 * this.env.rain;
  }

  advance(dt: number): void {
    const h = 1 / 120;
    let n = Math.round(dt / h);
    while (n-- > 0 && this.outcome === 'floating') this.step(h);
  }

  private step(h: number): void {
    const m = this.model,
      env = this.env,
      c = this.canal;
    this.t += h;
    const cap = this.capacity + this.water;
    // paper soaks
    this.soak = Math.min(1, this.soak + h * (0.0045 + 0.012 * env.rain) * (m.isBoat ? 1 : 2.5) * m.soakRate);
    // seeping
    const fill = this.water / Math.max(1e-6, cap);
    this.water += h * cap * (0.0017 + 0.012 * this.soak * this.soak) * m.leak * (0.6 + fill);
    // rain falls in
    this.water += h * env.rain * 0.00004 * m.L * m.B * 1000;

    this.wind.at(this.x, c.level + 0.1, this.z, this.t, this.wv);
    // rolling: a damped spring, pushed by waves, leaning to the heavy side, weaker with water sloshing inside
    const fb = this.freeboard;
    const d = Math.max(0.001, this.draft);
    const gm = Math.max(0.002, (m.B * m.B) / (12 * d) - this.weightHeight - 0.6 * m.B * fill);
    const w0 = Math.min(11, Math.sqrt((env.gravity * gm) / Math.max(0.01, m.B * m.B * 0.25 + m.D * m.D)));
    const list = Math.max(-0.6, Math.min(0.6, m.offset / gm));
    // the hull follows the slope of the waves (wavelength ~0.5 m) and heels in gusts
    const wavePh = this.t * 2.6 + this.z * 1.3;
    const A = this.waves;
    const slope = A * 12.6 * (Math.sin(wavePh) + 0.5 * Math.sin(this.t * 4.1 + this.x * 2.1 + 1.3));
    const heel = (this.gust() * 0.02) / Math.max(0.02, gm * 10);
    // a single propeller twists the hull the other way
    let twist = 0;
    const pw = this.power;
    const thr: number[] = [];
    if (pw) {
      const airAlong = (this.vx - this.wv[0]) * Math.sin(this.heading) + (this.vz - this.wv[2]) * Math.cos(this.heading);
      for (let i = 0; i < m.parts.length; i++) {
        const T = pw.on(i) ? thrust(pw.left, airAlong) : 0;
        thr.push(T);
        twist += m.parts[i].spin * T * PART.torqueArm;
      }
    }
    const target = list + slope + heel + twist / Math.max(1e-6, this.mass * env.gravity * gm);
    this.rollRate += h * (-w0 * w0 * (this.roll - target) - 2 * 0.25 * w0 * this.rollRate);
    this.roll += h * this.rollRate;
    this.pitch = Math.sin(wavePh * 0.9 + 0.7) * A * 12.6 * 0.6;

    // tipping past the rim lets water pour in
    const edge = Math.atan2(Math.max(0, fb) * 2, m.B);
    const over = Math.abs(this.roll) - edge;
    if (over > 0) {
      this.water += h * cap * over * 2.4;
      if (pw) for (let i = 0; i < m.parts.length; i++) pw.wetten(i, h * over * 4);
      if (this.t - this.splashT > 0.6) this.splashT = this.t;
    }
    if (Math.abs(this.roll) > edge + 0.55 || this.flood > 0) {
      this.flood += h;
      this.water += h * cap * 0.8;
      this.roll += Math.sign(this.roll || 1) * h * 1.5;
    }

    // drift: current + wind on the part above water − water drag
    const lat = this.x - c.cx;
    const prof = Math.max(0, 1 - (lat / c.hw) ** 2);
    const cur = env.current * (0.35 + 0.85 * prof);
    const above = Math.max(0, fb) + m.windage;
    const mass = this.mass + this.water + 1000 * this.waterplane * d * 0.3; // + water dragged along
    const rwx = this.wv[0] - this.vx,
      rwz = this.wv[2] - this.vz;
    const rw = Math.hypot(rwx, rwz);
    const fwArea = m.L * above * 0.8;
    let fx = 0.5 * env.air * 1.1 * fwArea * rw * rwx;
    let fz = 0.5 * env.air * 1.1 * fwArea * rw * rwz;
    const ux = this.vx,
      uz = this.vz - cur;
    const u = Math.hypot(ux, uz);
    const wetArea = (m.B * d + m.L * d * 0.4) * m.drag;
    fx -= 0.5 * 1000 * 0.9 * wetArea * u * ux;
    fz -= 0.5 * 1000 * 0.9 * wetArea * u * uz;
    // the propellers push along the hull; one stopped on one side turns it
    let yaw = 0;
    for (let i = 0; i < thr.length; i++) {
      fx += thr[i] * Math.sin(this.heading);
      fz += thr[i] * Math.cos(this.heading);
      yaw -= thr[i] * m.parts[i].at[0];
    }
    this.vx += (fx / mass) * h;
    this.vz += (fz / mass) * h;
    this.x += this.vx * h;
    this.z += this.vz * h;
    // walls
    const lim = c.hw - m.B * 0.5;
    if (Math.abs(this.x - c.cx) > lim) {
      this.x = c.cx + Math.sign(this.x - c.cx) * lim;
      this.vx *= -0.3;
      if (this.t - this.lastBump > 0.5) {
        this.bumps++;
        this.water += cap * 0.01;
        if (pw) for (let i = 0; i < m.parts.length; i++) pw.wetten(i, 0.04);
        this.rollRate += Math.sign(this.x - c.cx) * 1.2;
      }
      this.lastBump = this.t;
    }
    // a hull driven by a propeller goes where it points (it slides sideways far less than
    // forwards); a drifting one turns to follow the water and the wind
    const driven = !!pw && pw.anyOn;
    if (driven) {
      const sh = Math.sin(this.heading),
        ch = Math.cos(this.heading);
      const lat = (this.vx * ch - (this.vz - cur) * sh) * Math.min(1, h * 2);
      this.vx -= lat * ch;
      this.vz += lat * sh;
    }
    if (u > 0.02) {
      const target = Math.atan2(ux, uz + cur * 0.3);
      let dh = target - this.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      this.heading += dh * Math.min(1, h * (driven ? 0.08 : 1.2));
    }
    this.heading += Math.sin(this.t * 0.7 + this.z) * h * 0.08 * (1 + env.gusts);
    this.heading += (yaw / Math.max(1e-4, mass * m.L * m.L)) * h * 0.4;
    if (pw) this.stepPower(h, A);

    this.dist = this.z - this.startZ;
    if (this.freeboard <= 0) this.outcome = this.flood > 0 ? 'capsized' : 'sunk';
    else if (this.z >= c.z1) this.outcome = 'harbour';
    else if (this.t > this.maxT) this.outcome = 'timeout';
  }

  private stepPower(h: number, waves: number): void {
    const pw = this.power!,
      m = this.model,
      env = this.env;
    const fb = this.freeboard;
    const inside = this.water / (1000 * this.waterplane * 0.7);
    for (let i = 0; i < m.parts.length; i++) {
      if (!pw.attached(i)) continue;
      // rain, spray when the rim is low, and water rising inside the hull
      let w = env.rain * 0.002;
      if (fb < waves * 2) w += (0.02 * (waves * 2 - fb)) / Math.max(1e-4, waves * 2);
      if (inside > m.parts[i].at[1]) w += 0.5;
      if (this.flood > 0) w += 2;
      pw.wetten(i, h * w);
    }
    const before = pw.events.length;
    // rocking gives the mount a little shaking of its own
    pw.step(h, Math.abs(this.rollRate) * 0.5, this.soak);
    for (let e = before; e < pw.events.length; e++) {
      const ev = pw.events[e];
      if (ev.what !== 'loose') continue;
      const p = m.parts[ev.i];
      this.lost += p.mass;
      const sh = Math.sin(this.heading),
        ch = Math.cos(this.heading);
      this.drops.push({ i: ev.i, x: this.x + p.at[0] * ch + p.at[2] * sh, y: this.canal.level + p.at[1], z: this.z - p.at[0] * sh + p.at[2] * ch, t: this.t });
    }
  }

  private gust(): number {
    return Math.sin(this.t * 1.7 + this.z) * this.env.gusts * this.env.wind;
  }
}
