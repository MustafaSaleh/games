/**
 * Environment variables for a throw or a launch: wind, gusts, gravity, air density,
 * waves and rain. Everything is decided before the throw; nothing changes during it
 * except the (seeded, repeatable) gusts.
 */

export type TimeOfDay = 'day' | 'dusk' | 'night';

export interface Env {
  id: string;
  name: string;
  desc: string;
  /** wind speed at 10 m (m/s) */
  wind: number;
  /** direction the wind blows TOWARDS, degrees relative to the throw: 0 = tailwind, 90 = from the left to the right, 180 = headwind */
  windDir: number;
  /** gust strength 0..1 */
  gusts: number;
  gravity: number;
  /** kg/m³ */
  air: number;
  /** canal: current (m/s), rain 0..1 */
  current: number;
  rain: number;
  tod: TimeOfDay;
  seed: number;
}

export const ENVS: Env[] = [
  { id: 'calm', name: 'Calm morning', desc: 'Light breeze, sunshine.', wind: 0.6, windDir: 20, gusts: 0.1, gravity: 9.81, air: 1.2, current: 0.25, rain: 0, tod: 'day', seed: 11 },
  { id: 'breezy', name: 'Breezy afternoon', desc: 'A steady tailwind with gusts. Big distances, some surprises.', wind: 3.2, windDir: 15, gusts: 0.45, gravity: 9.81, air: 1.18, current: 0.4, rain: 0, tod: 'dusk', seed: 23 },
  { id: 'cross', name: 'Crosswind', desc: 'Wind from the left between the towers. A straight flyer still drifts.', wind: 4, windDir: 90, gusts: 0.35, gravity: 9.81, air: 1.2, current: 0.3, rain: 0, tod: 'day', seed: 37 },
  { id: 'night', name: 'Rainy night', desc: 'City lights, drizzle and a gusty headwind. Paper soaks faster.', wind: 2.2, windDir: 170, gusts: 0.5, gravity: 9.81, air: 1.24, current: 0.5, rain: 0.8, tod: 'night', seed: 51 },
  { id: 'moon', name: 'Moon gravity', desc: 'Same city, Earth air, one sixth of the gravity. Just to see.', wind: 0.5, windDir: 0, gusts: 0.1, gravity: 1.62, air: 1.2, current: 0.25, rain: 0, tod: 'night', seed: 63 },
];

export function getEnv(id: string): Env {
  return ENVS.find((e) => e.id === id) ?? ENVS[0];
}

export const GRAVITY_PRESETS = [
  { id: 'earth', name: 'Earth', g: 9.81 },
  { id: 'mars', name: 'Mars', g: 3.71 },
  { id: 'moon', name: 'Moon', g: 1.62 },
];

/** smooth, repeatable gust noise: a sum of a few sines with seeded phases */
export class Wind {
  private ph: number[] = [];
  private bx: number;
  private bz: number;
  constructor(
    private env: Env,
    /** the throw direction in the world (unit, xz) */
    dirX: number,
    dirZ: number,
  ) {
    let s = env.seed * 9301 + 49297;
    for (let i = 0; i < 12; i++) {
      s = (s * 233280 + 12345) % 2147483647;
      this.ph.push((s / 2147483647) * Math.PI * 2);
    }
    const a = (env.windDir * Math.PI) / 180;
    // turn the throw direction towards the thrower's right by the wind angle
    // (y-up, right-handed: facing +z, the right hand points to −x)
    const c = Math.cos(a),
      sn = Math.sin(a);
    const rx = -dirZ,
      rz = dirX;
    this.bx = (dirX * c + rx * sn) * env.wind;
    this.bz = (dirZ * c + rz * sn) * env.wind;
  }

  /** wind velocity at a point and time (m/s, world) */
  at(x: number, y: number, z: number, t: number, out: [number, number, number]): [number, number, number] {
    const h = Math.max(0.5, y);
    const prof = Math.min(1.25, Math.pow(h / 10, 0.16));
    const g = this.env.gusts * this.env.wind;
    const p = this.ph;
    const gx = Math.sin(t * 0.7 + p[0] + x * 0.011) * 0.6 + Math.sin(t * 1.9 + p[1] + z * 0.017) * 0.4;
    const gz = Math.sin(t * 0.5 + p[2] + z * 0.009) * 0.6 + Math.sin(t * 2.3 + p[3] + x * 0.013) * 0.4;
    const gy = Math.sin(t * 1.1 + p[4] + x * 0.02) * 0.5 + Math.sin(t * 2.9 + p[5] + z * 0.015) * 0.5;
    out[0] = this.bx * prof + gx * g;
    out[1] = gy * g * 0.35;
    out[2] = this.bz * prof + gz * g;
    return out;
  }
}
