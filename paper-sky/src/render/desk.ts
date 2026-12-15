/**
 * The folding table: a wooden desk seen from above (a little tilted), the sheet on it,
 * a ghost of the fold you are dragging, the guide arrow for recipes and the fold
 * animation (the moving flap swings over the fold line on top of the rest).
 */
import * as THREE from 'three';
import { compose, reflection, type Facet, type FoldResult, type V2 } from '../fold/paper';
import { flatSheet, LAYER_Z } from './paperMesh';

function woodTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#7a5235';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * 512;
    g.strokeStyle = `rgba(${40 + Math.random() * 40},${22 + Math.random() * 20},10,${0.12 + Math.random() * 0.2})`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 4);
    g.stroke();
  }
  // planks
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 2, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  return t;
}

export class Desk {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
  private sheetGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private hintGroup = new THREE.Group();
  private anim: { pivot: THREE.Group; axis: THREE.Vector3; t: number; done: () => void } | null = null;
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private hintT = 0;
  private hintDot: THREE.Mesh;
  /** room left for the UI, in fractions of the screen */
  padTop = 0.18;
  padBottom = 0.2;

  constructor(private mat: THREE.Material) {
    const s = this.scene;
    s.background = new THREE.Color(0x2a1d14);
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.75 }));
    desk.position.z = -0.004;
    s.add(desk);
    // soft shadow under the paper
    const sc = document.createElement('canvas');
    sc.width = sc.height = 64;
    const sg = sc.getContext('2d')!;
    const grad = sg.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sg.fillStyle = grad;
    sg.fillRect(0, 0, 64, 64);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.95), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadow.position.set(0.03, -0.04, -0.003);
    s.add(shadow);
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x3a2a20, 1.6);
    hemi.position.set(0, 0, 1);
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(-1.5, 2, 3);
    s.add(hemi, key, this.sheetGroup, this.ghostGroup, this.hintGroup);
    this.hintDot = new THREE.Mesh(new THREE.RingGeometry(0.025, 0.04, 24), new THREE.MeshBasicMaterial({ color: 0xff6a3d, transparent: true, depthTest: false }));
    this.hintDot.renderOrder = 10;
  }

  setMaterial(mat: THREE.Material): void {
    this.mat = mat;
  }

  resize(w: number, h: number): void {
    const cam = this.camera;
    cam.aspect = w / h;
    // fit a 1.6 × 1.75 box (the sheet and some margin) between the UI bars
    const usable = 1 - this.padTop - this.padBottom;
    const needH = 1.75 / usable;
    const needW = 1.45 / cam.aspect;
    const viewH = Math.max(needH, needW);
    const dist = viewH / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const shiftY = ((this.padBottom - this.padTop) / 2) * viewH; // move the sheet into the free middle
    const tilt = 0.16;
    cam.position.set(0, -shiftY - dist * Math.sin(tilt), dist * Math.cos(tilt));
    cam.up.set(0, 1, 0);
    cam.lookAt(0, -shiftY, 0);
    cam.updateProjectionMatrix();
  }

  /** screen (NDC) → sheet coordinates on the desk plane */
  pick(nx: number, ny: number): V2 | null {
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    return [p.x, p.y];
  }

  private clear(g: THREE.Group): void {
    for (const c of [...g.children]) {
      g.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
  }

  showSheet(facets: Facet[]): void {
    this.clear(this.sheetGroup);
    this.sheetGroup.add(flatSheet(facets, this.mat));
    this.sheetGroup.visible = true;
  }

  /** the result of the fold being dragged, with the fold line and the two points */
  showGhost(facets: Facet[] | null, res: FoldResult | null, a?: V2, b?: V2): void {
    this.clear(this.ghostGroup);
    if (!facets || !res) {
      this.sheetGroup.visible = true;
      return;
    }
    this.sheetGroup.visible = false;
    const g = flatSheet(facets, this.mat);
    this.ghostGroup.add(g);
    // fold line
    const L = 2.2;
    const pts = [new THREE.Vector3(res.p[0] - res.dir[0] * L, res.p[1] - res.dir[1] * L, 0.06), new THREE.Vector3(res.p[0] + res.dir[0] * L, res.p[1] + res.dir[1] * L, 0.06)];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xff6a3d, dashSize: 0.03, gapSize: 0.02, depthTest: false, transparent: true }));
    line.computeLineDistances();
    line.renderOrder = 9;
    this.ghostGroup.add(line);
    if (a && b) {
      for (const [p, c] of [
        [a, 0xffb52e],
        [b, 0xffffff],
      ] as [V2, number][]) {
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true }));
        dot.position.set(p[0], p[1], 0.07);
        dot.renderOrder = 11;
        this.ghostGroup.add(dot);
      }
    }
  }

  /** the guide: an arc from where to grab to where it goes */
  showHint(a: V2 | null, b?: V2): void {
    this.clear(this.hintGroup);
    if (!a || !b) return;
    const mid = new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.45 + 0.05);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(a[0], a[1], 0.03), mid, new THREE.Vector3(b[0], b[1], 0.03));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.007, 6), new THREE.MeshBasicMaterial({ color: 0xff6a3d, transparent: true, opacity: 0.85, depthTest: false }));
    tube.renderOrder = 10;
    this.hintGroup.add(tube);
    const tip = curve.getPoint(1),
      before = curve.getPoint(0.92);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.06, 12), tube.material);
    cone.position.copy(tip);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(before).normalize());
    cone.renderOrder = 10;
    this.hintGroup.add(cone);
    this.hintDot.position.set(a[0], a[1], 0.05);
    this.hintGroup.add(this.hintDot);
  }

  get animating(): boolean {
    return this.anim !== null;
  }

  /**
   * Animate a fold that already happened: `after` are the facets after the fold (each
   * marks whether it moved); the moving ones are put back where they were and swung over.
   */
  animateFold(after: Facet[], res: FoldResult, done: () => void): void {
    this.clear(this.sheetGroup);
    this.clear(this.ghostGroup);
    this.sheetGroup.visible = true;
    const R = reflection(res.p, res.n);
    const stay = after.filter((f) => !f.moved);
    const movers = after.filter((f) => f.moved).map((f) => ({ ...f, m: compose(R, f.m), layer: f.prev ?? f.layer, flipped: !f.flipped }));
    this.sheetGroup.add(flatSheet(stay, this.mat));
    const pivot = new THREE.Group();
    pivot.position.set(res.p[0], res.p[1], 0);
    const inner = flatSheet(movers, this.mat);
    inner.position.set(-res.p[0], -res.p[1], 0);
    pivot.add(inner);
    this.sheetGroup.add(pivot);
    this.anim = { pivot, axis: new THREE.Vector3(res.dir[0], res.dir[1], 0).normalize(), t: 0, done };
    void LAYER_Z;
  }

  update(dt: number): void {
    this.hintT += dt;
    const s = 1 + 0.25 * Math.sin(this.hintT * 5);
    this.hintDot.scale.setScalar(s);
    if (this.anim) {
      const a = this.anim;
      a.t = Math.min(1, a.t + dt / 0.45);
      const e = a.t < 0.5 ? 2 * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 2) / 2;
      a.pivot.quaternion.setFromAxisAngle(a.axis, Math.PI * e);
      a.pivot.position.z = Math.sin(Math.PI * e) * 0.01;
      if (a.t >= 1) {
        this.anim = null;
        a.done();
      }
    }
  }
}
