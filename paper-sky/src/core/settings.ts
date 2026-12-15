import type { PowerSetup } from '../sim/motor';
import { load, save } from './storage';

export interface Settings {
  music: boolean;
  musicVolume: number;
  sfx: boolean;
  sfxVolume: number;
  /** 'auto' = each screen picks its own tune */
  track: string;
  quality: 'low' | 'medium' | 'high';
  paper: string;
  hints: boolean;
  /** '' = not chosen yet (follow the device's language) */
  lang: string;
  /** last launch spot picked for planes and for boats ('' = the city) */
  planePlace: string;
  boatPlace: string;
  /** motor setup last used for planes and for boats */
  planePower: Partial<PowerSetup>;
  boatPower: Partial<PowerSetup>;
}

const DEFAULTS: Settings = { music: true, musicVolume: 0.5, sfx: true, sfxVolume: 0.8, track: 'auto', quality: 'medium', paper: 'white', hints: true, lang: '', planePlace: '', boatPlace: '', planePower: {}, boatPower: {} };

export const settings: Settings = { ...DEFAULTS, ...load<Partial<Settings>>('settings', {}) };

export function updateSettings(p: Partial<Settings>): Settings {
  Object.assign(settings, p);
  save('settings', settings);
  return settings;
}

/** best results: key = `${shape}:${env}` → score (metres for planes, seconds afloat for boats) */
export const bests: Record<string, { score: number; dist: number; time: number }> = load('bests', {});

export function recordBest(key: string, score: number, dist: number, time: number): boolean {
  const b = bests[key];
  if (b && b.score >= score) return false;
  bests[key] = { score, dist, time };
  save('bests', bests);
  return true;
}
