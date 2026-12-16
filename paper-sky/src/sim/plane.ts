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
import type { Raster, Sheet } from '../fold/paper';
import type { PlaneFinish } from '../fold/recipes';
import type { Env } from './env';
import { Wind } from './env';
import { batteryMass, motorMass, NO_POWER, PART, paperMass, PowerRun, thrust, type Part, type PowerSetup } from './motor';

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
  /** paper only (kg) */
  paperMass: number;
  /** the motor setup and its parts (positions in the folded plane's frame, like com) */
  power: PowerSetup;
  parts: Part[];
  /** which parts are still on (a part that came loose adds no mass) */
  kept: boolean[];
  /** the tip of the nose, ahead of the centre of mass (m) */
  nose: number;
  /** layers of paper at the nose (more layers crush less) */
  noseLayers: number;
  /** extra air drag from crumpled paper (m², with its drag coefficient) */
  damageDrag?: number;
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

/** where the motor(s) and the battery get taped on, and how many layers of paper are under the tape */
export function planeParts(ras: Raster, f: PlaneFinish, p: PowerSetup, paperCom: [number, number, number]): Part[] {
  if (!p.motors) return [];
  const s = SHEET_W;
  const k = f.keel;
  const keel = ras.cells.filter((c) => Math.abs(c.x) <= k);
  const wing = ras.cells.filter((c) => Math.abs(c.x) > k);
  if (!keel.length) return [];
  let kMax = -Infinity,
    kMin = Infinity,
    wMax = 0;
  for (const c of keel) {
    kMax = Math.max(kMax, c.y);
    kMin = Math.min(kMin, c.y);
  }
  for (const c of wing) wMax = Math.max(wMax, Math.abs(c.x) - k);
  // layers under a strip of tape across the folded keel: both halves are pressed together
  const keelLayers = (y0: number, y1: number): number => {
    let l = 0,
      r = 0;
    for (const c of keel)
      if (c.y >= y0 && c.y <= y1) {
        if (c.x < 0) l = Math.max(l, c.n);
        else r = Math.max(r, c.n);
      }
    return Math.max(1, l + r);
  };
  const motorM = motorMass(p);
  const ym = paperCom[2] / s;
  const out: Part[] = [];
  if (p.motors === 1) {
    const y = -0.45 * k * s;
    if (p.place === 'front') out.push({ kind: 'motor', at: [0, y, kMax * s - 0.004], mass: motorM, layers: keelLayers(kMax - 0.08, kMax), prop: 1, spin: 1 });
    else if (p.place === 'back') out.push({ kind: 'motor', at: [0, y, kMin * s + 0.004], mass: motorM, layers: keelLayers(kMin, kMin + 0.08), prop: -1, spin: 1 });
    else {
      // on top of the centre fold, between the wing roots, propeller clear of the paper
      let l = 0,
        r = 0;
      for (const c of ras.cells)
        if (Math.abs(Math.abs(c.x) - k) < 0.04 && Math.abs(c.y - ym) < 0.05) {
          if (c.x < 0) l = Math.max(l, c.n);
          else r = Math.max(r, c.n);
        }
      out.push({ kind: 'motor', at: [0, 0.006, paperCom[2]], mass: motorM, layers: Math.max(1, l + r), prop: 1, spin: 1 });
    }
  } else {
    const ax = k + 0.45 * wMax;
    for (const side of [1, -1] as const) {
      const near = wing.filter((c) => Math.sign(c.x) === side && Math.abs(Math.abs(c.x) - ax) < 0.035);
      if (!near.length) continue;
      let le = -Infinity,
        te = Infinity;
      for (const c of near) {
        le = Math.max(le, c.y);
        te = Math.min(te, c.y);
      }
      const yy = p.place === 'front' ? le - 0.02 : p.place === 'back' ? te + 0.02 : (le + te) / 2;
      let layers = 1;
      for (const c of near) if (Math.abs(c.y - yy) < 0.05) layers = Math.max(layers, c.n);
      const at = mapFlat(side * ax, yy, f);
      at[1] += 0.004;
      at[2] += p.place === 'front' ? -0.004 + 0.02 * s : p.place === 'back' ? 0.004 - 0.02 * s : 0;
      out.push({ kind: 'motor', at, mass: motorM, layers, prop: p.place === 'back' ? -1 : 1, spin: side });
    }
    // a wing too small to carry it: fall back to the centre
    if (out.length < 2) out.length = 0;
    if (!out.length) return planeParts(ras, f, { ...p, motors: 1 }, paperCom);
  }
  out.push({ kind: 'battery', at: [0, -0.6 * k * s, paperCom[2]], mass: batteryMass(p), layers: keelLayers(ym - 0.05, ym + 0.05), prop: 1, spin: 1 });
  return out;
}

