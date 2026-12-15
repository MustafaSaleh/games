/**
 * The optional micro motor: a coreless 6×15 mm DC motor with a 31 mm two-blade propeller,
 * powered by a small 1S LiPo, all held on with clear tape. Toy-scale numbers, the kind of
 * parts found in palm-sized RC planes:
 *
 *  - motor 1.7 g, propeller 0.12 g, wires 0.2 g, each strip of tape 0.08 g
 *  - LiPo 20 / 50 / 100 mAh weighs 0.8 / 1.5 / 2.8 g
 *  - about 7 g of static thrust per motor at 3.7 V, drawing about 0.7 A
 *  - the propeller stops pushing at about 12 m/s; the faster the craft already goes, the less
 *    it can push (thrust falls to zero at that speed, and turns into drag past it)
 *  - the battery runs from 4.15 V down to 3.4 V; thrust goes with the voltage squared, so it
 *    fades as the battery empties, then stops
 *  - the propeller twists the craft the other way (torque, about 3 mm × thrust); two motors
 *    spin in opposite directions and cancel it
 *
 * Tape: each strip holds about 0.2 N on a single layer of 80 g/m² paper before it peels or
 * tears the paper; more layers under it hold better (√layers, up to 4). Spinning propellers
 * shake the mount (cheap props are never perfectly balanced) and the shaking slowly works the
 * tape loose; knocks add a sharp load. When the load is more than the grip, the part comes off.
 * Water weakens tape and shorts the motor.
 */

export type MotorPlace = 'front' | 'middle' | 'back';
export type MotorCount = 0 | 1 | 2;
export type BatterySize = 20 | 50 | 100;
export type TapeStrips = 1 | 2 | 3;
export type PaperGsm = 60 | 80 | 160;

export interface PowerSetup {
  motors: MotorCount;
  place: MotorPlace;
  battery: BatterySize;
  tape: TapeStrips;
  paper: PaperGsm;
}

export const NO_POWER: PowerSetup = { motors: 0, place: 'front', battery: 50, tape: 2, paper: 80 };

export const MOTOR_COUNTS: MotorCount[] = [0, 1, 2];
export const MOTOR_PLACES: MotorPlace[] = ['front', 'middle', 'back'];
export const BATTERY_SIZES: BatterySize[] = [20, 50, 100];
export const TAPE_STRIPS: TapeStrips[] = [1, 2, 3];
export const PAPER_GSMS: PaperGsm[] = [60, 80, 160];

export const PART = {
  motor: 0.0017,
  prop: 0.00012,
  wire: 0.0002,
  tape: 0.00008,
  /** N per motor at 3.7 V */
  thrust: 0.068,
  /** m/s at 3.7 V */
  pitchSpeed: 12,
  /** A per motor */
  current: 0.7,
  /** reaction torque / thrust (m) */
  torqueArm: 0.003,
  /** N per strip on one layer of 80 g/m² paper */
  grip: 0.2,
  /** peak shaking load per motor at full voltage (N) */
  shake: 0.13,
  /** how fast shaking loosens one strip on one layer (per second) */
  loosen: 0.02,
  /** frontal area of the motor and of the battery (m²), for their drag */
  motorArea: 0.00003,
  batteryArea: 0.00004,
};

export const BATTERY_MASS: Record<BatterySize, number> = { 20: 0.0008, 50: 0.0015, 100: 0.0028 };

/** A4 is 0.0625 m² */
export function paperMass(gsm: number): number {
  return (0.0625 * gsm) / 1000;
}

export function clean(p: Partial<PowerSetup> | null | undefined): PowerSetup {
  const o = { ...NO_POWER, ...(p ?? {}) };
  return {
    motors: MOTOR_COUNTS.includes(o.motors) ? o.motors : 0,
    place: MOTOR_PLACES.includes(o.place) ? o.place : 'front',
    battery: BATTERY_SIZES.includes(o.battery) ? o.battery : 50,
    tape: TAPE_STRIPS.includes(o.tape) ? o.tape : 2,
    paper: PAPER_GSMS.includes(o.paper) ? o.paper : 80,
  };
}

/** total weight the motor setup adds (kg): motors, props, wires, battery and tape */
export function addedMass(p: PowerSetup): number {
  if (!p.motors) return 0;
  const parts = p.motors + 1; // each motor and the battery get their own strips
  return p.motors * (PART.motor + PART.prop + PART.wire) + BATTERY_MASS[p.battery] + parts * p.tape * PART.tape;
}

/** how long the battery runs the motors at full power (s); 80% of the capacity is usable */
export function runTime(p: PowerSetup): number {
  if (!p.motors) return 0;
  return ((0.8 * p.battery) / 1000 / (PART.current * p.motors)) * 3600;
}

/** battery voltage with `left` (0..1) of its charge left */
export function volts(left: number): number {
  return 3.4 + 0.75 * Math.max(0, Math.min(1, left));
}

/**
 * thrust of one motor (N) with `left` of the battery left, the air coming at the propeller at
 * `inflow` m/s (the craft's speed through the air along the motor's axis)
 */
