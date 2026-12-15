/**
 * Paper plane: from a folded sheet to a 3D glider, then a small rigid-body flight model.
 *
 * Building: the flat folded sheet is folded in half along its centre line (x = 0) and the
 * wings are folded out at |x| = keel. The strip in between hangs below as the keel. Every
 * raster cell of paper becomes a little mass at its 3D spot (thicker where layers stack),
 * and the cells are grouped into ~60 aerodynamic panels.
 *
 * Flying: each panel is a flat plate. Air hitting it pushes along its normal (with a stall)
 * and rubs along it. Forces and moments add up on a 6-DOF body. Nothing is scripted: a
 * nose-heavy plane dives because its mass sits far ahead of its lift; a lopsided one rolls
 * and spirals; a tail-heavy one pitches up, stalls and tumbles.
 *
 * Body axes: +Z = nose, +Y = up, +X = left wing (the sheet's left half). 1 sheet width = 0.21 m (A4), 5 g of paper.
 */
import type { Sheet } from '../fold/paper';
import type { PlaneFinish } from '../fold/recipes';
import type { Env } from './env';
import { Wind } from './env';

export const SHEET_W = 0.21; // m
export const SHEET_MASS = 0.005; // kg (A4, 80 g/m²)

export interface Panel {
  /** body position relative to the centre of mass (m) */
  r: [number, number, number];
  n: [number, number, number];
  area: number;
  keel: boolean;
}

export interface PlaneModel {
  panels: Panel[];
  mass: number;
  inertia: [number, number, number];
  /** lift slope from the wing's aspect ratio (per rad) */
  cla: number;
  span: number;
  wingArea: number;
  aspect: number;
  /** centre of mass ahead of the centre of lift, in mean chords (0.05–0.25 is good) */
  margin: number;
  /** sideways offset between lift and mass, in span fractions (0 = straight) */
  lateral: number;
  /** cells of paper for drawing: flat (x, y, layers) → used by the renderer */
  finish: PlaneFinish;
  com: [number, number, number];
  length: number;
}

const D2R = Math.PI / 180;

/** 3D body position of a point of the flat folded sheet (before moving the origin to the CoM) */
export function mapFlat(x: number, y: number, f: PlaneFinish, layer = 0): [number, number, number] {
  const s = SHEET_W;
  // the sheet's right half (seen from above, nose up) becomes the right wing: body −X
  const sg = x >= 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 0.0007 + layer * 0.0004;
  if (ax <= f.keel) return [sg * t, -(f.keel - ax) * s, y * s];
  const D = f.dihedral * D2R;
  return [sg * ((ax - f.keel) * Math.cos(D) * s + t), (ax - f.keel) * Math.sin(D) * s, y * s];
}

