/**
 * The folding table: a wooden desk seen from above (a little tilted), the sheet on it,
 * a ghost of the fold you are dragging, the guide arrow for recipes and the fold
 * animation (the moving flap swings over the fold line on top of the rest).
 */
import * as THREE from 'three';
import { compose, current, reflection, type Facet, type FoldResult, type V2 } from '../fold/paper';
import { wingPoint, type WingPose } from '../fold/wings';
import { clipX, creaseMat, flatSheet, LAYER_Z, uv } from './paperMesh';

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

/** short pencil ticks just outside the sheet's outline at every 5% (longer at 25/50/75%) */
function pencilTicks(w = 1, h = Math.SQRT2): THREE.LineSegments {
  const pts: number[] = [];
  const gap = 0.035,
    z = 0.002;
  for (let i = 0; i <= 20; i++) {
    const len = i % 10 === 0 ? 0.06 : i % 5 === 0 ? 0.04 : 0.022;
    const x = -w / 2 + (w * i) / 20,
      y = -h / 2 + (h * i) / 20;
    // below and above the sheet (marks along the width)
    pts.push(x, -h / 2 - gap, z, x, -h / 2 - gap - len, z, x, h / 2 + gap, z, x, h / 2 + gap + len, z);
    // left and right of the sheet (marks along the height)
    pts.push(-w / 2 - gap, y, z, -w / 2 - gap - len, y, z, w / 2 + gap, y, z, w / 2 + gap + len, y, z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xf2e6cf, transparent: true, opacity: 0.38, depthWrite: false }));
}

export class Desk {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
  private sheetGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private hintGroup = new THREE.Group();
  private creaseGroup = new THREE.Group();
  private wingGroup = new THREE.Group();
  /** a finished 3D model (the opened boat), tilted towards the camera and turning slowly */
  private modelGroup = new THREE.Group();
  private modelSpin = new THREE.Group();
  /** faint pencil ticks on the desk around the sheet, every 5%: shown while you drag */
  private gridTicks: THREE.LineSegments;
  private wing: { geo: THREE.BufferGeometry; lineGeo: THREE.BufferGeometry; flat: number[]; lineFlat: number[]; pose: WingPose } | null = null;
  private wingAnim: { from: WingPose; to: WingPose; t: number; dur: number; done: () => void } | null = null;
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
    s.add(hemi, key, this.sheetGroup, this.ghostGroup, this.hintGroup, this.creaseGroup, this.wingGroup, this.modelGroup);
    this.modelGroup.rotation.x = 0.62;
    this.modelGroup.add(this.modelSpin);
    this.modelGroup.visible = false;
    this.gridTicks = pencilTicks();
    this.gridTicks.visible = false;
    s.add(this.gridTicks);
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

