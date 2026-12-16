/**
 * Meshes made of paper: the flat sheet on the desk (with fold animation), the finished
 * plane in 3D, and the opened boat. Nothing is loaded: textures are drawn on a canvas.
 */
import * as THREE from 'three';
import { current, type Facet, type V2 } from '../fold/paper';
import type { HullShape, PlaneFinish } from '../fold/recipes';
import { mapFlat, SHEET_W } from '../sim/plane';
import type { Part } from '../sim/motor';

export interface PaperStyle {
  id: string;
  name: string;
  color: string;
  ink: string;
  pattern: 'plain' | 'grid' | 'stripes' | 'dots' | 'news';
}

export const PAPERS: PaperStyle[] = [
  { id: 'white', name: 'Printer', color: '#f6f3ec', ink: '#c9c4b8', pattern: 'plain' },
  { id: 'grid', name: 'Notebook', color: '#fbfaf4', ink: '#8fb3d9', pattern: 'grid' },
  { id: 'sky', name: 'Sky blue', color: '#9fd3f5', ink: '#e8f6ff', pattern: 'dots' },
  { id: 'sun', name: 'Sunset', color: '#ffbf5e', ink: '#ff8a3d', pattern: 'stripes' },
  { id: 'mint', name: 'Mint', color: '#a7e3c2', ink: '#5fb98d', pattern: 'plain' },
  { id: 'news', name: 'Newspaper', color: '#e9e4d6', ink: '#7a756a', pattern: 'news' },
];

const texCache = new Map<string, THREE.Texture>();

/** a sheet of paper, drawn once: fibres, a pattern on the front, a faint edge */
export function paperTexture(style: PaperStyle): THREE.Texture {
  let t = texCache.get(style.id);
  if (t) return t;
  const W = 512,
    H = 724;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = style.color;
  g.fillRect(0, 0, W, H);
  // fibres
  let s = 1234567;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.globalAlpha = 0.05;
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? '#000' : '#fff';
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1);
  }
  g.globalAlpha = 1;
  g.strokeStyle = style.ink;
  g.fillStyle = style.ink;
  if (style.pattern === 'grid') {
    g.lineWidth = 1.5;
    for (let y = 40; y < H; y += 26) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    g.strokeStyle = '#e88';
    g.beginPath();
    g.moveTo(60, 0);
    g.lineTo(60, H);
    g.stroke();
  } else if (style.pattern === 'stripes') {
    g.globalAlpha = 0.5;
    for (let x = -H; x < W; x += 48) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + H, H);
      g.lineWidth = 14;
      g.stroke();
    }
    g.globalAlpha = 1;
  } else if (style.pattern === 'dots') {
    for (let y = 18; y < H; y += 36)
      for (let x = ((y / 36) % 2) * 18 + 18; x < W; x += 36) {
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fill();
      }
  } else if (style.pattern === 'news') {
    g.font = 'bold 44px Georgia, serif';
    g.fillText('THE DAILY FOLD', 40, 70);
    g.fillRect(30, 86, W - 60, 3);
    g.globalAlpha = 0.55;
    for (let col = 0; col < 3; col++)
      for (let y = 110; y < H - 20; y += 12) {
        const x = 30 + col * 155;
        g.fillRect(x, y, 140 * (0.6 + 0.4 * rnd()), 5);
        if (rnd() < 0.06) y += 18;
      }
    g.globalAlpha = 1;
  }
  g.strokeStyle = 'rgba(0,0,0,0.08)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, W, H);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(style.id, t);
  return t;
}

export function paperMaterial(style: PaperStyle): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: paperTexture(style),
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

/** original paper coords → texture uv (sheet 1 × √2 centred on 0) */
export function uv(p: V2): [number, number] {
  return [p[0] + 0.5, p[1] / Math.SQRT2 + 0.5];
}

export const LAYER_Z = 0.0035;

/**
 * Flat sheet on the desk. Each facet is a fan of triangles at its layer height;
 * the back side is a touch darker. Returns a mesh plus crease lines.
 */
