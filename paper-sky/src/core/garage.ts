/**
 * The garage: designs you saved, kept on this device.
 *
 * A design is the list of moves that made it (each fold as "bring A onto B", and each turn
 * over), so loading it folds a fresh sheet the same way, exactly. With it go the finishing
 * touches, the paper, and the best result it has had.
 */
import { Sheet, type FoldOp } from '../fold/paper';
import type { PlaneFinish, ShapeKind } from '../fold/recipes';
import { clean, type PowerSetup } from '../sim/motor';
import { load, save } from './storage';

export interface DesignBest {
  /** metres for planes, seconds afloat for boats */
  score: number;
  env: string;
}

export interface Design {
  id: string;
  name: string;
  kind: ShapeKind;
  /** the guided recipe it started from, if any */
  recipeId: string | null;
  /** the fold number where it left the guide (-1 = it never did) */
  offGuideAt: number;
  ops: FoldOp[];
  finish: PlaneFinish;
  paper: string;
  /** motor, battery, tape and paper weight (none on designs saved before motors) */
  power?: PowerSetup;
  created: number;
  updated: number;
  best: DesignBest | null;
  /** the design it was copied from, if any */
  from?: string;
}

export type DesignInput = Omit<Design, 'id' | 'created' | 'updated' | 'best'> & { best?: DesignBest | null };

export interface GarageStore {
  read(): unknown;
  write(list: Design[]): boolean;
}

/** the real store: localStorage (through the never-throwing wrapper) */
export const localStore: GarageStore = {
  read: () => load<unknown>('garage', []),
  write: (list) => save('garage', list),
};

export const NAME_MAX = 40;

export function cleanName(name: string, fallback = 'My design'): string {
  const n = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  return n || fallback;
}

const isV2 = (p: unknown): boolean => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v));

function validOp(o: unknown): o is FoldOp {
  if (!o || typeof o !== 'object') return false;
  const op = o as Record<string, unknown>;
  if (op.t === 'flip') return true;
  return op.t === 'fold' && isV2(op.a) && isV2(op.b) && (op.mode === 'all' || op.mode === 'flap');
}

/** keep only well-formed designs (storage can hold anything) */
function parse(raw: unknown): Design[] {
  if (!Array.isArray(raw)) return [];
  const out: Design[] = [];
  for (const d of raw) {
    if (!d || typeof d !== 'object') continue;
    const x = d as Record<string, unknown>;
    const f = x.finish as Record<string, unknown> | undefined;
    if (typeof x.id !== 'string' || typeof x.name !== 'string' || (x.kind !== 'plane' && x.kind !== 'boat')) continue;
    if (!Array.isArray(x.ops) || !x.ops.every(validOp)) continue;
    if (!f || typeof f.keel !== 'number' || typeof f.dihedral !== 'number' || typeof f.tail !== 'number') continue;
    out.push({
      id: x.id,
      name: cleanName(x.name),
      kind: x.kind,
      recipeId: typeof x.recipeId === 'string' ? x.recipeId : null,
      offGuideAt: typeof x.offGuideAt === 'number' ? x.offGuideAt : -1,
      ops: x.ops as FoldOp[],
      finish: { keel: f.keel, dihedral: f.dihedral, tail: f.tail },
      paper: typeof x.paper === 'string' ? x.paper : 'white',
      power: x.power && typeof x.power === 'object' ? clean(x.power as Partial<PowerSetup>) : undefined,
      created: typeof x.created === 'number' ? x.created : 0,
      updated: typeof x.updated === 'number' ? x.updated : 0,
      best: x.best && typeof (x.best as DesignBest).score === 'number' ? (x.best as DesignBest) : null,
      from: typeof x.from === 'string' ? x.from : undefined,
    });
  }
  return out;
}

const copyOps = (ops: FoldOp[]): FoldOp[] => ops.map((o) => (o.t === 'flip' ? { t: 'flip' } : { t: 'fold', a: [o.a[0], o.a[1]], b: [o.b[0], o.b[1]], mode: o.mode }));