export function thrust(left: number, inflow: number): number {
  if (left <= 0) return 0;
  const k = volts(left) / 3.7;
  const vp = PART.pitchSpeed * k;
  return PART.thrust * k * k * Math.max(-0.3, 1 - inflow / vp);
}

/** static thrust of the whole setup on a full battery (N) */
export function staticThrust(p: PowerSetup): number {
  return p.motors * thrust(1, 0);
}

/** how hard the tape holds a part at the start (N) */
export function grip(strips: number, layers: number, gsm: number): number {
  return strips * PART.grip * Math.sqrt(Math.max(1, Math.min(4, layers))) * Math.sqrt(gsm / 80);
}

/** a motor or the battery, as it sits on the craft */
export interface Part {
  kind: 'motor' | 'battery';
  /** position in the craft's own frame (m) */
  at: [number, number, number];
  mass: number;
  /** layers of paper under the tape */
  layers: number;
  /** +1: propeller in front of the motor (pulls), −1: behind it (pushes) */
  prop: 1 | -1;
  /** spin direction for the torque: +1 / −1 */
  spin: 1 | -1;
}

export function motorMass(p: PowerSetup): number {
  return PART.motor + PART.prop + PART.wire + p.tape * PART.tape;
}

export function batteryMass(p: PowerSetup): number {
  return BATTERY_MASS[p.battery] + p.tape * PART.tape;
}

export type PartState = 'running' | 'empty' | 'loose' | 'broken' | 'wet' | 'cut';

/**
 * What happens to the parts during a run: the battery drains, the propellers shake the tape,
 * knocks and water do their bit. The craft's sim calls step() and reads the thrust back.
 */
export class PowerRun {
  t = 0;
  /** remaining grip of each part (N) */
  grip: number[];
  /** water on each part 0..1 */
  wet: number[];
  state: PartState[];
  readonly run: number;
  /** events for sounds and pictures: [part index, what happened, time] */
  events: { i: number; what: PartState; t: number }[] = [];

  constructor(
    readonly setup: PowerSetup,
    readonly parts: Part[],
  ) {
    this.run = runTime(setup);
    this.grip = parts.map((p) => grip(setup.tape, p.layers, setup.paper));
    this.wet = parts.map(() => 0);
    this.state = parts.map(() => 'running');
  }

  get battery(): number {
    return this.parts.findIndex((p) => p.kind === 'battery');
  }

  /** 0..1 of the charge left */
  get left(): number {
    return this.run > 0 ? Math.max(0, 1 - this.t / this.run) : 0;
  }

  /** is the motor i pushing right now? */
  on(i: number): boolean {
    const b = this.battery;
    return this.parts[i].kind === 'motor' && this.state[i] === 'running' && b >= 0 && this.state[b] === 'running' && this.left > 0;
  }

  get anyOn(): boolean {
    return this.parts.some((_, i) => this.on(i));
  }

  attached(i: number): boolean {
    return this.state[i] !== 'loose';
  }

  /** advance h seconds; `shock` (N per kg of part) is the sharpest knock this step, `soak` how soaked the paper is (0..1) */
  step(h: number, shock = 0, soak = 0): void {
    const running = this.anyOn;
    if (running) this.t += h;
    const v = volts(this.left) / 3.7;
    const strips = this.setup.tape;
    for (let i = 0; i < this.parts.length; i++) {
      if (this.state[i] === 'loose') continue;
      const p = this.parts[i];
      const own = this.on(i);
      // shaking: full from its own propeller, a third from the others through the paper
      const shake = running ? PART.shake * v * v * (own ? 1 : 0.3) : 0;
      if (shake > 0) this.grip[i] *= 1 - (h * PART.loosen * (shake / PART.shake)) / (strips * Math.sqrt(Math.max(1, Math.min(4, p.layers))));
      // wet tape and soaked paper hold less
      const g = this.grip[i] * (1 - 0.7 * this.wet[i]) * (1 - 0.5 * soak);
      const pull = own ? thrust(this.left, 0) * 0.6 : 0;
      const load = shake + pull + p.mass * shock;
      if (load > g) this.fail(i, 'loose');
      else if (p.kind === 'motor' && this.state[i] === 'running' && this.wet[i] > 0.6) this.fail(i, 'wet');
    }
    // the battery came off or got soaked: the motors go quiet (wires pulled, or shorted)
    const b = this.battery;
    if (b >= 0 && this.state[b] === 'running' && this.wet[b] > 0.75) this.fail(b, 'wet');
    if (b >= 0 && this.state[b] !== 'running') for (let i = 0; i < this.parts.length; i++) if (this.parts[i].kind === 'motor' && this.state[i] === 'running') this.fail(i, 'cut');
    if (this.left <= 0) for (let i = 0; i < this.parts.length; i++) if (this.parts[i].kind === 'motor' && this.state[i] === 'running') this.fail(i, 'empty');
  }

  fail(i: number, what: PartState): void {
    if (this.state[i] === 'loose' || this.state[i] === what) return;
    if (what !== 'loose' && this.state[i] !== 'running') return;
    this.state[i] = what;
    this.events.push({ i, what, t: this.t });
  }

  /** splash water onto part i */
  wetten(i: number, amount: number): void {
    this.wet[i] = Math.min(1, this.wet[i] + amount);
  }
}
