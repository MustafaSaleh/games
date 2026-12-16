/**
 * Sound effects, all made with Web Audio (nothing downloaded): paper crinkles, the throw
 * swoosh, wind that follows the plane's speed, bumps, splashes and a little chime.
 * Silent until unlock() is called from a tap or key press (browser autoplay rules).
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  noise!: AudioBuffer;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private rainGain!: GainNode;
  private motorOsc: OscillatorNode | null = null;
  private motorGain!: GainNode;
  private motorFilter!: BiquadFilterNode;
  private vol = 0.8;
  private on = true;

  get context(): AudioContext | null {
    return this.ctx;
  }

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.build();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  set(on: boolean, vol: number): void {
    this.on = on;
    this.vol = vol;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? vol : 0, this.ctx.currentTime, 0.1);
  }

  private build(): void {
    const ctx = this.ctx!;
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? this.vol : 0;
    this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // looping wind
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master);
    src.start();
    // looping rain
    const rs = ctx.createBufferSource();
    rs.buffer = this.noise;
    rs.loop = true;
    const rf = ctx.createBiquadFilter();
    rf.type = 'highpass';
    rf.frequency.value = 3000;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rs.connect(rf).connect(this.rainGain).connect(this.master);
    rs.start(0, 0.7);
    // the micro motor's whine: a buzzy saw through a band filter, silent until a motor runs
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'bandpass';
    this.motorFilter.Q.value = 2;
    this.motorFilter.frequency.value = 1800;
    this.motorFilter.connect(this.motorGain).connect(this.master);
  }

  /** motor whine: level 0..1 (0 = off), rpm 0..1 sets the pitch */
  motor(level: number, rpm = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx,
      t = ctx.currentTime;
    if (level > 0 && !this.motorOsc) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 300;
      o.connect(this.motorFilter);
      o.start();
      this.motorOsc = o;
    }
    if (!this.motorOsc) return;
    this.motorOsc.frequency.setTargetAtTime(180 + 420 * rpm, t, 0.08);
    this.motorFilter.frequency.setTargetAtTime(900 + 1800 * rpm, t, 0.1);
    this.motorGain.gain.setTargetAtTime(Math.min(0.12, level * 0.12), t, level > 0 ? 0.05 : 0.25);
    if (level <= 0) {
      const o = this.motorOsc;
      this.motorOsc = null;
      o.stop(t + 1.2);
    }
  }

  /** tape tearing off the paper, then the part tumbling away */
  tapeTear(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 7; i++) this.burst(t + i * 0.02 + Math.random() * 0.01, 0.04, 0.14, 'bandpass', 2000 + Math.random() * 4000, 3);
    this.tone(420, t + 0.12, 0.25, 0.08, 'triangle', 0.4);
  }

  /** water in the motor: a crackle and the whine dying */
  fizz(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 10; i++) this.burst(t + Math.random() * 0.4, 0.03, 0.1, 'highpass', 4500 + Math.random() * 3000, 1);
    this.tone(520, t, 0.6, 0.07, 'sawtooth', 0.25);
    this.burst(t + 0.05, 0.5, 0.06, 'bandpass', 1200, 0.6);
  }

  /** a propeller snapping on a wall */
  snap(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(2600, t, 0.03, 0.12, 'square');
    this.burst(t, 0.06, 0.2, 'highpass', 3000, 1);
    this.tone(300, t + 0.02, 0.2, 0.06, 'sawtooth', 0.5);
  }

  /** battery flat: the whine winds down */
  windDown(): void {
    if (!this.ctx) return;
    this.tone(480, this.ctx.currentTime, 1.1, 0.06, 'sawtooth', 0.2);
  }

  /** wind rush: 0..1 (follows airspeed) */
  wind(level: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(Math.min(0.5, level * 0.45), t, 0.15);
    this.windFilter.frequency.setTargetAtTime(300 + level * 1400, t, 0.2);
  }

  rain(level: number): void {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(level * 0.08, this.ctx.currentTime, 0.4);
  }

  private burst(t: number, len: number, vol: number, type: BiquadFilterType, freq: number, q = 1, offset = Math.random()): void {
    const ctx = this.ctx!;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, offset);
    n.stop(t + len + 0.05);
  }

  private tone(f: number, t: number, len: number, vol: number, type: OscillatorType = 'sine', glide = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(f * glide, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + len + 0.05);
  }

  /** a paper fold: a few quick crinkles and a soft crease */
  fold(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 5; i++) this.burst(t + i * 0.035 + Math.random() * 0.02, 0.05, 0.12, 'bandpass', 2500 + Math.random() * 3500, 2);
    this.burst(t + 0.22, 0.12, 0.18, 'bandpass', 900, 1.2);
  }

  crinkle(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(t, 0.04, 0.06, 'bandpass', 4000 + Math.random() * 2000, 3);
  }

  throw(power: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.5;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(1800 + power * 1500, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    n.connect(f).connect(g).connect(this.master);
    n.start(t);
    n.stop(t + 0.5);
  }

  thud(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(130, t, 0.18, 0.35, 'sine', 0.5);
    this.burst(t, 0.08, 0.15, 'lowpass', 800);
  }

  land(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(t, 0.12, 0.2, 'bandpass', 1500, 1);
    this.burst(t + 0.06, 0.08, 0.12, 'bandpass', 3000, 2);
  }

  splash(big = false): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(t, big ? 0.7 : 0.35, big ? 0.35 : 0.18, 'lowpass', big ? 1400 : 2200, 0.8);
    for (let i = 0; i < (big ? 6 : 3); i++) this.tone(600 + Math.random() * 900, t + 0.05 + Math.random() * 0.3, 0.06, 0.05, 'sine', 1.6);
  }

  drip(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(900 + Math.random() * 400, t, 0.08, 0.06, 'sine', 1.8);
  }

  chime(good = true): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = good ? [72, 76, 79, 84] : [69, 65];
    notes.forEach((m, i) => this.tone(440 * Math.pow(2, (m - 69) / 12), t + i * 0.09, 0.5, 0.12, 'triangle'));
  }

  /**
   * A voice calling out: a buzzy glottal tone through two vowel formants, with a breathy start,
   * gliding in pitch like "hey!" or "whoa!". loud 0..1, near 0..1 (how close to the camera).
   */
  shout(loud: number, near: number, seed: number): void {
    if (!this.ctx || near <= 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const child = seed % 5 === 0;
    const f0 = (child ? 300 : seed % 2 ? 190 : 125) * (1 + loud * 0.25);
    const len = 0.28 + loud * 0.18;
    // vowels: "eh", "oh", "ah"
    const V = [
      [530, 1840],
      [500, 900],
      [750, 1200],
    ][seed % 3];
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    src.frequency.setValueAtTime(f0 * 1.15, t);
    src.frequency.linearRampToValueAtTime(f0 * 1.35, t + len * 0.35);
    src.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + len);
    const g = ctx.createGain();
    const peak = 0.5 * (0.4 + loud * 0.6) * near;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.05);
    g.gain.setValueAtTime(peak, t + len * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    for (const [f, q] of [
      [V[0], 6],
      [V[1], 9],
    ]) {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f * (child ? 1.2 : 1);
      b.Q.value = q;
      src.connect(b).connect(g);
    }
    g.connect(this.master);
    src.start(t);
    src.stop(t + len + 0.05);
    // the breathy "h" before it
    this.burst(t - 0.02, 0.06, 0.05 * near * (0.5 + loud), 'bandpass', 2200, 1);
  }

  click(): void {
    if (!this.ctx) return;
    this.tone(1200, this.ctx.currentTime, 0.03, 0.05, 'square');
  }

  charge(level: number): void {
    if (!this.ctx) return;
    this.tone(300 + level * 500, this.ctx.currentTime, 0.04, 0.03, 'triangle');
  }
}