export function flatSheet(facets: Facet[], mat: THREE.Material, zBase = 0): THREE.Group {
  const pos: number[] = [],
    uvs: number[] = [],
    col: number[] = [],
    lines: number[] = [];
  for (const f of facets) {
    const cur = current(f);
    const z = zBase + f.layer * LAYER_Z;
    const shade = f.flipped ? 0.86 : 1;
    for (let i = 1; i < cur.length - 1; i++) {
      for (const k of [0, i, i + 1]) {
        pos.push(cur[k][0], cur[k][1], z);
        const u = uv(f.orig[k]);
        uvs.push(u[0], u[1]);
        col.push(shade, shade, shade);
      }
    }
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i],
        b = cur[(i + 1) % cur.length];
      lines.push(a[0], a[1], z + 0.0008, b[0], b[1], z + 0.0008);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat));
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  g.add(new THREE.LineSegments(lg, creaseMat));
  return g;
}

export const creaseMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 });

/** clip a convex polygon to x0 ≤ x ≤ x1 */
export function clipX(poly: V2[], x0: number, x1: number): V2[] {
  const clip = (pts: V2[], keep: (p: V2) => number): V2[] => {
    const out: V2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length];
      const da = keep(a),
        db = keep(b);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  };
  let p = clip(poly, (q) => q[0] - x0);
  if (p.length >= 3) p = clip(p, (q) => x1 - q[0]);
  return p.length >= 3 ? p : [];
}

/**
 * The finished plane in body space (origin at its centre of mass, nose +Z).
 * The flat sheet is cut at the centre fold and the wing folds, each piece placed in 3D.
 */