export function buildPlane(sheet: Sheet, finish: PlaneFinish, power: PowerSetup = NO_POWER, kept?: boolean[]): PlaneModel {
  const step = 1 / 64;
  const ras = sheet.raster(step);
  const s = SHEET_W;
  const D = finish.dihedral * D2R;
  const pMass = paperMass(power.paper);
  let total = 0;
  for (const c of ras.cells) total += c.n;
  const cellMass = pMass / Math.max(1, total);
  // centre of mass of the paper
  let px = 0,
    py = 0,
    pz = 0;
  for (const c of ras.cells) {
    const p = mapFlat(c.x, c.y, finish);
    px += p[0] * c.n;
    py += p[1] * c.n;
    pz += p[2] * c.n;
  }
  px /= total;
  py /= total;
  pz /= total;
  // the motor parts are point masses
  const parts = planeParts(ras, finish, power, [px, py, pz]);
  const keep = parts.map((_, i) => kept?.[i] ?? true);
  let mass = pMass,
    mx = px * pMass,
    my = py * pMass,
    mz = pz * pMass;
  parts.forEach((p, i) => {
    if (!keep[i]) return;
    mass += p.mass;
    mx += p.at[0] * p.mass;
    my += p.at[1] * p.mass;
    mz += p.at[2] * p.mass;
  });
  mx /= mass;
  my /= mass;
  mz /= mass;
  // inertia (diagonal, about the CoM)
  let ix = 0,
    iy = 0,
    iz = 0;
  const addI = (p: [number, number, number], m: number) => {
    const dx = p[0] - mx,
      dy = p[1] - my,
      dz = p[2] - mz;
    ix += m * (dy * dy + dz * dz);
    iy += m * (dx * dx + dz * dz);
    iz += m * (dx * dx + dy * dy);
  };
  for (const c of ras.cells) addI(mapFlat(c.x, c.y, finish), c.n * cellMass);
  parts.forEach((p, i) => keep[i] && addI(p.at, p.mass));
  const imin = mass * 1e-4;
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
  // the nose: the front 2 cm of paper, and how many layers it has
  let noseY = -Infinity;
  for (const c of ras.cells) noseY = Math.max(noseY, c.y);
  let nl = 0,
    nc = 0;
  for (const c of ras.cells)
    if (c.y > noseY - 0.1) {
      nl += c.n;
      nc++;
    }
  const noseLayers = nc ? nl / nc : 1;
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
    mass,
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
    paperMass: pMass,
    power,
    parts,
    kept: keep,
    nose: noseY * s - mz,
    noseLayers,
  };
}

/**
 * Crash damage. Paper bends back up to a small knock; past that, the energy of the speed into
 * the obstacle (½ m v², only the part straight into it) goes into crushing or bending paper.
 * Whatever touches first takes it: the nose crumples (more layers crush less, and heavier
 * paper is stiffer), a wing tip bends up, or a flat side spreads the knock over both wings.
 * A glancing touch bends; a hard hit head-on crumples; a crumpled nose loses its lift and
 * drags, so the plane dives; bent tips roll it; past a crushed third it is a wad.
 */
export interface Damage {
  /** nose crushed back (m) */
  crumple: number;
  /** nose bent sideways (rad, + = towards the left wing) and down (rad) */
  yaw: number;
  droop: number;
  /** wing tips bent (rad, + = up): left, right */
  wings: [number, number];
}

export type DamageLevel = 'none' | 'bent' | 'crumpled' | 'wrecked';

export const NO_DAMAGE: Damage = { crumple: 0, yaw: 0, droop: 0, wings: [0, 0] };

/** what touches first in a hit */
export type HitPart = 'nose' | 'left' | 'right' | 'flat-top' | 'flat-belly';

export function damageLevel(d: Damage, length: number): DamageLevel {
  const c = d.crumple / Math.max(0.01, length);
  const bend = Math.max(Math.abs(d.yaw), Math.abs(d.droop), Math.abs(d.wings[0]), Math.abs(d.wings[1]));
  if (c > 0.35 || bend > 1.3) return 'wrecked';
  if (c > 0.08) return 'crumpled';
  if (c > 0.015 || bend > 0.05) return 'bent';
  return 'none';
}

