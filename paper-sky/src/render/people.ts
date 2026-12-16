/**
 * Draws the crowd. Each person is a rigged low-poly character (models/*.glb, CC0 from Gobkit)
 * once its file has loaded, and a stand-in made of a few boxes until then, both moved by the
 * Crowd each frame. A place loads only five of the sixteen characters, plus the ibis or the
 * bunny if any are about. The stand-ins: Legs and arms swing as they walk; they turn their head to
 * look round, raise an arm to point, throw both arms up to cheer, crouch when a plane hits
 * them, and a speech bubble shows what they shout.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Crowd, Mood, Person } from '../world/crowd';

const OFFICE = ['CompanyCeo', 'OfficeIntern', 'SecurityGuard', 'Receptionist', 'SalesRep', 'OfficeManager', 'Accountant', 'ItEngineer'];
const BUILDERS = ['SiteForeman', 'SiteBricklayer', 'SiteCarpenter', 'SiteWelder', 'SitePainter', 'LandSurveyor', 'CraneOperator', 'SiteEngineer'];

/** which clip plays for each mood */
const OFFICE_CLIPS: Record<Mood, string> = { walk: 'Walk', idle: 'Idle', look: 'Listen', shout: 'TalkExcited', watch: 'Listen', point: 'Point', jump: 'Cheer', cheer: 'Cheer', duck: 'Hit' };
const BUILDER_CLIPS: Record<Mood, string> = { walk: 'Walk', idle: 'Idle', look: 'Idle', shout: 'Special', watch: 'Idle', point: 'Special', jump: 'Special', cheer: 'Special', duck: 'Hit' };
const ANIMAL_CLIPS: Record<Mood, string> = { walk: 'walk', idle: 'idle', look: 'idle', shout: 'idle', watch: 'idle', point: 'idle', jump: 'idle', cheer: 'idle', duck: 'idle' };

interface Kit {
  gltf: GLTF;
  /** the model's own height at rest */
  h: number;
}
const kits = new Map<string, Promise<Kit>>();
function loadKit(name: string): Promise<Kit> {
  let k = kits.get(name);
  if (!k) {
    k = new GLTFLoader().loadAsync(`models/${name}.glb`).then((gltf) => {
      const b = new THREE.Box3().setFromObject(gltf.scene);
      return { gltf, h: Math.max(1e-4, b.max.y - b.min.y) };
    });
    kits.set(name, k);
  }
  return k;
}

/** the five characters a place uses, picked by its seed */
export function castFor(seed: number): string[] {
  const s = Math.abs(Math.floor(seed));
  return [OFFICE[s % 8], OFFICE[(s + 3) % 8], OFFICE[(s + 5) % 8], BUILDERS[s % 8], BUILDERS[(s + 4) % 8]];
}

interface Skin {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  clips: Record<Mood, string>;
  cur: string;
  sway: number;
}

const SKIN = [0xf1c9a5, 0xd9a47a, 0xb07a50, 0x7a4e2e];
const SHIRT = [0xd9534f, 0x3a7bd5, 0x55a868, 0xf0ad4e, 0x8e6bbf, 0xffffff, 0x2b2b2b, 0x18a0a6, 0xe87da8];
const PANTS = [0x2e3a59, 0x3b3b3b, 0x6b5b45, 0x8a8f99, 0x1f4e79];
const HAIR = [0x2a1d12, 0x111111, 0x6b4423, 0xc9a25b];

const mats = new Map<number, THREE.MeshLambertMaterial>();
const mat = (c: number) => {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = new THREE.MeshLambertMaterial({ color: c })));
  return m;
};

const box = (w: number, h: number, d: number, y: number) => new THREE.BoxGeometry(w, h, d).translate(0, y, 0);
// limbs hang from their joint, so they rotate about it
const GEO = {
  torso: box(0.36, 0.52, 0.2, 0.26),
  head: new THREE.SphereGeometry(0.11, 10, 8),
  hair: new THREE.SphereGeometry(0.115, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
  leg: box(0.13, 0.84, 0.14, -0.42),
  arm: box(0.09, 0.6, 0.1, -0.3),
};

interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  phase: number;
  look: number;
}