export function planeMesh(facets: Facet[], finish: PlaneFinish, com: [number, number, number], mat: THREE.Material): THREE.Group {
  const k = finish.keel;
  const bands: [number, number][] = [
    [-9, -k],
    [-k, 0],
    [0, k],
    [k, 9],
  ];
  let minY = Infinity;
  for (const f of facets) for (const p of current(f)) if (Math.abs(p[0]) > k) minY = Math.min(minY, p[1]);
  const tailY = minY + 0.12;
  const tail = Math.tan((finish.tail * Math.PI) / 180) * SHEET_W;
  const pos: number[] = [],
    uvs: number[] = [],
    col: number[] = [],
    lines: number[] = [];
  const place = (x: number, y: number, layer: number): [number, number, number] => {
    const p = mapFlat(x, y, finish, layer);
    if (Math.abs(x) > k && y < tailY) p[1] += (tailY - y) * tail;
    return [p[0] - com[0], p[1] - com[1], p[2] - com[2]];
  };
  for (const f of facets) {
    const cur = current(f);
    // inverse map current → original for uvs: affine, solve from the facet's transform
    const [a, b, c, d, tx, ty] = f.m;
    const det = a * d - b * c;
    const toOrig = (p: V2): V2 => {
      const x = p[0] - tx,
        y = p[1] - ty;
      return [(d * x - b * y) / det, (-c * x + a * y) / det];
    };
    const shade = f.flipped ? 0.88 : 1;
    for (const [x0, x1] of bands) {
      const piece = clipX(cur, x0, x1);
      if (!piece.length) continue;
      const P = piece.map((p) => place(p[0], p[1], f.layer));
      for (let i = 1; i < P.length - 1; i++)
        for (const j of [0, i, i + 1]) {
          pos.push(P[j][0], P[j][1], P[j][2]);
          const u = uv(toOrig(piece[j]));
          uvs.push(u[0], u[1]);
          col.push(shade, shade, shade);
        }
      for (let i = 0; i < P.length; i++) {
        const A = P[i],
          B = P[(i + 1) % P.length];
        lines.push(A[0], A[1], A[2], B[0], B[1], B[2]);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat));
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  g.add(new THREE.LineSegments(lg, creaseMat));
  return g;
}

/** what a crash did to a plane, in the shape the mesh needs (see Damage in sim/plane) */
export interface PlaneDent {
  crumple: number;
  yaw: number;
  droop: number;
  wings: [number, number];
  wrecked: boolean;
}

/** a fixed jitter in [-0.5, 0.5] for a point, so shared corners move together */
function jitter(x: number, y: number, z: number, k: number): number {
  const v = Math.sin(x * 1271.1 + y * 3117.7 + z * 747.3 + k * 91.7) * 43758.5453;
  return v - Math.floor(v) - 0.5;
}

/**
 * Bend a plane mesh (from planeMesh) to show crash damage: the nose squashed back and crinkled,
 * bent sideways or down, the wing tips bent up, or the whole thing screwed up when wrecked.
 * nose is the z of the nose tip in the mesh, len its length and span its width (metres).
 * The flat shape is kept, so passing no damage puts it back.
 */
export function deformPlane(g: THREE.Group, d: PlaneDent, nose: number, len: number, span: number): void {
  const zone = Math.min(len * 0.8, d.crumple * 2);
  const z0 = nose - 0.3 * len;
  const half = Math.max(0.01, span / 2);
  for (const ch of g.children) {
    if (!(ch instanceof THREE.Mesh) && !(ch instanceof THREE.LineSegments)) continue;
    const geo = (ch as THREE.Mesh).geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    if (!geo.userData.flat) geo.userData.flat = Float32Array.from(pos.array as Float32Array);
    const flat = geo.userData.flat as Float32Array;
    const out = pos.array as Float32Array;
    for (let i = 0; i < flat.length; i += 3) {
      const fx = flat[i],
        fy = flat[i + 1],
        fz = flat[i + 2];
      let x = fx,
        y = fy,
        z = fz;
      // squashed nose: the front `zone` folds into half its length, narrower and crinkled
      if (zone > 1e-4 && fz > nose - zone) {
        const s = (fz - (nose - zone)) / zone;
        z = nose - zone + (fz - (nose - zone)) * 0.5;
        x = fx * (1 - 0.45 * s) + jitter(fx, fy, fz, 1) * 0.5 * d.crumple * s;
        y = fy + jitter(fx, fy, fz, 2) * 0.6 * d.crumple * s;
        z += jitter(fx, fy, fz, 3) * 0.3 * d.crumple * s;
      }
      // the front third bends sideways and down, more towards the tip
      if (fz > z0 && (d.yaw || d.droop)) {
        const w = Math.min(1, (fz - z0) / Math.max(1e-6, nose - z0));
        const arm = (z - z0) * w;
        x += Math.sin(d.yaw) * arm;
        y -= Math.sin(d.droop) * arm;
      }
      // bent wing tips swing up
      const tip = Math.abs(fx) / half;
      const b = d.wings[fx > 0 ? 0 : 1];
      if (b && tip > 0.45) {
        const arm = (tip - 0.45) * half;
        y += Math.sin(b) * arm;
        x -= Math.sign(fx) * (1 - Math.cos(b)) * arm;
      }
      // wrecked: screwed up all over
      if (d.wrecked) {
        x = x * 0.7 + jitter(fx, fy, fz, 4) * 0.25 * len;
        y = y * 0.7 + jitter(fx, fy, fz, 5) * 0.2 * len;
        z = z * 0.75 + jitter(fx, fy, fz, 6) * 0.15 * len;
      }
      out[i] = x;
      out[i + 1] = y;
      out[i + 2] = z;
    }
    pos.needsUpdate = true;
    if (ch instanceof THREE.Mesh) geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
}

/** one cross-section of a hull: along (z), keel height and half-width, rim height and half-width */
interface Station {
  z: number;
  by: number;
  bw: number;
  ry: number;
  rw: number;
}

const ORANGE = new THREE.MeshStandardMaterial({ color: 0xf08a24, roughness: 0.6 });
const INK = new THREE.MeshBasicMaterial({ color: 0x222222 });

/**
 * The opened boats. Each is built from cross-sections along its length (sides, bottom, and a wall
 * where an end is square), then its own parts: the classic boat's sail and rim flaps, the
 * sampan's covered ends, the punt's pinched corners, the duck's neck and head. Sizes in metres:
 * L along z (+ = bow), B across x, D up y from the keel.
 */
export function hullMesh(shape: HullShape, L: number, B: number, D: number, mat: THREE.Material): THREE.Group {
  const pos: number[] = [],
    uvs: number[] = [],
    col: number[] = [];
  const tri = (a: number[], b: number[], c: number[], shade = 1) => {
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      uvs.push(p[0] / L + 0.5, p[2] / L + 0.5 + p[1] / L);
      col.push(shade, shade, shade);
    }
  };
  const quad = (a: number[], b: number[], c: number[], d: number[], shade = 1) => {
    tri(a, b, c, shade);
    tri(a, c, d, shade);
  };
  const hull = (st: Station[], caps = true) => {
    for (let i = 0; i + 1 < st.length; i++) {
      const p = st[i],
        q = st[i + 1];
      // left and right sides, and the bottom between them
      quad([p.bw, p.by, p.z], [q.bw, q.by, q.z], [q.rw, q.ry, q.z], [p.rw, p.ry, p.z], 0.95);
      quad([-q.bw, q.by, q.z], [-p.bw, p.by, p.z], [-p.rw, p.ry, p.z], [-q.rw, q.ry, q.z], 0.95);
      quad([-p.bw, p.by, p.z], [-q.bw, q.by, q.z], [q.bw, q.by, q.z], [p.bw, p.by, p.z], 0.75);
    }
    if (!caps) return;
    for (const e of [st[0], st[st.length - 1]]) if (e.rw > 1e-6) quad([e.bw, e.by, e.z], [-e.bw, e.by, e.z], [-e.rw, e.ry, e.z], [e.rw, e.ry, e.z], 0.9);
  };
  const mirror = (f: (z: number) => Station[]) => {
    const half = f(1);
    return [...half.map((h) => ({ ...h, z: -h.z })), ...half.slice(0, -1).reverse()];
  };
  const hl = L / 2,
    hb = B / 2;
  const g = new THREE.Group();
  let bilgeW = B * 0.6,
    bilgeL = L * 0.5;
  if (shape === 'classic') {
    // the paper boat: a long V-sided hull, pointed ends up at the rim, a two-layer triangle (the
    // old hat) standing in the middle, and the rim folded in a little on each side
    hull(
      mirror(() => [
        { z: hl, by: D, bw: 0, ry: D, rw: 0 },
        { z: L * 0.3, by: 0, bw: 0, ry: D, rw: hb * 0.72 },
        { z: L * 0.22, by: 0, bw: hb * 0.4, ry: D, rw: hb },
        { z: 0, by: 0, bw: hb * 0.4, ry: D, rw: hb },
      ]),
      false,
    );
    const sH = Math.max(D * 0.6, L * 0.5 - D);
    tri([0.0015, D * 0.85, -L * 0.25], [0.0015, D * 0.85, L * 0.25], [0.0015, D + sH, 0], 1);
    tri([-0.0015, D * 0.85, L * 0.25], [-0.0015, D * 0.85, -L * 0.25], [-0.0015, D + sH, 0], 0.92);
    quad([hb, D, -L * 0.22], [hb, D, L * 0.22], [hb * 0.35, D * 0.72, L * 0.18], [hb * 0.35, D * 0.72, -L * 0.18], 0.85);
    quad([-hb, D, L * 0.22], [-hb, D, -L * 0.22], [-hb * 0.35, D * 0.72, -L * 0.18], [-hb * 0.35, D * 0.72, L * 0.18], 0.85);
  } else if (shape === 'sampan') {
    // long and low, flat-bottomed, the tips turned up a little and both ends covered
    const st = mirror(() => [
      { z: hl, by: D * 0.45, bw: 0, ry: D * 1.15, rw: 0 },
      { z: L * 0.4, by: D * 0.08, bw: hb * 0.35, ry: D * 1.04, rw: hb * 0.6 },
      { z: L * 0.25, by: 0, bw: hb * 0.75, ry: D, rw: hb },
      { z: 0, by: 0, bw: hb * 0.75, ry: D, rw: hb },
    ]);
    hull(st, false);
    for (const k of [1, -1]) {
      const a = st.find((x) => x.z === k * L * 0.25)!,
        b = st.find((x) => x.z === k * L * 0.4)!,
        tip = st[k > 0 ? st.length - 1 : 0];
      const up = 0.0015;
      quad([a.rw, a.ry + up, a.z], [b.rw, b.ry + up, b.z], [-b.rw, b.ry + up, b.z], [-a.rw, a.ry + up, a.z], 1);
      tri([b.rw, b.ry + up, b.z], [0, tip.ry + up, tip.z], [-b.rw, b.ry + up, b.z], 1);
      // the deck's inner edge
      quad([a.rw, a.ry, a.z], [-a.rw, a.ry, a.z], [-a.rw * 0.8, a.ry * 0.55, a.z], [a.rw * 0.8, a.ry * 0.55, a.z], 0.8);
    }
    bilgeW = B * 0.65;
    bilgeL = L * 0.45;
  } else if (shape === 'punt') {
    // a box: flat bottom, walls leaning out a little, square ends, corners pinched and folded flat
    hull(
      mirror(() => [
        { z: hl, by: D * 0.2, bw: hb * 0.86, ry: D, rw: hb },
        { z: L * 0.44, by: 0, bw: hb * 0.86, ry: D, rw: hb },
        { z: 0, by: 0, bw: hb * 0.86, ry: D, rw: hb },
      ]),
    );
    for (const sx of [1, -1])
      for (const sz of [1, -1]) {
        const o = 0.0012 * sz;
        tri([sx * hb * 0.86, D * 0.25, sz * hl + o], [sx * hb, D, sz * hl + o], [sx * hb * 0.45, D, sz * hl + o], 0.82);
      }
    bilgeW = B * 0.85;
    bilgeL = L * 0.82;
  } else {
    // the duck: a short, round body with its tail up, a neck standing at the front and a head
    hull(
      [
        { z: -hl, by: D * 0.55, bw: 0, ry: D * 1.25, rw: 0 },
        { z: -L * 0.33, by: D * 0.1, bw: hb * 0.6, ry: D, rw: hb * 0.85 },
        { z: 0, by: 0, bw: hb * 0.78, ry: D, rw: hb },
        { z: L * 0.3, by: D * 0.1, bw: hb * 0.6, ry: D, rw: hb * 0.82 },
        { z: L * 0.45, by: D * 0.45, bw: hb * 0.2, ry: D, rw: hb * 0.35 },
        { z: hl, by: D * 0.8, bw: 0, ry: D, rw: 0 },
      ],
      false,
    );
    const top = D + L * 0.6,
      nz = L * 0.36;
    tri([0.0015, D * 0.9, L * 0.12], [0.0015, D * 0.9, L * 0.46], [0.0015, top, nz], 1);
    tri([-0.0015, D * 0.9, L * 0.46], [-0.0015, D * 0.9, L * 0.12], [-0.0015, top, nz], 0.92);
    // the head: the tip folded forward
    tri([0.002, top, nz], [0.002, top - L * 0.16, nz + L * 0.02], [0.002, top - L * 0.06, nz + L * 0.2], 0.9);
    tri([-0.002, top - L * 0.16, nz + L * 0.02], [-0.002, top, nz], [-0.002, top - L * 0.06, nz + L * 0.2], 0.85);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(L * 0.025, L * 0.1, 8), ORANGE);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, top - L * 0.07, nz + L * 0.24);
    const eye = new THREE.SphereGeometry(L * 0.012, 8, 6);
    for (const sx of [1, -1]) {
      const e = new THREE.Mesh(eye, INK);
      e.position.set(sx * 0.004, top - L * 0.06, nz + L * 0.09);
      g.add(e);
    }
    g.add(beak);
    bilgeW = B * 0.7;
    bilgeL = L * 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, mat));
  // water inside (scaled by the game)
  const wgeo = new THREE.PlaneGeometry(bilgeW, bilgeL);
  wgeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(wgeo, new THREE.MeshStandardMaterial({ color: 0x3f7fa3, transparent: true, opacity: 0.75, roughness: 0.2 }));
  water.name = 'bilge';
  water.visible = false;
  g.add(water);
  return g;
}

