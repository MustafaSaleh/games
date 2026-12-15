/**
 * Meshes made of paper: the flat sheet on the desk (with fold animation), the finished
 * plane in 3D, and the opened boat. Nothing is loaded: textures are drawn on a canvas.
 */
import * as THREE from 'three';
import { current, type Facet, type V2 } from '../fold/paper';
import type { PlaneFinish } from '../fold/recipes';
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

/** the classic paper boat: pointed hull, open top, a tall triangle in the middle */
export function boatMesh(L: number, B: number, D: number, mat: THREE.Material): THREE.Group {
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
  const hl = L / 2,
    hb = B / 2,
    kl = L * 0.3;
  const bowT = [0, D, hl],
    sternT = [0, D, -hl];
  const lF = [hb, D, L * 0.22],
    lB = [hb, D, -L * 0.22],
    rF = [-hb, D, L * 0.22],
    rB = [-hb, D, -L * 0.22];
  const kF = [0, 0, kl],
    kB = [0, 0, -kl];
  const kLf = [hb * 0.55, 0.002, kl * 0.8],
    kLb = [hb * 0.55, 0.002, -kl * 0.8];
  const kRf = [-hb * 0.55, 0.002, kl * 0.8],
    kRb = [-hb * 0.55, 0.002, -kl * 0.8];
  // sides
  quad(kLb, kLf, lF, lB, 0.95);
  quad(kRf, kRb, rB, rF, 0.95);
  // bottom
  quad(kLb, kRb, kRf, kLf, 0.75);
  tri(kLf, kRf, kF, 0.75);
  tri(kRb, kLb, kB, 0.75);
  // bow and stern
  tri(kLf, kF, bowT, 0.9);
  tri(kF, kRf, bowT, 0.9);
  tri(kLf, bowT, lF, 1);
  tri(kRf, rF, bowT, 1);
  tri(kLb, sternT, kB, 0.9);
  tri(kB, sternT, kRb, 0.9);
  tri(kLb, lB, sternT, 1);
  tri(kRb, sternT, rB, 1);
  // the sail: two layers
  const sH = D * 2.1;
  tri([0.0015, D, -L * 0.26], [0.0015, D, L * 0.26], [0.0015, D + sH, 0], 1);
  tri([-0.0015, D, L * 0.26], [-0.0015, D, -L * 0.26], [-0.0015, D + sH, 0], 0.92);
  // inner rim flaps
  quad(lB, lF, [hb * 0.3, D * 0.75, L * 0.2], [hb * 0.3, D * 0.75, -L * 0.2], 0.85);
  quad(rF, rB, [-hb * 0.3, D * 0.75, -L * 0.2], [-hb * 0.3, D * 0.75, L * 0.2], 0.85);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat));
  // water inside (scaled by the game)
  const wgeo = new THREE.PlaneGeometry(B * 0.7, L * 0.55);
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