function figure(p: Person): Rig {
  const v = p.variant;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = mat(SKIN[v % SKIN.length]);
  const shirt = mat(SHIRT[Math.floor(v / 4) % SHIRT.length]);
  const pants = mat(PANTS[Math.floor(v / 36) % PANTS.length]);
  const torso = new THREE.Mesh(GEO.torso, shirt);
  torso.position.y = 0.86;
  body.add(torso);
  const head = new THREE.Group();
  head.position.y = 1.52;
  head.add(new THREE.Mesh(GEO.head, skin));
  const hair = new THREE.Mesh(GEO.hair, mat(HAIR[Math.floor(v / 180) % HAIR.length]));
  hair.rotation.x = -0.25;
  head.add(hair);
  body.add(head);
  const limb = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number) => {
    const j = new THREE.Group();
    j.position.set(x, y, 0);
    j.add(new THREE.Mesh(geo, m));
    body.add(j);
    return j;
  };
  const legL = limb(GEO.leg, pants, 0.09, 0.86);
  const legR = limb(GEO.leg, pants, -0.09, 0.86);
  const armL = limb(GEO.arm, shirt, 0.235, 1.34);
  const armR = limb(GEO.arm, shirt, -0.235, 1.34);
  root.scale.setScalar(p.scale);
  return { root, body, head, legL, legR, armL, armR, phase: (v % 17) * 0.37, look: 0 };
}