export function buildPlane(sheet: Sheet, finish: PlaneFinish): PlaneModel {
  const step = 1 / 64;
  const ras = sheet.raster(step);
  const s = SHEET_W;
  const D = finish.dihedral * D2R;
  let total = 0;
  for (const c of ras.cells) total += c.n;
  const cellMass = SHEET_MASS / Math.max(1, total);
  // centre of mass
  let mx = 0,
    my = 0,
    mz = 0;
  for (const c of ras.cells) {
    const p = mapFlat(c.x, c.y, finish);
    mx += p[0] * c.n;
    my += p[1] * c.n;
    mz += p[2] * c.n;
  }
  mx /= total;
  my /= total;
  mz /= total;
  // inertia (diagonal, about the CoM)
  let ix = 0,
    iy = 0,
    iz = 0;
  for (const c of ras.cells) {
    const p = mapFlat(c.x, c.y, finish);
    const dx = p[0] - mx,
      dy = p[1] - my,
      dz = p[2] - mz;
    const m = c.n * cellMass;
    ix += m * (dy * dy + dz * dz);
    iy += m * (dx * dx + dz * dz);
    iz += m * (dx * dx + dy * dy);
  }
  const imin = SHEET_MASS * 1e-4;
  // panels: group cells by region, span bin and chord bin
  let wingMinY = Infinity,
    wingMaxY = -Infinity,
    wingMaxX = 0;
  for (const c of ras.cells)
    if (Math.abs(c.x) > finish.keel) {
      wingMinY = Math.min(wingMinY, c.y);
      wingMaxY = Math.max(wingMaxY, c.y);
      wingMaxX = Math.max(wingMaxX, Math.abs(c.x) - finish.keel);
    }
  const tailY = wingMinY + 0.12;
  const groups = new Map<string, { sx: number; sy: number; sz: number; k: number; keel: boolean; side: number; tail: boolean }>();
  let wingCells = 0,
    copZ = 0,
    copX = 0;
  for (const c of ras.cells) {
    const ax = Math.abs(c.x);
    const side = c.x >= 0 ? -1 : 1; // body side (+X = left wing)
    const keel = ax <= finish.keel;
    const tail = !keel && c.y < tailY;
    const sb = keel ? 0 : Math.floor((ax - finish.keel) / 0.09);
    const cb = Math.floor(c.y / 0.09);
    const key = (keel ? 'k' : 'w') + side + ':' + sb + ':' + cb + (tail ? 't' : '');
    const p = mapFlat(c.x, c.y, finish);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { sx: 0, sy: 0, sz: 0, k: 0, keel, side, tail }));
    g.sx += p[0];
    g.sy += p[1];
    g.sz += p[2];
    g.k++;
    if (!keel) {
      wingCells++;
      copZ += p[2];
      copX += p[0];
    }
  }
  const panels: Panel[] = [];
  const tailA = finish.tail * D2R;
  for (const g of groups.values()) {
    const area = g.k * ras.dA * s * s;
    const r: [number, number, number] = [g.sx / g.k - mx, g.sy / g.k - my, g.sz / g.k - mz];
    let n: [number, number, number];
    if (g.keel) n = [g.side, 0, 0];
    else {
      n = [-g.side * Math.sin(D), Math.cos(D), 0];
      if (g.tail) {
        // trailing edge bent up: the normal leans forward
        const c = Math.cos(tailA),
          sn = Math.sin(tailA);
        n = [n[0] * c, n[1] * c, sn];
      }
    }
    // a folded keel is two layers back to back: count its area once
    panels.push({ r, n, area: g.keel ? area * 0.5 : area, keel: g.keel });
  }
  const wingArea = wingCells * ras.dA * s * s * Math.cos(D);
  const span = 2 * wingMaxX * s * Math.cos(D);
  const aspect = wingArea > 0 ? (span * span) / wingArea : 0;
  const cla = aspect > 0 ? (2 * Math.PI * aspect) / (2 + Math.sqrt(aspect * aspect + 4)) : 1;
  const chord = span > 0 ? wingArea / span : 0.1;
  copZ = wingCells ? copZ / wingCells : mz;
  copX = wingCells ? copX / wingCells : mx;
  const margin = (mz - copZ) / Math.max(0.01, chord);
  const lateral = span > 0 ? (copX - mx) / span : 0;
  return {
    panels,
    mass: SHEET_MASS,
    inertia: [Math.max(imin, ix), Math.max(imin, iy), Math.max(imin, iz)],
    cla,
    span,
    wingArea,
    aspect,
    margin,
    lateral,
    finish,
    com: [mx, my, mz],
    length: (wingMaxY - wingMinY) * s,
  };
}

/** what the world tells the flight */
export interface FlightWorld {
  /** ground height under a point and whether it is water */
  ground(x: number, z: number): { h: number; water: boolean };
  /** a solid box containing the point, or null */
  solid(x: number, y: number, z: number): { min: [number, number, number]; max: [number, number, number] } | null;
}

export type Outcome = 'flying' | 'ground' | 'roof' | 'water' | 'timeout';