/** a flat folded shape floating on the water (anything that is not a boat) */
export function raftMesh(facets: Facet[], mat: THREE.Material): THREE.Group {
  const g = flatSheet(facets, mat);
  g.rotation.x = -Math.PI / 2;
  g.scale.setScalar(SHEET_W);
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}

const motorMat = new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.8, roughness: 0.35 });
const capMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.3, roughness: 0.6 });
const propMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.5 });
const blurMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
const batteryMat = new THREE.MeshStandardMaterial({ color: 0x3a6fd0, metalness: 0.2, roughness: 0.45 });
const labelMat = new THREE.MeshStandardMaterial({ color: 0xd9dde3, metalness: 0.6, roughness: 0.3 });
const tapeMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, transparent: true, opacity: 0.45, roughness: 0.15 });
const wireRed = new THREE.LineBasicMaterial({ color: 0xc0392b });

/**
 * The motor(s) and battery, taped on: a 6×15 mm can with a 31 mm two-blade propeller, a small
 * LiPo, and a band of clear tape per strip. Positions are the craft's own frame minus `origin`.
 * Each part is a group named "part-i"; a motor's propeller is "prop" (blades) with "blur" (the
 * spinning disc).
 */
export function partsMesh(parts: Part[], origin: [number, number, number], strips: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'parts';
  const motors: THREE.Vector3[] = [];
  let battery: THREE.Vector3 | null = null;
  parts.forEach((p, i) => {
    const pg = new THREE.Group();
    pg.name = `part-${i}`;
    pg.position.set(p.at[0] - origin[0], p.at[1] - origin[1], p.at[2] - origin[2]);
    const tapeLen = p.kind === 'motor' ? 0.015 : 0.016;
    if (p.kind === 'motor') {
      const can = new THREE.CylinderGeometry(0.003, 0.003, 0.015, 12);
      can.rotateX(Math.PI / 2);
      pg.add(new THREE.Mesh(can, motorMat));
      const cap = new THREE.CylinderGeometry(0.0031, 0.0031, 0.002, 12);
      cap.rotateX(Math.PI / 2);
      const cm = new THREE.Mesh(cap, capMat);
      cm.position.z = -p.prop * 0.0075;
      pg.add(cm);
      const prop = new THREE.Group();
      prop.name = 'prop';
      prop.position.z = p.prop * 0.0095;
      const blade = new THREE.BoxGeometry(0.031, 0.0032, 0.0006);
      const b = new THREE.Mesh(blade, propMat);
      b.rotation.y = 0.25;
      prop.add(b);
      const hub = new THREE.CylinderGeometry(0.0012, 0.0012, 0.003, 8);
      hub.rotateX(Math.PI / 2);
      prop.add(new THREE.Mesh(hub, capMat));
      pg.add(prop);
      const blur = new THREE.Mesh(new THREE.CircleGeometry(0.0155, 24), blurMat);
      blur.name = 'blur';
      blur.position.z = p.prop * 0.0095;
      blur.visible = false;
      pg.add(blur);
      motors.push(pg.position.clone());
    } else {
      pg.add(new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.004, 0.016), batteryMat));
      const lab = new THREE.Mesh(new THREE.BoxGeometry(0.0082, 0.0042, 0.005), labelMat);
      lab.position.z = 0.004;
      pg.add(lab);
      battery = pg.position.clone();
    }
    // one band of clear tape per strip
    for (let k = 0; k < strips; k++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(p.kind === 'motor' ? 0.0075 : 0.0095, p.kind === 'motor' ? 0.0075 : 0.0055, 0.004), tapeMat);
      band.position.z = (k - (strips - 1) / 2) * (tapeLen / Math.max(2, strips + 1)) * 1.6;
      pg.add(band);
    }
    g.add(pg);
  });
  // thin wires from the battery to each motor
  if (battery) {
    const pts: number[] = [];
    for (const m of motors) pts.push((battery as THREE.Vector3).x, (battery as THREE.Vector3).y, (battery as THREE.Vector3).z, m.x, m.y, m.z);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const wires = new THREE.LineSegments(geo, wireRed);
    wires.name = 'wires';
    g.add(wires);
  }
  return g;
}