  /** show a model in place of the flat sheet (scaled from metres to sheet widths), or go back to the sheet */
  showModel(obj: THREE.Object3D | null, scale = 1): void {
    this.clear(this.modelSpin);
    if (!obj) {
      this.modelGroup.visible = false;
      this.sheetGroup.visible = true;
      return;
    }
    obj.scale.setScalar(scale);
    this.modelSpin.add(obj);
    this.modelSpin.rotation.y = -0.6;
    this.modelGroup.position.set(0, -0.12, 0.05);
    this.modelGroup.visible = true;
    this.sheetGroup.visible = false;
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

  /** show the 5% pencil marks around the sheet (while a fold is being dragged) */
  showGrid(on: boolean): void {
    this.gridTicks.visible = on;
  }

  get animating(): boolean {
    return this.anim !== null || this.wingAnim !== null;
  }

  /** dashed guides on the flat sheet: the centre line and the two wing creases at |x| = keel */
  showCreases(keel: number | null, facets: Facet[] = []): void {
    this.clear(this.creaseGroup);
    if (keel === null) return;
    let y0 = -0.75,
      y1 = 0.75;
    if (facets.length) {
      y0 = Infinity;
      y1 = -Infinity;
      for (const f of facets)
        for (const p of current(f)) {
          y0 = Math.min(y0, p[1]);
          y1 = Math.max(y1, p[1]);
        }
    }
    const line = (x: number, color: number, dash: number) => {
      const l = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y0 - 0.04, 0.06), new THREE.Vector3(x, y1 + 0.04, 0.06)]),
        new THREE.LineDashedMaterial({ color, dashSize: dash, gapSize: dash * 0.7, depthTest: false, transparent: true }),
      );
      l.computeLineDistances();
      l.renderOrder = 9;
      this.creaseGroup.add(l);
    };
    line(0, 0xffffff, 0.025);
    line(-keel, 0xff6a3d, 0.035);
    line(keel, 0xff6a3d, 0.035);
    // grab handles at the ends of the wing creases
    for (const x of [-keel, keel]) {
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.022, 20), new THREE.MeshBasicMaterial({ color: 0xff6a3d, depthTest: false, transparent: true }));
      dot.position.set(x, y0 - 0.06, 0.07);
      dot.renderOrder = 11;
      this.creaseGroup.add(dot);
    }
  }

  /** the sheet in 3D, folded in half and/or with its wings down (see fold/wings.ts) */
  showWings(facets: Facet[] | null, pose?: WingPose): void {
    if (!facets || !pose) {
      this.clear(this.wingGroup);
      this.wing = null;
      this.wingAnim = null;
      this.sheetGroup.visible = true;
      return;
    }
    this.clear(this.wingGroup);
    const k = pose.keel;
    const bands: [number, number][] = [
      [-9, -k],
      [-k, 0],
      [0, k],
      [k, 9],
    ];
    const flat: number[] = [],
      uvs: number[] = [],
      col: number[] = [],
      lineFlat: number[] = [];
    for (const f of facets) {
      const cur = current(f);
      const [a, b, c, d, tx, ty] = f.m;
      const det = a * d - b * c;
      const toOrig = (p: V2): V2 => {
        const x = p[0] - tx,
          y = p[1] - ty;
        return [(d * x - b * y) / det, (-c * x + a * y) / det];
      };
      const shade = f.flipped ? 0.86 : 1;
      for (const [x0, x1] of bands) {
        const piece = clipX(cur, x0, x1);
        if (!piece.length) continue;
        // nudge points on a band edge into the band, so each lands on the right side of a crease
        const mid = (Math.max(x0, -2) + Math.min(x1, 2)) / 2;
        const inBand = (p: V2): V2 => [p[0] + Math.sign(mid - p[0]) * 1e-6, p[1]];
        for (let i = 1; i < piece.length - 1; i++)
          for (const j of [0, i, i + 1]) {
            const q = inBand(piece[j]);
            flat.push(q[0], q[1], f.layer);
            const u = uv(toOrig(piece[j]));
            uvs.push(u[0], u[1]);
            col.push(shade, shade, shade);
          }
        for (let i = 0; i < piece.length; i++) {
          const A = inBand(piece[i]),
            B = inBand(piece[(i + 1) % piece.length]);
          lineFlat.push(A[0], A[1], f.layer + 0.3, B[0], B[1], f.layer + 0.3);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(flat.length), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(lineFlat.length), 3));
    this.wingGroup.add(new THREE.Mesh(geo, this.mat), new THREE.LineSegments(lineGeo, creaseMat));
    this.wing = { geo, lineGeo, flat, lineFlat, pose: { ...pose } };
    this.setWingPose(pose);
    this.sheetGroup.visible = false;
  }

  private setWingPose(pose: WingPose): void {
    const w = this.wing;
    if (!w) return;
    w.pose = { ...pose };
    const put = (src: number[], attr: THREE.BufferAttribute) => {
      const arr = attr.array as Float32Array;
      for (let i = 0; i < src.length; i += 3) {
        const p = wingPoint(src[i], src[i + 1], src[i + 2], pose);
        arr[i] = p[0];
        arr[i + 1] = p[1];
        arr[i + 2] = p[2];
      }
      attr.needsUpdate = true;
    };
    put(w.flat, w.geo.attributes.position as THREE.BufferAttribute);
    put(w.lineFlat, w.lineGeo.attributes.position as THREE.BufferAttribute);
    w.geo.computeVertexNormals();
    w.geo.computeBoundingSphere();
    w.lineGeo.computeBoundingSphere();
    // turn it a little towards you as it stands up, so the 3D shape reads from above
    const h = Math.max(0, Math.min(1, pose.half));
    const roll = 0.5 * h * (1 - 0.5 * Math.max(0, Math.min(1, pose.wings)));
    this.wingGroup.rotation.set(0, roll, 0);
    this.wingGroup.position.set(0, 0, Math.sin(roll) * 0.55 + 0.02 * h);
  }

  /** animate from the current pose to `to` */
  animateWings(to: WingPose, done: () => void, dur = 0.7): void {
    if (!this.wing) return;
    this.wingAnim = { from: { ...this.wing.pose }, to: { ...to }, t: 0, dur, done };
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
    if (this.modelGroup.visible) this.modelSpin.rotation.y += dt * 0.5;
    const s = 1 + 0.25 * Math.sin(this.hintT * 5);
    this.hintDot.scale.setScalar(s);
    if (this.wingAnim) {
      const w = this.wingAnim;
      w.t = Math.min(1, w.t + dt / w.dur);
      const e = w.t < 0.5 ? 2 * w.t * w.t : 1 - Math.pow(-2 * w.t + 2, 2) / 2;
      const L = (a: number, b: number) => a + (b - a) * e;
      this.setWingPose({ ...w.to, half: L(w.from.half, w.to.half), wings: L(w.from.wings, w.to.wings), keel: w.to.keel });
      if (w.t >= 1) {
        this.wingAnim = null;
        w.done();
      }
    }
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