export interface Throw {
  pos: [number, number, number];
  /** heading of the throw in the xz plane (unit) */
  dir: [number, number];
  speed: number;
  /** degrees, + = up */
  angle: number;
}

type Q = [number, number, number, number];

function qrot(q: Q, v: [number, number, number], out: [number, number, number]): [number, number, number] {
  const [w, x, y, z] = q;
  const [vx, vy, vz] = v;
  // t = 2 q×v ; v' = v + w t + q×t
  const tx = 2 * (y * vz - z * vy),
    ty = 2 * (z * vx - x * vz),
    tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}

function qinv(q: Q): Q {
  return [q[0], -q[1], -q[2], -q[3]];
}

function qmul(a: Q, b: Q): Q {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}

function qaxis(ax: number, ay: number, az: number, ang: number): Q {
  const s = Math.sin(ang / 2);
  return [Math.cos(ang / 2), ax * s, ay * s, az * s];
}

/** normal-force coefficient of a flat plate at incidence sin = s (0..1) */
function cn(s: number, cla: number): number {
  const sStall = 0.26;
  if (s < sStall) return cla * s;
  return cla * sStall * 0.62 + 1.05 * (s - sStall);
}

export class Flight {
  pos: [number, number, number];
  vel: [number, number, number];
  q: Q;
  w: [number, number, number] = [0, 0, 0];
  t = 0;
  outcome: Outcome = 'flying';
  /** how long before it counts as still flying (s) */
  maxT = 150;
  hits = 0;
  maxDist = 0;
  /** horizontal distance from the throw point */
  dist = 0;
  readonly start: [number, number, number];
  private wind: Wind;
  private tmp: [number, number, number] = [0, 0, 0];
  private tmp2: [number, number, number] = [0, 0, 0];
  private wv: [number, number, number] = [0, 0, 0];
  private still = 0;
  /** time of the last hit (for sounds) */
  lastHit = -1;

  constructor(
    readonly model: PlaneModel,
    readonly env: Env,
    readonly world: FlightWorld,
    th: Throw,
  ) {
    this.pos = [...th.pos];
    this.start = [...th.pos];
    const yaw = Math.atan2(th.dir[0], th.dir[1]); // rotate +Z towards dir
    const pitch = th.angle * D2R;
    // pitch up = rotate the nose (+Z) towards +Y = rotation about −X
    this.q = qmul(qaxis(0, 1, 0, yaw), qaxis(1, 0, 0, -pitch));
    const c = Math.cos(pitch);
    this.vel = [th.dir[0] * c * th.speed, Math.sin(pitch) * th.speed, th.dir[1] * c * th.speed];
    this.wind = new Wind(env, th.dir[0], th.dir[1]);
  }

  /** advance by dt seconds (internally in 1 ms steps) */
  advance(dt: number): void {
    const h = 0.001;
    let n = Math.round(dt / h);
    while (n-- > 0 && this.outcome === 'flying') this.step(h);
  }

  windAt(out: [number, number, number]): [number, number, number] {
    return this.wind.at(this.pos[0], this.pos[1], this.pos[2], this.t, out);
  }