/** air drag of the crushed and bent paper */
export function damageDrag(d: Damage): number {
  return d.crumple * 0.035 + (Math.abs(d.wings[0]) + Math.abs(d.wings[1])) * 0.0006 + Math.abs(d.yaw) * 0.0004;
}

/**
 * Add one hit to the damage. vn: speed straight into the obstacle (m/s); vt: speed along it;
 * side: which way the paper is dragged along it, across the plane (+ = towards the left wing).
 * Returns the energy that went into the paper (J).
 */
export function addImpact(m: PlaneModel, d: Damage, part: HitPart, vn: number, vt: number, side: number, soft = 1): number {
  const pf = Math.pow(m.power.paper / 80, 1.5);
  const E = 0.5 * m.mass * vn * vn * soft;
  // up to about 1.5 mJ (under 1 m/s head-on) the paper just springs back
  const Ea = Math.max(0, E - 0.0015 * pf);
  if (Ea <= 0) return 0;
  const L = Math.max(0.05, m.length);
  if (part === 'nose') {
    // crushing force of the folded nose: about 3.5 N for four layers of 80 g/m²
    const Fc = 3.5 * Math.max(0.5, m.noseLayers / 4) * pf;
    const dc = Math.min(L * 0.7 - d.crumple, Ea / Fc);
    d.crumple += Math.max(0, dc);
    // a crushed nose buckles down; dragged along the wall, it bends sideways
    d.droop = Math.min(0.7, d.droop + (Math.max(0, dc) / L) * 1.6);
    const slide = vt / Math.max(0.01, Math.hypot(vn, vt));
    d.yaw = Math.max(-0.6, Math.min(0.6, d.yaw + side * slide * Math.min(0.5, Ea / (0.3 * pf))));
  } else if (part === 'left' || part === 'right') {
    const i = part === 'left' ? 0 : 1;
    d.wings[i] = Math.min(1.5, d.wings[i] + Ea / (0.05 * pf));
  } else {
    // flat against it: the knock is spread over both wings, which bend away from it
    const b = Ea / (0.15 * pf);
    const sg = part === 'flat-belly' ? 1 : -1;
    d.wings[0] = Math.max(-1.5, Math.min(1.5, d.wings[0] + sg * b));
    d.wings[1] = Math.max(-1.5, Math.min(1.5, d.wings[1] + sg * b));
  }
  return Ea;
}