/** a speech bubble: text on a rounded white card, always facing the camera */
function bubble(text: string, rtl: boolean): THREE.Sprite {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = '600 44px system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif';
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 48;
  c.width = w;
  c.height = 92;
  g.font = font;
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(2, 2, w - 4, 70, 26);
  g.moveTo(w / 2 - 12, 70);
  g.lineTo(w / 2, 90);
  g.lineTo(w / 2 + 12, 70);
  g.fill();
  g.stroke();
  g.fillStyle = '#222';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.direction = rtl ? 'rtl' : 'ltr';
  g.fillText(text, w / 2, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 10;
  s.scale.set((0.5 * w) / 92, 0.5, 1);
  return s;
}

export class PeopleView {
  readonly group = new THREE.Group();
  private rigs: Rig[];
  private skins: (Skin | null)[];
  private bubbles: { s: THREE.Sprite; i: number; t: number }[] = [];
  private gone = false;

  constructor(
    private readonly crowd: Crowd,
    seed = 1,
  ) {
    this.rigs = crowd.people.map((p) => {
      const r = figure(p);
      // an animal waits for its model rather than showing up as a tiny person
      r.root.visible = !p.animal;
      this.group.add(r.root);
      return r;
    });
    this.skins = crowd.people.map(() => null);
    const cast = castFor(seed);
    const want = new Map<string, number[]>();
    crowd.people.forEach((p, i) => {
      const name = p.animal === 'ibis' ? 'SacredIbis' : p.animal === 'bunny' ? 'Bunnykit' : cast[p.variant % cast.length];
      let a = want.get(name);
      if (!a) want.set(name, (a = []));
      a.push(i);
    });
    // the friends' characters first, so the launch looks right soonest
    const order = [...want.keys()].sort((a, b) => Number(!want.get(a)!.some((i) => crowd.people[i].role === 'friend')) - Number(!want.get(b)!.some((i) => crowd.people[i].role === 'friend')));
    for (const name of order)
      loadKit(name)
        .then((kit) => {
          if (this.gone) return;
          for (const i of want.get(name)!) this.dress(i, name, kit);
        })
        .catch(() => {
          /* offline: keep the stand-ins */
        });
  }

  private dress(i: number, name: string, kit: Kit): void {
    const p = this.crowd.people[i];
    const inner = cloneSkinned(kit.gltf.scene);
    const target = p.animal === 'ibis' ? 0.9 * p.scale : p.animal === 'bunny' ? 1.0 * p.scale : 1.72 * p.scale;
    inner.scale.multiplyScalar(target / kit.h);
    inner.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
    });
    const root = new THREE.Group();
    root.add(inner);
    const mixer = new THREE.AnimationMixer(inner);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const c of kit.gltf.animations) actions.set(c.name, mixer.clipAction(c));
    const clips = p.animal ? ANIMAL_CLIPS : BUILDERS.includes(name) ? BUILDER_CLIPS : OFFICE_CLIPS;
    const sk: Skin = { root, mixer, actions, clips, cur: '', sway: (i % 7) * 0.9 };
    this.play(sk, clips[p.mood], p, 0);
    mixer.update((i % 13) * 0.11);
    this.group.add(root);
    this.rigs[i].root.visible = false;
    this.skins[i] = sk;
  }

  private play(sk: Skin, clip: string, p: Person, fade: number): void {
    if (sk.cur === clip) return;
    const next = sk.actions.get(clip) ?? sk.actions.get(sk.clips.idle);
    if (!next) return;
    const prev = sk.actions.get(sk.cur);
    next.reset();
    next.setLoop(p.mood === 'duck' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = true;
    next.play();
    if (prev && fade > 0) prev.crossFadeTo(next, fade, false);
    else prev?.stop();
    sk.cur = clip;
  }

  /** show what person i says for a moment */
  say(i: number, text: string, rtl: boolean): void {
    const old = this.bubbles.find((b) => b.i === i);
    if (old) this.drop(old);
    const s = bubble(text, rtl);
    this.group.add(s);
    this.bubbles.push({ s, i, t: 2.2 });
  }

  private drop(b: { s: THREE.Sprite; i: number; t: number }): void {
    this.group.remove(b.s);
    b.s.material.map?.dispose();
    b.s.material.dispose();
    this.bubbles = this.bubbles.filter((q) => q !== b);
  }

  private tick = 0;

  update(dt: number, cam: THREE.Vector3): void {
    this.tick++;
    const ps = this.crowd.people;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i],
        r = this.rigs[i];
      const d = Math.hypot(p.x - cam.x, p.z - cam.z);
      const sk = this.skins[i];
      if (sk) {
        const far = d > 130;
        sk.root.visible = !far;
        if (far) continue;
        sk.root.position.set(p.x, p.y + p.hop, p.z);
        sk.sway += dt;
        sk.root.rotation.y = p.heading + (p.mood === 'look' ? Math.sin(sk.sway * 2.5) * 0.5 : 0);
        this.play(sk, sk.clips[p.mood], p, 0.25);
        const a = sk.actions.get(sk.cur);
        if (a) a.timeScale = p.mood === 'walk' ? Math.max(0.6, Math.min(2.2, p.speed / (p.animal ? 0.5 : 1.3))) : 1;
        // far ones animate at a lower rate
        if (d < 50 || (i + this.tick) % 2 === 0) sk.mixer.update(d < 50 ? dt : dt * 2);
        continue;
      }
      const far = d > 160;
      r.root.visible = !far && !p.animal;
      if (far || p.animal) continue;
      r.root.position.set(p.x, p.y + p.hop, p.z);
      r.root.rotation.y = p.heading;
      const walking = p.mood === 'walk';
      r.phase += dt * (walking ? p.speed * 5.2 : 2);
      const sw = walking ? Math.sin(r.phase) * 0.55 : 0;
      let aL = -sw * 0.8,
        aR = sw * 0.8,
        sideL = 0,
        sideR = 0,
        crouch = 0,
        headYaw = 0;
      // looking round: the head sweeps left and right
      r.look += dt;
      switch (p.mood) {
        case 'look':
          headYaw = Math.sin(r.look * 4) * 0.7;
          break;
        case 'shout':
          aL = aR = -2.6; // hands up
          sideL = 0.35;
          sideR = -0.35;
          break;
        case 'point':
          aR = -1.5; // right arm straight out towards it
          break;
        case 'jump':
        case 'cheer':
          aL = aR = -2.9 + Math.sin(r.look * 9) * 0.25;
          sideL = 0.25;
          sideR = -0.25;
          break;
        case 'duck':
          crouch = 0.3;
          aL = aR = -2.2;
          break;
        case 'idle':
          headYaw = Math.sin(r.phase * 0.4 + i) * 0.25;
          break;
      }
      r.legL.rotation.x = sw;
      r.legR.rotation.x = -sw;
      r.armL.rotation.set(aL, 0, sideL);
      r.armR.rotation.set(aR, 0, sideR);
      r.head.rotation.y = headYaw;
      r.body.position.y = -crouch * 0.4;
      r.body.rotation.x = crouch;
    }
    for (const b of [...this.bubbles]) {
      b.t -= dt;
      const p = ps[b.i];
      b.s.position.set(p.x, p.y + p.hop + 1.72 * p.scale + 0.45, p.z);
      b.s.material.opacity = Math.min(1, b.t * 3);
      if (b.t <= 0) this.drop(b);
    }
  }

  dispose(): void {
    this.gone = true;
    for (const b of [...this.bubbles]) this.drop(b);
    for (const sk of this.skins) sk?.mixer.stopAllAction();
    this.group.removeFromParent();
    this.group.clear();
  }
}