  private step(h: number): void {
    const m = this.model;
    const rho = this.env.air;
    const qi = qinv(this.q);
    this.wind.at(this.pos[0], this.pos[1], this.pos[2], this.t, this.wv);
    const va: [number, number, number] = [this.vel[0] - this.wv[0], this.vel[1] - this.wv[1], this.vel[2] - this.wv[2]];
    const vb = qrot(qi, va, this.tmp);
    const vbx = vb[0],
      vby = vb[1],
      vbz = vb[2];
    const [wx, wy, wz] = this.w;
    let fx = 0,
      fy = 0,
      fz = 0,
      mx = 0,
      my = 0,
      mz = 0;
    for (const p of m.panels) {
      const [rx, ry, rz] = p.r;
      // local air velocity = body velocity + ω × r
      const ux = vbx + (wy * rz - wz * ry);
      const uy = vby + (wz * rx - wx * rz);
      const uz = vbz + (wx * ry - wy * rx);
      const V2 = ux * ux + uy * uy + uz * uz;
      if (V2 < 1e-8) continue;
      const V = Math.sqrt(V2);
      const [nx, ny, nz] = p.n;
      const un = ux * nx + uy * ny + uz * nz;
      const s = un / V;
      const k = 0.5 * rho * V2 * p.area;
      const N = -Math.sign(s) * k * cn(Math.abs(s), p.keel ? 1.4 : m.cla);
      // skin friction along the plate (both faces)
      const tx = ux - un * nx,
        ty = uy - un * ny,
        tz = uz - un * nz;
      const cf = 0.5 * rho * V * p.area * 0.024;
      const px = N * nx - cf * tx,
        py = N * ny - cf * ty,
        pz = N * nz - cf * tz;
      fx += px;
      fy += py;
      fz += pz;
      mx += ry * pz - rz * py;
      my += rz * px - rx * pz;
      mz += rx * py - ry * px;
    }
    // rotational air damping that thin plates get from their own motion (keeps tumbling sane)
    const damp = 0.5 * rho * Math.sqrt(vbx * vbx + vby * vby + vbz * vbz + 1) * 2e-6;
    mx -= wx * damp;
    my -= wy * damp;
    mz -= wz * damp;
    // angular: I ω̇ = M − ω × Iω
    const [Ix, Iy, Iz] = m.inertia;
    const Lx = Ix * wx,
      Ly = Iy * wy,
      Lz = Iz * wz;
    const ax = (mx - (wy * Lz - wz * Ly)) / Ix;
    const ay = (my - (wz * Lx - wx * Lz)) / Iy;
    const az = (mz - (wx * Ly - wy * Lx)) / Iz;
    this.w[0] = clampW(wx + ax * h);
    this.w[1] = clampW(wy + ay * h);
    this.w[2] = clampW(wz + az * h);
    // forces to world
    this.tmp2[0] = fx;
    this.tmp2[1] = fy;
    this.tmp2[2] = fz;
    const fw = qrot(this.q, this.tmp2, this.tmp2);
    const g = this.env.gravity;
    this.vel[0] += (fw[0] / m.mass) * h;
    this.vel[1] += (fw[1] / m.mass - g) * h;
    this.vel[2] += (fw[2] / m.mass) * h;
    const px0 = this.pos[0],
      py0 = this.pos[1],
      pz0 = this.pos[2];
    this.pos[0] += this.vel[0] * h;
    this.pos[1] += this.vel[1] * h;
    this.pos[2] += this.vel[2] * h;
    // orientation: q̇ = ½ q ⊗ (0, ω_body)
    const q = this.q;
    const dq = qmul(q, [0, this.w[0], this.w[1], this.w[2]]);
    for (let i = 0; i < 4; i++) q[i] += 0.5 * h * dq[i];
    const ql = Math.hypot(q[0], q[1], q[2], q[3]);
    for (let i = 0; i < 4; i++) q[i] /= ql;
    this.t += h;

    const dx = this.pos[0] - this.start[0],
      dz = this.pos[2] - this.start[2];
    this.dist = Math.hypot(dx, dz);
    this.maxDist = Math.max(this.maxDist, this.dist);

    // buildings: push out, lose most of the speed, keep falling
    const box = this.world.solid(this.pos[0], this.pos[1], this.pos[2]);
    if (box) {
      if (py0 >= box.max[1] - 0.02) {
        this.pos[1] = box.max[1];
        this.outcome = 'roof';
        return;
      }
      // which face did we come through?
      const pen = [
        [Math.abs(this.pos[0] - box.min[0]), 0, box.min[0] - 0.02],
        [Math.abs(box.max[0] - this.pos[0]), 0, box.max[0] + 0.02],
        [Math.abs(this.pos[2] - box.min[2]), 2, box.min[2] - 0.02],
        [Math.abs(box.max[2] - this.pos[2]), 2, box.max[2] + 0.02],
      ];
      // prefer the face the previous position was outside of
      let best = pen[0];
      for (const p of pen) if (p[0] < best[0]) best = p;
      if (px0 < box.min[0]) best = pen[0];
      else if (px0 > box.max[0]) best = pen[1];
      else if (pz0 < box.min[2]) best = pen[2];
      else if (pz0 > box.max[2]) best = pen[3];
      const ax2 = best[1] as number;
      this.pos[ax2] = best[2] as number;
      this.vel[ax2] *= -0.15;
      const o = ax2 === 0 ? 2 : 0;
      this.vel[o] *= 0.35;
      this.vel[1] *= 0.5;
      this.w[0] += 9 * Math.sin(this.t * 13.1);
      this.w[2] += 7 * Math.cos(this.t * 7.7);
      if (this.t - this.lastHit > 0.3) this.hits++;
      this.lastHit = this.t;
    }

    const gr = this.world.ground(this.pos[0], this.pos[2]);
    if (this.pos[1] <= gr.h + 0.015) {
      this.pos[1] = gr.h + 0.015;
      this.outcome = gr.water ? 'water' : 'ground';
      return;
    }
    // resting on a ledge (barely moving for a while)
    const sp = Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
    this.still = sp < 0.05 ? this.still + h : 0;
    if (this.still > 2) this.outcome = 'roof';
    if (this.t > this.maxT) this.outcome = 'timeout';
  }