/** the plane as it flies with this damage: crushed panels lose their lift, bent ones point elsewhere */
export function damagedModel(m: PlaneModel, d: Damage): PlaneModel {
  const L = Math.max(0.05, m.length);
  const front = m.nose;
  const z0 = front - 0.3 * L;
  const half = Math.max(0.01, m.span / 2);
  const wrecked = damageLevel(d, L) === 'wrecked';
  const rot = (n: [number, number, number], ax: 0 | 1 | 2, a: number): [number, number, number] => {
    if (!a) return n;
    const c = Math.cos(a),
      s = Math.sin(a);
    if (ax === 0) return [n[0], n[1] * c - n[2] * s, n[1] * s + n[2] * c];
    if (ax === 1) return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
    return [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]];
  };
  const panels = m.panels.map((p) => {
    let area = p.area;
    let n = p.n;
    if (p.r[2] > front - d.crumple) area *= 0.15;
    const w = Math.max(0, Math.min(1, (p.r[2] - z0) / Math.max(1e-6, front - z0)));
    if (w > 0) {
      // a bent nose tip acts like a small front rudder; the keel is the part
      // that catches the air sideways, and only its tip is really bent
      n = rot(n, 1, d.yaw * w * (p.keel ? 0.3 * w : 1));
      n = rot(n, 0, d.droop * w);
    }
    if (!p.keel) {
      const left = p.r[0] > 0;
      const tip = Math.abs(p.r[0]) / half;
      const b = d.wings[left ? 0 : 1];
      if (tip > 0.45 && b) n = rot(n, 2, (left ? 1 : -1) * 0.6 * b * Math.min(1, (tip - 0.45) / 0.3));
    }
    if (wrecked) area *= 0.4;
    return { ...p, area, n };
  });
  return { ...m, panels, damageDrag: damageDrag(d) + (wrecked ? 0.004 : 0) };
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
  /** times it bumped into a person */
  people = 0;
  private lastPerson = -1;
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
  /** the motor, battery and tape, if fitted */
  readonly power: PowerRun | null;
  /** parts that came off: where and how fast they were going (for the pictures) */
  drops: { i: number; pos: [number, number, number]; vel: [number, number, number]; t: number }[] = [];
  private shock = 0;
  /** what the hits did to the paper so far */
  damage: Damage = { ...NO_DAMAGE, wings: [0, 0] };
  /** each hit: when, how fast straight into it, the angle to the surface, what touched first */
  impacts: { t: number; speed: number; angle: number; part: HitPart; energy: number; ground: boolean }[] = [];
  /** the plane before any damage (without the parts that came off) */
  private undamaged: PlaneModel;

  constructor(
    public model: PlaneModel,
    readonly env: Env,
    readonly world: FlightWorld,
    th: Throw,
    /** rebuild the plane without the parts that came off */
    private remodel?: (kept: boolean[]) => PlaneModel,
  ) {
    this.power = model.power.motors && model.parts.length ? new PowerRun(model.power, model.parts) : null;
    this.undamaged = model;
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
    // the motors push along the nose; the propellers twist the plane the other way
    const pw = this.power;
    if (pw) {
      const left = pw.left;
      let area = 0;
      for (let i = 0; i < m.parts.length; i++) {
        if (!pw.attached(i)) continue;
        const pt = m.parts[i];
        area += pt.kind === 'motor' ? PART.motorArea : PART.batteryArea;
        if (!pw.on(i)) continue;
        const rx = pt.at[0] - m.com[0],
          ry = pt.at[1] - m.com[1];
        const inflow = vbz + (wx * ry - wy * rx);
        const T = thrust(left, inflow);
        fz += T;
        mx += ry * T;
        my -= rx * T;
        mz += pt.spin * T * PART.torqueArm;
      }
      // the parts are blunt: a little drag of their own
      const vv = Math.sqrt(vbx * vbx + vby * vby + vbz * vbz);
      const kd = 0.5 * rho * vv * area;
      fx -= kd * vbx;
      fy -= kd * vby;
      fz -= kd * vbz;
    }
    // crumpled paper is blunt
    if (m.damageDrag) {
      const vv = Math.sqrt(vbx * vbx + vby * vby + vbz * vbz);
      const kd = 0.5 * rho * vv * m.damageDrag;
      fx -= kd * vbx;
      fy -= kd * vby;
      fz -= kd * vbz;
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
    // the steady pull the parts feel (air forces only; gravity pulls the tape and the paper alike)
    this.shock = Math.hypot(fw[0], fw[1], fw[2]) / m.mass;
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
    if (box && (box as { kind?: string }).kind === 'person') {
      // a person: soft, and they flinch, so it glances off sideways and drops
      const cxp = (box.min[0] + box.max[0]) / 2,
        czp = (box.min[2] + box.max[2]) / 2;
      let nx = this.pos[0] - cxp,
        nz = this.pos[2] - czp;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      const v0: [number, number, number] = [this.vel[0], this.vel[1], this.vel[2]];
      if (this.t - this.lastPerson > 0.4) {
        this.hit([nx, 0, nz], v0, false, 0.35);
        this.people++;
      }
      this.lastPerson = this.t;
      const hw = (box.max[0] - box.min[0]) / 2 + 0.03;
      this.pos[0] = cxp + nx * hw * 1.42;
      this.pos[2] = czp + nz * hw * 1.42;
      const vn = this.vel[0] * nx + this.vel[2] * nz;
      if (vn < 0) {
        this.vel[0] -= 1.3 * vn * nx;
        this.vel[2] -= 1.3 * vn * nz;
      }
      this.vel[0] *= 0.4;
      this.vel[2] *= 0.4;
      this.vel[1] = Math.min(this.vel[1], 0) * 0.5;
      this.w[1] += 6 * Math.sin(this.t * 11.3);
    } else if (box) {
      if (py0 >= box.max[1] - 0.02) {
        this.pos[1] = box.max[1];
        this.hit([0, 1, 0], [this.vel[0], this.vel[1], this.vel[2]], true);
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
      const vin = Math.abs(this.vel[ax2]);
      const v0: [number, number, number] = [this.vel[0], this.vel[1], this.vel[2]];
      const wn: [number, number, number] = [0, 0, 0];
      wn[ax2] = best === pen[0] || best === pen[2] ? -1 : 1;
      if (this.t - this.lastHit > 0.3) this.hit(wn, v0, false);
      this.pos[ax2] = best[2] as number;
      this.vel[ax2] *= -0.15;
      const o = ax2 === 0 ? 2 : 0;
      this.vel[o] *= 0.35;
      this.vel[1] *= 0.5;
      this.w[0] += 9 * Math.sin(this.t * 13.1);
      this.w[2] += 7 * Math.cos(this.t * 7.7);
      // the knock: the speed lost over about 10 ms of crumpling paper
      const dv = Math.hypot(this.vel[0] - v0[0], this.vel[1] - v0[1], this.vel[2] - v0[2]);
      this.shock = Math.max(this.shock, dv / 0.01);
      // a propeller in front hits the wall first and snaps above about 3 m/s
      if (this.power && vin > 3) for (let i = 0; i < m.parts.length; i++) if (m.parts[i].kind === 'motor' && m.parts[i].prop === 1) this.power.fail(i, 'broken');
      if (this.t - this.lastHit > 0.3) this.hits++;
      this.lastHit = this.t;
    }

    if (this.power) this.stepPower(h);

    const gr = this.world.ground(this.pos[0], this.pos[2]);
    if (this.pos[1] <= gr.h + 0.015) {
      this.pos[1] = gr.h + 0.015;
      // landing: water takes the knock; grass softens it
      if (!gr.water) this.hit([0, 1, 0], [this.vel[0], this.vel[1], this.vel[2]], true, (gr as { lawn?: boolean }).lawn ? 0.5 : 1);
      this.outcome = gr.water ? 'water' : 'ground';
      return;
    }
    // resting on a ledge (barely moving for a while)
    const sp = Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
    this.still = sp < 0.05 ? this.still + h : 0;
    if (this.still > 2) this.outcome = 'roof';
    if (this.t > this.maxT) this.outcome = 'timeout';
  }

  /** a knock against a surface with outward normal wn at velocity v: what touched first, and the damage */
  private hit(wn: [number, number, number], v: [number, number, number], ground: boolean, soft = 1): void {
    const vn = -(v[0] * wn[0] + v[1] * wn[1] + v[2] * wn[2]);
    if (vn <= 0) return;
    const tv: [number, number, number] = [v[0] + vn * wn[0], v[1] + vn * wn[1], v[2] + vn * wn[2]];
    const vt = Math.hypot(tv[0], tv[1], tv[2]);
    const into: [number, number, number] = [-wn[0], -wn[1], -wn[2]];
    const nose = qrot(this.q, [0, 0, 1], [0, 0, 0]),
      left = qrot(this.q, [1, 0, 0], [0, 0, 0]),
      up = qrot(this.q, [0, 1, 0], [0, 0, 0]);
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cn = dot(nose, into),
      cl = dot(left, into),
      cu = dot(up, into);
    let part: HitPart;
    if (cn > 0.55) part = 'nose';
    else if (Math.abs(cl) > 0.6) part = cl > 0 ? 'left' : 'right';
    else part = cu > 0 ? 'flat-top' : 'flat-belly';
    const side = vt > 1e-6 ? dot(left, tv) / vt : 0;
    const m = this.undamaged;
    const energy = addImpact({ ...m, mass: this.model.mass }, this.damage, part, vn, vt, side, soft);
    this.impacts.push({ t: this.t, speed: Math.hypot(vn, vt), angle: Math.atan2(vn, vt) / D2R, part, energy, ground });
    if (energy > 0 && !ground) this.model = damagedModel(this.undamaged, this.damage);
  }

  /** how bad the damage is */
  get damageLevel(): DamageLevel {
    return damageLevel(this.damage, this.undamaged.length);
  }

  private stepPower(h: number): void {
    const pw = this.power!;
    const before = pw.events.length;
    pw.step(h, this.shock);
    for (let e = before; e < pw.events.length; e++) {
      const ev = pw.events[e];
      if (ev.what !== 'loose') continue;
      const m = this.model;
      const pt = m.parts[ev.i];
      const r = qrot(this.q, [pt.at[0] - m.com[0], pt.at[1] - m.com[1], pt.at[2] - m.com[2]], [0, 0, 0]);
      this.drops.push({ i: ev.i, pos: [this.pos[0] + r[0], this.pos[1] + r[1], this.pos[2] + r[2]], vel: [...this.vel], t: this.t });
      if (!this.remodel) continue;
      // the plane is lighter now, and its balance point moves
      const nm = this.remodel(m.parts.map((_, i) => pw.attached(i)));
      this.undamaged = nm;
      const d = qrot(this.q, [nm.com[0] - m.com[0], nm.com[1] - m.com[1], nm.com[2] - m.com[2]], [0, 0, 0]);
      this.pos[0] += d[0];
      this.pos[1] += d[1];
      this.pos[2] += d[2];
      this.model = damageLevel(this.damage, nm.length) === 'none' && !this.damage.crumple ? nm : damagedModel(nm, this.damage);
    }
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
