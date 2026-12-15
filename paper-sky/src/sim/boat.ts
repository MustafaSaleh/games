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
import { getRecipe, targetRaster } from '../fold/recipes';
import type { Env } from './env';
import { Wind } from './env';
import { SHEET_MASS, SHEET_W } from './plane';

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
}

export function buildBoat(sheet: Sheet): BoatModel {
  const ras = sheet.raster(1 / 48);
  const boat = getRecipe('boat')!;
  const q = footprintIoU(ras, targetRaster(boat, 1 / 48));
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
  const isBoat = q > 0.72;
  const quality = Math.max(0, Math.min(1, (q - 0.55) / 0.43));
  if (isBoat) {
    return { L: W * 0.92, B: H * 0.55, D: H * 0.3, mass: SHEET_MASS, quality, leak: 1 + 5 * (1 - quality), offset: cx * SHEET_W * 0.6, isBoat };
  }
  // anything else floats like a folded raft: a little rim from the layered edges
  return {
    L: Math.max(0.05, Math.max(W, H)),
    B: Math.max(0.04, Math.min(W, H) * 0.8),
    D: Math.min(0.02, 0.003 + 0.0016 * avgLayers),
    mass: SHEET_MASS,
    quality: quality * 0.4,
    leak: 3.5,
    offset: cx * SHEET_W * 0.6,
    isBoat,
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
  }

  /** most water it can hold before the rim reaches the surface (kg) */
  get capacity(): number {
    const m = this.model;
    return Math.max(0.001, 1000 * this.waterplane * this.depth - m.mass);
  }
  private get waterplane(): number {
    return 0.7 * this.model.L * this.model.B;
  }
  /** hull depth: soaked paper sags */
  get depth(): number {
    return this.model.D * (1 - 0.35 * this.soak);
  }
  get draft(): number {
    return (this.model.mass + this.water) / (1000 * this.waterplane);
  }
  get freeboard(): number {
    return this.depth - this.draft;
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
    this.soak = Math.min(1, this.soak + h * (0.0045 + 0.012 * env.rain) * (m.isBoat ? 1 : 2.5));
    // seeping
    const fill = this.water / Math.max(1e-6, cap);
    this.water += h * cap * (0.0017 + 0.012 * this.soak * this.soak) * m.leak * (0.6 + fill);
    // rain falls in
    this.water += h * env.rain * 0.00004 * m.L * m.B * 1000;

    // rolling: a damped spring, pushed by waves, leaning to the heavy side, weaker with water sloshing inside
    const fb = this.freeboard;
    const d = Math.max(0.001, this.draft);
    const gm = Math.max(0.002, (m.B * m.B) / (12 * d) - m.D * 0.35 - 0.6 * m.B * fill);
    const w0 = Math.min(11, Math.sqrt((env.gravity * gm) / Math.max(0.01, m.B * m.B * 0.25 + m.D * m.D)));
    const list = Math.max(-0.6, Math.min(0.6, m.offset / gm));
    // the hull follows the slope of the waves (wavelength ~0.5 m) and heels in gusts
    const wavePh = this.t * 2.6 + this.z * 1.3;
    const A = this.waves;
    const slope = A * 12.6 * (Math.sin(wavePh) + 0.5 * Math.sin(this.t * 4.1 + this.x * 2.1 + 1.3));
    const heel = (this.gust() * 0.02) / Math.max(0.02, gm * 10);
    const target = list + slope + heel;
    this.rollRate += h * (-w0 * w0 * (this.roll - target) - 2 * 0.25 * w0 * this.rollRate);
    this.roll += h * this.rollRate;
    this.pitch = Math.sin(wavePh * 0.9 + 0.7) * A * 12.6 * 0.6;

    // tipping past the rim lets water pour in
    const edge = Math.atan2(Math.max(0, fb) * 2, m.B);
    const over = Math.abs(this.roll) - edge;
    if (over > 0) {
      this.water += h * cap * over * 2.4;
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
    this.wind.at(this.x, c.level + 0.1, this.z, this.t, this.wv);
    const above = Math.max(0, fb) + (m.isBoat ? m.D * 0.9 : 0.002);
    const mass = m.mass + this.water + 1000 * this.waterplane * d * 0.3; // + water dragged along
    const rwx = this.wv[0] - this.vx,
      rwz = this.wv[2] - this.vz;
    const rw = Math.hypot(rwx, rwz);
    const fwArea = m.L * above * 0.8;
    let fx = 0.5 * env.air * 1.1 * fwArea * rw * rwx;
    let fz = 0.5 * env.air * 1.1 * fwArea * rw * rwz;
    const ux = this.vx,
      uz = this.vz - cur;
    const u = Math.hypot(ux, uz);
    const wetArea = m.B * d + m.L * d * 0.4;
    fx -= 0.5 * 1000 * 0.9 * wetArea * u * ux;
    fz -= 0.5 * 1000 * 0.9 * wetArea * u * uz;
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
        this.rollRate += Math.sign(this.x - c.cx) * 1.2;
      }
      this.lastBump = this.t;
    }
    // heading follows the motion through the water, slowly
    if (u > 0.02) {
      const target = Math.atan2(ux, uz + cur * 0.3);
      let dh = target - this.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      this.heading += dh * Math.min(1, h * 1.2);
    }
    this.heading += Math.sin(this.t * 0.7 + this.z) * h * 0.08 * (1 + env.gusts);

    this.dist = this.z - this.startZ;
    if (this.freeboard <= 0) this.outcome = this.flood > 0 ? 'capsized' : 'sunk';
    else if (this.z >= c.z1) this.outcome = 'harbour';
    else if (this.t > this.maxT) this.outcome = 'timeout';
  }

  private gust(): number {
    return Math.sin(this.t * 1.7 + this.z) * this.env.gusts * this.env.wind;
  }
}