  /** world-space orientation as [w, x, y, z] */
  get quat(): Q {
    return this.q;
  }

  speed(): number {
    return Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
  }
}

function clampW(v: number): number {
  return v > 60 ? 60 : v < -60 ? -60 : v;
}

/** plain-language notes on how the plane is balanced */
export function planeNotes(m: PlaneModel): { tag: string; tone: 'good' | 'warn' | 'bad'; text: string }[] {
  const out: { tag: string; tone: 'good' | 'warn' | 'bad'; text: string }[] = [];
  const mg = m.margin;
  if (mg > 0.75) out.push({ tag: 'Nose-heavy', tone: 'bad', text: 'Most of the paper sits far ahead of the wings. Expect a steep dive.' });
  else if (mg > 0.55) out.push({ tag: 'A bit nose-heavy', tone: 'warn', text: 'It will fly fast and come down early. More tail bend helps.' });
  else if (mg < 0) out.push({ tag: 'Tail-heavy', tone: 'bad', text: 'The weight is behind the lift. It will pitch up, stall and tumble.' });
  else if (mg < 0.08) out.push({ tag: 'Twitchy balance', tone: 'warn', text: 'Balance is close to neutral: it may swoop up and down.' });
  else out.push({ tag: 'Well balanced', tone: 'good', text: 'Weight sits just ahead of the lift, like a good glider.' });
  if (m.finish.tail < 3) out.push({ tag: 'Flat tail', tone: 'warn', text: 'Without a little upward bend at the back, paper planes dive.' });
  if (Math.abs(m.lateral) > 0.05) out.push({ tag: 'Lopsided', tone: 'bad', text: 'One wing has more paper or more lift. It will roll and spiral.' });
  else if (Math.abs(m.lateral) > 0.015) out.push({ tag: 'Slightly uneven', tone: 'warn', text: 'A small difference between the wings: a gentle curve.' });
  if (m.aspect < 0.7) out.push({ tag: 'Stubby wings', tone: 'warn', text: 'Short wings give little lift for their drag.' });
  else if (m.aspect > 2.2) out.push({ tag: 'Long wings', tone: 'good', text: 'Long wings glide efficiently.' });
  if (m.finish.tail > 10) out.push({ tag: 'Big tail bend', tone: 'warn', text: 'That much bend slows it down and may stall it.' });
  return out;
}