export class Garage {
  private list: Design[];
  private seq = 0;

  constructor(
    private store: GarageStore = localStore,
    private now: () => number = () => Date.now(),
  ) {
    this.list = parse(store.read());
  }

  /** newest first */
  all(): Design[] {
    return [...this.list].sort((a, b) => b.updated - a.updated);
  }

  get count(): number {
    return this.list.length;
  }

  get(id: string): Design | undefined {
    return this.list.find((d) => d.id === id);
  }

  private newId(): string {
    this.seq++;
    return `d${this.now().toString(36)}${this.seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  }

  private persist(): boolean {
    return this.store.write(this.list);
  }

  /** a name nobody uses yet: "Dart", "Dart 2", "Dart 3" … */
  freeName(base: string): string {
    const b = cleanName(base);
    const taken = new Set(this.list.map((d) => d.name.toLowerCase()));
    if (!taken.has(b.toLowerCase())) return b;
    for (let i = 2; ; i++) {
      const n = cleanName(`${b.slice(0, NAME_MAX - 4)} ${i}`);
      if (!taken.has(n.toLowerCase())) return n;
    }
  }

  /** save a new design; returns it (and whether it reached storage) */
  add(input: DesignInput): { design: Design; stored: boolean } {
    const t = this.now();
    const design: Design = {
      ...input,
      name: cleanName(input.name),
      ops: copyOps(input.ops),
      finish: { ...input.finish },
      power: input.power ? clean(input.power) : undefined,
      id: this.newId(),
      created: t,
      updated: t,
      best: input.best ?? null,
    };
    this.list.push(design);
    return { design, stored: this.persist() };
  }

  /** overwrite a saved design's folds and touches (keeps its name, id and best unless given) */
  update(id: string, input: Partial<DesignInput>): Design | null {
    const d = this.get(id);
    if (!d) return null;
    const foldsChanged = input.ops && JSON.stringify(input.ops) !== JSON.stringify(d.ops);
    if (input.name !== undefined) d.name = cleanName(input.name, d.name);
    if (input.ops) d.ops = copyOps(input.ops);
    if (input.finish) d.finish = { ...input.finish };
    if (input.kind) d.kind = input.kind;
    if (input.recipeId !== undefined) d.recipeId = input.recipeId;
    if (input.offGuideAt !== undefined) d.offGuideAt = input.offGuideAt;
    if (input.paper) d.paper = input.paper;
    if (input.power) d.power = clean(input.power);
    // a different shape is a different plane: its old best no longer counts
    if (input.best !== undefined) d.best = input.best;
    else if (foldsChanged) d.best = null;
    d.updated = this.now();
    this.persist();
    return d;
  }

  /** a copy under a new name, to change without touching the original */
  clone(id: string, name?: string): Design | null {
    const d = this.get(id);
    if (!d) return null;
    const { design } = this.add({
      name: this.freeName(name ?? `${d.name} copy`),
      kind: d.kind,
      recipeId: d.recipeId,
      offGuideAt: d.offGuideAt,
      ops: d.ops,
      finish: d.finish,
      paper: d.paper,
      power: d.power,
      best: null,
      from: d.id,
    });
    return design;
  }

  rename(id: string, name: string): Design | null {
    const d = this.get(id);
    if (!d) return null;
    d.name = cleanName(name, d.name);
    d.updated = this.now();
    this.persist();
    return d;
  }

  remove(id: string): boolean {
    const n = this.list.length;
    this.list = this.list.filter((d) => d.id !== id);
    if (this.list.length === n) return false;
    this.persist();
    return true;
  }

  /** remember a result if it beats the design's best */
  recordResult(id: string, score: number, env: string): boolean {
    const d = this.get(id);
    if (!d || (d.best && d.best.score >= score)) return false;
    d.best = { score, env };
    this.persist();
    return true;
  }
}

/** fold a fresh sheet the way the design says */
export function sheetFromDesign(d: Pick<Design, 'ops'>): Sheet {
  return Sheet.fromOps(d.ops);
}
