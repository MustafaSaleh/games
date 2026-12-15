/**
 * The world around a launch spot in three.js: the landmark, instanced buildings with procedural windows (a shader, no
 * textures), streets, sidewalks, trees, lamps, parked cars, the canal with moving water,
 * bridges, a gradient sky and day / dusk / night lighting.
 */
import * as THREE from 'three';
import { AVENUE, City, isPond, POOL_LEVEL, STREET_W, TOWER } from '../world/layout';
import { launchTiers } from '../world/places';
import type { TimeOfDay } from '../sim/env';
import type { Canal } from '../sim/boat';

export interface Look {
  sky: [number, number, number];
  fog: number;
  fogNear: number;
  fogFar: number;
  sun: number;
  sunI: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  night: number;
  sunDir: [number, number, number];
}

export const LOOKS: Record<TimeOfDay, Look> = {
  day: { sky: [0x6fb6f0, 0xbfe2f7, 0xf3efe2], fog: 0xcfe3ef, fogNear: 120, fogFar: 900, sun: 0xfff3dc, sunI: 2.4, hemiSky: 0xcfe6ff, hemiGround: 0x9a8a70, hemiI: 1.25, night: 0, sunDir: [0.5, 0.8, 0.3] },
  dusk: { sky: [0x2f4f8f, 0xe98a5a, 0xffc98a], fog: 0xd9a27f, fogNear: 100, fogFar: 750, sun: 0xffb27a, sunI: 2.0, hemiSky: 0xa6b5e0, hemiGround: 0x7a5a48, hemiI: 1.0, night: 0.35, sunDir: [-0.6, 0.25, 0.7] },
  night: { sky: [0x050914, 0x13203d, 0x2b3550], fog: 0x18223a, fogNear: 60, fogFar: 520, sun: 0x9fb4ff, sunI: 0.5, hemiSky: 0x4a5a8a, hemiGround: 0x1a1a22, hemiI: 0.7, night: 1, sunDir: [0.3, 0.7, -0.4] },
};

export class CityView {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  private skyMat: THREE.ShaderMaterial;
  private windowUniforms = { uNight: { value: 0 } };
  private waterMat: THREE.MeshStandardMaterial | null = null;
  private poolMat = new THREE.MeshStandardMaterial({ color: 0x2f7f9a, roughness: 0.1, metalness: 0.15 });
  /** materials that glow at night, with how strongly */
  private glowMats: [THREE.MeshStandardMaterial, number][] = [];
  private waterTime = { value: 0 };
  private lampMat: THREE.MeshStandardMaterial;
  private stars: THREE.Points;
  private rain: THREE.LineSegments;

  constructor(
    readonly city: City,
    private scene: THREE.Scene,
  ) {
    scene.add(this.group);
    this.group.add(this.sun, this.sun.target, this.hemi);

    // sky dome
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vP;
        void main() {
          vP = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <logdepthbuf_pars_fragment>
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 bottom;
        varying vec3 vP;
        void main() {
          #include <logdepthbuf_fragment>
          float h = vP.y;
          vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.6)) : mix(mid, bottom, min(1.0, -h * 6.0));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 16), this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    // keep the dome centred on the camera, so it never slides past the far plane
    sky.onBeforeRender = (_r, _s, cam) => {
      sky.position.copy(cam.position);
      sky.updateMatrixWorld();
    };
    this.group.add(sky);

    // stars
    const sp: number[] = [];
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * Math.PI * 2,
        e = 0.08 + Math.random() * 1.4;
      sp.push(Math.cos(a) * Math.cos(e) * 2000, Math.sin(e) * 2000, Math.sin(a) * Math.cos(e) * 2000);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
    this.group.add(this.stars);

    this.lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd98a, emissiveIntensity: 0 });
    this.buildGround();
    this.buildBuildings();
    this.buildCanal();
    this.buildStreetLife();
    this.buildLamps();

    // rain: short streaks around the camera
    const rp = new Float32Array(1500 * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaac4dd, transparent: true, opacity: 0.45 }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    for (let i = 0; i < 1500; i++) this.seedDrop(i, new THREE.Vector3(), true);
    this.group.add(this.rain);
  }

  // ------------------------------------------------------------ ground, parks, pools

  private buildGround(): void {
    const p = this.city.place;
    const c = this.city.canal;
    const mat = new THREE.MeshStandardMaterial({ color: p.ground, roughness: 0.95 });
    const plane = (x0: number, x1: number, z0: number, z1: number) => {
      if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
      this.group.add(m);
    };
    const E = 5000;
    if (!c) plane(-E, E, -E, E);
    else {
      // the ground either side of the water's trench (and before and after a pond)
      plane(-E, c.cx - c.hw, -E, E);
      plane(c.cx + c.hw, E, -E, E);
      if (isPond(c)) {
        plane(c.cx - c.hw, c.cx + c.hw, -E, c.z0);
        plane(c.cx - c.hw, c.cx + c.hw, c.z1, E);
      }
    }
    const m = new THREE.Matrix4();
    // sidewalks: one slab per block, slightly raised, and a plaza round the launch structure
    const blocks = this.city.blocks;
    const slab = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: p.walk, roughness: 1 }), blocks.length + 8);
    let n = 0;
    for (const [x0, x1, z0, z1] of blocks) {
      m.makeScale(x1 - x0 + 4, 0.15, z1 - z0 + 4).setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
      slab.setMatrixAt(n++, m);
    }
    if (p.landmark === 'block') {
      m.makeScale(70, 0.15, 50).setPosition(0, 0, -10);
      slab.setMatrixAt(n++, m);
    } else if (p.landmark !== 'none') {
      const [x0, x1, z0, z1] = launchTiers(p).tiers[0];
      const g = p.landmark === 'eiffel' ? 24 : 8;
      m.makeScale(x1 - x0 + g * 2, 0.15, z1 - z0 + g * 2).setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
      slab.setMatrixAt(n++, m);
    }
    // a path round the pond
    if (c && isPond(c)) {
      const w = 3,
        d = 4;
      const X0 = c.cx - c.hw - d - w,
        X1 = c.cx + c.hw + d + w,
        Z0 = c.z0 - d - w,
        Z1 = c.z1 + d + w;
      for (const [x0, x1, z0, z1] of [
        [X0, X1, Z0, Z0 + w],
        [X0, X1, Z1 - w, Z1],
        [X0, X0 + w, Z0, Z1],
        [X1 - w, X1, Z0, Z1],
      ]) {
        m.makeScale(x1 - x0, 0.08, z1 - z0).setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
        slab.setMatrixAt(n++, m);
      }
    }
    slab.count = n;
    this.group.add(slab);
    // parks: lawns (Paris) or paved plazas (Dubai)
    const lawn = new THREE.MeshStandardMaterial({ color: p.trees === 'palms' ? p.walk : 0x6f9a4f, roughness: 1 });
    for (const [x0, x1, z0, z1] of p.parks) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.12, z1 - z0).translate(0, 0.06, 0), lawn);
      g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
      this.group.add(g);
      if (p.landmark === 'eiffel') {
        // gravel walks down both sides of the Champ de Mars
        const gravel = new THREE.MeshStandardMaterial({ color: 0xd8ccb2, roughness: 1 });
        for (const x of [x0 + 8, x1 - 8]) {
          const w = new THREE.Mesh(new THREE.BoxGeometry(8, 0.14, z1 - z0 - 40).translate(0, 0.07, 0), gravel);
          w.position.set(x, 0, (z0 + z1) / 2 + 20);
          this.group.add(w);
        }
      }
    }
    // pools: a lake or fountain basin with a stone rim, water just above the paving
    for (const [x0, x1, z0, z1] of p.pools) {
      const wm = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), this.poolMat);
      wm.position.set((x0 + x1) / 2, POOL_LEVEL, (z0 + z1) / 2);
      this.group.add(wm);
      const rim = new THREE.MeshStandardMaterial({ color: 0xe8e0cc });
      for (const [x, z, w, d] of [
        [(x0 + x1) / 2, z0, x1 - x0 + 1.2, 0.6],
        [(x0 + x1) / 2, z1, x1 - x0 + 1.2, 0.6],
        [x0, (z0 + z1) / 2, 0.6, z1 - z0],
        [x1, (z0 + z1) / 2, 0.6, z1 - z0],
      ]) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, d).translate(0, 0.17, 0), rim);
        r.position.set(x, 0, z);
        this.group.add(r);
      }
      // fountain jets in a line down the middle
      const jet = new THREE.MeshStandardMaterial({ color: 0xf4fbff, transparent: true, opacity: 0.55, emissive: 0x9fc7ff, emissiveIntensity: 0 });
      this.glowMats.push([jet, 0.6]);
      for (let z = z0 + 12; z < z1 - 8; z += 14) {
        const j = new THREE.Mesh(new THREE.ConeGeometry(0.9, 9 + ((z * 7) % 5), 6).translate(0, 4.5, 0), jet);
        j.position.set((x0 + x1) / 2, POOL_LEVEL, z);
        this.group.add(j);
      }
    }
    // the avenue: median and lane marks
    if (p.avenueFrom < AVENUE.zEnd) {
      const a0 = Math.max(20, p.avenueFrom);
      const len = AVENUE.zEnd - a0;
      const grass = new THREE.Mesh(new THREE.BoxGeometry(AVENUE.median * 2, 0.25, len).translate(0, 0.125, len / 2 + a0), new THREE.MeshStandardMaterial({ color: p.trees === 'palms' ? 0x8a9a5a : 0x6f9a4f, roughness: 1 }));
      this.group.add(grass);
      const marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.25, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8e4d8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 1200);
      let k = 0;
      for (let z = a0 + 2; z < AVENUE.zEnd && k < 1200; z += 10)
        for (const x of [-8, 8]) {
          m.makeTranslation(x, 0.04, z);
          marks.setMatrixAt(k++, m);
        }
      marks.count = k;
      this.group.add(marks);
    }
  }

  // ------------------------------------------------------------ buildings

  private buildBuildings(): void {
    const boxes = this.city.boxes.filter((b) => b.kind !== 'landmark');
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const uni = this.windowUniforms;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = uni.uNight;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvec4 wp4 = modelMatrix * instanceMatrix * vec4(transformed, 1.0); vWP = wp4.xyz; vWN = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);',
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform float uNight;\nfloat h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float side = step(abs(vWN.y), 0.5);
          float u = abs(vWN.x) > 0.5 ? vWP.z : vWP.x;
          vec2 cellId = vec2(floor(u / 2.6), floor(vWP.y / 3.2));
          vec2 f = vec2(fract(u / 2.6), fract(vWP.y / 3.2));
          float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.28, f.y) * step(f.y, 0.85) * side * step(2.8, vWP.y);
          float lit = step(0.55, h21(cellId + floor(vWP.xz / 37.0)));
          vec3 glass = mix(vec3(0.20, 0.27, 0.34), vec3(0.45, 0.6, 0.72), h21(cellId) * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, win * 0.85);
          float floorLine = side * (1.0 - step(0.05, f.y)) * 0.15;
          diffuseColor.rgb *= 1.0 - floorLine;
          vec3 roofTint = vec3(0.62, 0.6, 0.57);
          diffuseColor.rgb = mix(diffuseColor.rgb, roofTint, step(0.5, vWN.y) * 0.6);
          `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += win * lit * uNight * vec3(1.0, 0.82, 0.5) * 1.3;`,
        );
    };
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, boxes.length));
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    boxes.forEach((b, i) => {
      m.makeScale(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]).setPosition((b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, c.setHex(b.color));
    });
    inst.count = boxes.length;
    this.group.add(inst);

    // rooftop clutter on flat roofs: AC units and water tanks
    const flat = new Set(this.city.roofs.map((r) => `${r.x0},${r.z0}`));
    const r = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x9a9a96 }), Math.max(1, boxes.length * 2));
    let n = 0;
    boxes.forEach((b, i) => {
      if (b.kind !== 'building' || flat.has(`${b.min[0]},${b.min[2]}`)) return;
      if (b.max[0] - b.min[0] < 6 || b.max[2] - b.min[2] < 6) return;
      for (let j = 0; j < 2; j++) {
        const fx = ((i * 7 + j * 13) % 10) / 10,
          fz = ((i * 3 + j * 17) % 10) / 10;
        const x = b.min[0] + 2 + fx * (b.max[0] - b.min[0] - 4),
          z = b.min[2] + 2 + fz * (b.max[2] - b.min[2] - 4);
        m.makeScale(2.2, 1.4 + j, 1.8).setPosition(x, b.max[1], z);
        r.setMatrixAt(n++, m);
      }
    });
    r.count = n;
    this.group.add(r);
    this.buildRoofs();
    this.buildLandmark();
  }

  /** pitched roofs on canal houses: a triangular prism per house */
  private buildRoofs(): void {
    const roofs = this.city.roofs;
    if (!roofs.length) return;
    // a unit prism: triangle across z (−0.5..0.5) rising to y = 1, running along x
    const g = new THREE.BufferGeometry();
    const v = [
      [-0.5, 0, -0.5],
      [-0.5, 0, 0.5],
      [-0.5, 1, 0],
      [0.5, 0, -0.5],
      [0.5, 0, 0.5],
      [0.5, 1, 0],
    ];
    const idx = [0, 1, 2, 3, 5, 4, 0, 2, 5, 0, 5, 3, 1, 4, 5, 1, 5, 2];
    const pos: number[] = [];
    for (const i of idx) pos.push(...v[i]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const inst = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true, side: THREE.DoubleSide }), roofs.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const c = new THREE.Color();
    roofs.forEach((r, i) => {
      const pos = new THREE.Vector3((r.x0 + r.x1) / 2, r.y, (r.z0 + r.z1) / 2);
      if (r.ridge === 'x') m.compose(pos, q.identity(), new THREE.Vector3(r.x1 - r.x0, r.h, r.z1 - r.z0));
      else m.compose(pos, turn, new THREE.Vector3(r.z1 - r.z0, r.h, r.x1 - r.x0));
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, c.setHex(r.color));
    });
    this.group.add(inst);
  }

  // ------------------------------------------------------------ launch structures

  /** a tapered square beam between two points */
  private beam(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, mat: THREE.Material, segs = 4, lattice?: THREE.Material): void {
    const len = a.distanceTo(b);
    const geo = new THREE.CylinderGeometry(r1, r0, len, segs, Math.max(1, Math.round(len / 6)), false, Math.PI / 4);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    this.group.add(mesh);
    if (lattice) {
      const w = new THREE.Mesh(geo, lattice);
      w.position.copy(mesh.position);
      w.quaternion.copy(mesh.quaternion);
      w.scale.setScalar(1.02);
      this.group.add(w);
    }
  }

  private rail(x0: number, x1: number, z: number, y: number, mat: THREE.Material): void {
    const r = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.08, 0.08), mat);
    r.position.set((x0 + x1) / 2, y + 1.05, z);
    this.group.add(r);
    for (let x = x0; x <= x1 + 0.01; x += 2) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 0.06).translate(0, 0.52, 0), mat);
      post.position.set(x, y, z);
      this.group.add(post);
    }
  }

  private buildLandmark(): void {
    const p = this.city.place;
    const steel = new THREE.MeshStandardMaterial({ color: 0xd0d6dc, metalness: 0.6, roughness: 0.3 });
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const { tiers, edge } = launchTiers(p);
    if (p.landmark === 'block') {
      // parapet + a door hut on the roof
      const t = TOWER;
      const par = new THREE.MeshStandardMaterial({ color: 0x5e6f80 });
      const W = t.x1 - t.x0,
        D = t.z1 - t.z0;
      for (const [x, z, w, d] of [
        [(t.x0 + t.x1) / 2, t.z0, W, 0.3],
        [t.x0, (t.z0 + t.z1) / 2, 0.3, D],
        [t.x1, (t.z0 + t.z1) / 2, 0.3, D],
      ] as const) {
        const pm = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), par);
        pm.position.set(x, t.h + 0.55, z);
        this.group.add(pm);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, 0.08), steel);
      rail.position.set(0, t.h + 1.05, t.z1);
      this.group.add(rail);
      const hut = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 3), par);
      hut.position.set(-4.5, t.h + 1.5, t.z0 + 3);
      this.group.add(hut);
    } else if (p.landmark === 'eiffel') {
      // puddled iron, lit gold at night; a wire lattice over every beam
      const iron = new THREE.MeshStandardMaterial({ color: 0x7b5b3e, roughness: 0.8, flatShading: true, emissive: 0xffb347, emissiveIntensity: 0 });
      this.glowMats.push([iron, 0.35]);
      const lattice = new THREE.MeshBasicMaterial({ color: 0x4a3524, wireframe: true });
      const c = -14;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          this.beam(V(sx * 52, 0, c + sz * 52), V(sx * 27, 57, c + sz * 27), 7, 4.5, iron, 4, lattice);
          this.beam(V(sx * 27, 62, c + sz * 27), V(sx * 16, p.deck - 3, c + sz * 16), 4.5, 3, iron, 4, lattice);
        }
      // the arches between the legs
      for (let i = 0; i < 4; i++) {
        const a = new THREE.Mesh(new THREE.TorusGeometry(40, 1.3, 6, 20, Math.PI), iron);
        a.scale.y = 0.85;
        const ang = (i * Math.PI) / 2;
        a.position.set(Math.sin(ang) * 46, 0, c + Math.cos(ang) * 46);
        a.rotation.y = ang;
        this.group.add(a);
      }
      // first and second floors, the top section, the antenna
      for (const [x0, x1, z0, z1, y0, y1] of tiers.slice(0, 2)) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate(0, (y1 - y0) / 2, 0), iron);
        f.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
        this.group.add(f);
      }
      this.beam(V(0, p.deck, c), V(0, 276, c), 12, 2.6, iron, 4, lattice);
      const top = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 7), iron);
      top.position.set(0, 278, c);
      this.group.add(top);
      this.beam(V(0, 280, c), V(0, 300, c), 0.6, 0.2, steel, 6);
      for (const z of [c - 20, c + 20]) this.rail(-20, 20, z, p.deck, steel);
    } else if (p.landmark === 'empire') {
      // the tiers are drawn with windows by the building mesh; add the mast and the deck rail
      this.beam(V(0, 380, -10), V(0, 443, -10), 1.6, 0.35, steel, 8);
      const crown = new THREE.MeshStandardMaterial({ color: 0xd9d2c0, emissive: 0xfff0c8, emissiveIntensity: 0 });
      this.glowMats.push([crown, 0.9]);
      const cr = new THREE.Mesh(new THREE.CylinderGeometry(3, 6, 14, 8).translate(0, 7, 0), crown);
      cr.position.set(0, 366, -10);
      this.group.add(cr);
      this.rail(-16, 16, edge, p.deck, steel);
    } else if (p.landmark === 'burj') {
      // stepped hexagonal glass tiers, a point facing the throw, then the spire
      const glass = new THREE.MeshStandardMaterial({ color: 0xb8c7d3, metalness: 0.55, roughness: 0.28, flatShading: true, emissive: 0x9cc4ff, emissiveIntensity: 0 });
      this.glowMats.push([glass, 0.18]);
      for (const [x0, x1, z0, z1, y0, y1] of tiers) {
        const hw = (x1 - x0) / 2;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(hw * 0.97, hw, y1 - y0, 6).translate(0, (y1 - y0) / 2, 0), glass);
        m.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
        this.group.add(m);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(hw * 1.01, hw * 1.01, 1.2, 6), steel);
        band.position.set((x0 + x1) / 2, y1 - 0.6, (z0 + z1) / 2);
        this.group.add(band);
      }
      const last = tiers[tiers.length - 1];
      this.beam(V(0, last[5], -12), V(0, 828, -12), 4, 0.3, steel, 6);
      this.rail(-3, 3, edge, p.deck, steel);
    }
  }

  // ------------------------------------------------------------ water

  private buildCanal(): void {
    const p = this.city.place;
    const c = this.city.canal;
    if (!c) return;
    const pond = isPond(c);
    const len = pond ? c.z1 - c.z0 : 10000;
    const mid = pond ? (c.z0 + c.z1) / 2 : 0;
    const floor = c.level - 1;
    // the cut: walls and a floor below street level
    const stone = new THREE.MeshStandardMaterial({ color: p.wallColor, roughness: 1 });
    const coping = new THREE.MeshStandardMaterial({ color: pond ? p.walk : 0xcfc6b2 });
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, -floor, len), stone);
      wall.position.set(c.cx + s * (c.hw + 0.3), floor / 2, mid);
      this.group.add(wall);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, len), coping);
      edge.position.set(c.cx + s * (c.hw + 0.6), 0.15, mid);
      this.group.add(edge);
    }
    if (pond)
      for (const z of [c.z0 - 0.3, c.z1 + 0.3]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2 + 1.2, -floor, 0.6), stone);
        wall.position.set(c.cx, floor / 2, z);
        this.group.add(wall);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2 + 2.4, 0.3, 1.2), coping);
        edge.position.set(c.cx, 0.15, z + (z < mid ? -0.3 : 0.3));
        this.group.add(edge);
      }
    const trench = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2, 0.02, len), new THREE.MeshStandardMaterial({ color: 0x2a3a3f }));
    trench.position.set(c.cx, floor, mid);
    this.group.add(trench);
    const wgeo = new THREE.PlaneGeometry(c.hw * 2, len, 16, Math.min(1600, Math.round(len / 5)));
    wgeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.MeshStandardMaterial({ color: p.waterColor, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.92 });
    const wt = this.waterTime;
    this.waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = wt;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uT; varying float vWave;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float w = sin(position.z * 12.6 + uT * 2.6) * 0.5 + sin(position.x * 6.0 + position.z * 3.0 - uT * 1.7) * 0.5;
           vWave = w; transformed.y += w * 0.012;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWave;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb += vWave * 0.05;');
    };
    const water = new THREE.Mesh(wgeo, this.waterMat);
    water.position.set(c.cx, c.level, mid);
    this.group.add(water);
    this.buildBridges(c);
    // steps down to the water where the boat starts
    const steps = new THREE.MeshStandardMaterial({ color: 0xbdb39d });
    const dz = pond ? c.z0 + 2 : -6;
    const depth = -c.level;
    for (let i = 0; i < 5; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 4), steps);
      st.position.set(c.cx + c.hw - 0.7, -0.15 - (i * depth) / 5, dz + i * 1.2);
      this.group.add(st);
    }
  }

  private buildBridges(c: Canal): void {
    const p = this.city.place;
    if (p.bridges === 'none') return;
    const span = c.hw * 2 + 3;
    if (p.bridges === 'flat') {
      const deck = new THREE.MeshStandardMaterial({ color: 0xa38f73 });
      for (let z = 0; z < c.z1; z += p.bridgeEvery) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(span, 0.5, STREET_W - 4), deck);
        b.position.set(c.cx, -0.1, z);
        this.group.add(b);
        for (const s of [-1, 1]) {
          const rl = new THREE.Mesh(new THREE.BoxGeometry(span, 0.9, 0.3), deck);
          rl.position.set(c.cx, 0.6, z + s * (STREET_W / 2 - 2));
          this.group.add(rl);
        }
      }
    } else if (p.bridges === 'arched') {
      // brick humpback bridges with a white-edged arch over the water
      const brick = new THREE.MeshStandardMaterial({ color: 0x7a4b3a, roughness: 1 });
      const white = new THREE.MeshStandardMaterial({ color: 0xe9e4da });
      const lamp = this.lampMat;
      for (let z = p.bridgeEvery; z < c.z1; z += p.bridgeEvery) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(span, 0.6, 10), brick);
        b.position.set(c.cx, 0.3, z);
        this.group.add(b);
        const rise = 0.5 - c.level;
        const arch = new THREE.Mesh(new THREE.TorusGeometry(c.hw * 0.8, 0.45, 6, 18, Math.PI), white);
        arch.scale.y = rise / (c.hw * 0.8);
        for (const s of [-1, 1]) {
          const a = arch.clone();
          a.position.set(c.cx, c.level, z + s * 5.05);
          this.group.add(a);
          const rl = new THREE.Mesh(new THREE.BoxGeometry(span, 0.7, 0.35), brick);
          rl.position.set(c.cx, 0.95, z + s * 4.8);
          this.group.add(rl);
        }
        for (const s of [-1, 1]) {
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), lamp);
          head.position.set(c.cx + s * (c.hw + 0.5), 2.6, z + 4.8);
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.3, 5), new THREE.MeshStandardMaterial({ color: 0x2b2f33 }));
          pole.position.set(c.cx + s * (c.hw + 0.5), 1.3, z + 4.8);
          this.group.add(head, pole);
        }
      }
    } else {
      // thin iron footbridges
      const iron = new THREE.MeshStandardMaterial({ color: 0x3d4248, metalness: 0.4, roughness: 0.5 });
      for (let z = p.bridgeEvery; z < c.z1; z += p.bridgeEvery) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(span, 0.25, 3), iron);
        b.position.set(c.cx, 0.45, z);
        this.group.add(b);
        for (const s of [-1, 1]) {
          const rl = new THREE.Mesh(new THREE.BoxGeometry(span, 0.06, 0.06), iron);
          rl.position.set(c.cx, 1.5, z + s * 1.45);
          this.group.add(rl);
          const under = new THREE.Mesh(new THREE.TorusGeometry(c.hw, 0.15, 4, 16, Math.PI), iron);
          under.scale.y = 0.08;
          under.position.set(c.cx, 0.2, z + s * 1.45);
          this.group.add(under);
        }
      }
    }
  }

  // ------------------------------------------------------------ trees, cars, lamps

  private buildStreetLife(): void {
    const p = this.city.place;
    const c = this.city.canal;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const pv = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const palms = p.trees === 'palms';
    const MAX = 2000;
    const trunks = new THREE.InstancedMesh(
      palms ? new THREE.CylinderGeometry(0.16, 0.26, 7, 6).translate(0, 3.5, 0) : new THREE.CylinderGeometry(0.18, 0.25, 3, 6).translate(0, 1.5, 0),
      new THREE.MeshStandardMaterial({ color: palms ? 0x8a6e4b : 0x6b4f35 }),
      MAX,
    );
    const crowns = new THREE.InstancedMesh(
      palms ? new THREE.ConeGeometry(2.6, 1.4, 7).rotateX(Math.PI).translate(0, 7.3, 0) : new THREE.IcosahedronGeometry(1.8, 0).translate(0, 4.2, 0),
      new THREE.MeshStandardMaterial({ color: palms ? 0x5f8f3a : 0x4f8a3c, flatShading: true }),
      MAX,
    );
    let n = 0;
    const tree = (x: number, z: number, sc: number) => {
      if (n >= MAX) return;
      m.compose(pv.set(x, 0, z), q.setFromAxisAngle(up, (x * 13 + z) % 6), s.setScalar(sc));
      trunks.setMatrixAt(n, m);
      crowns.setMatrixAt(n, m);
      n++;
    };
    const onAvenue = p.avenueFrom < AVENUE.zEnd;
    if (onAvenue) {
      const a0 = Math.max(24, p.avenueFrom + 4);
      for (let z = a0; z < AVENUE.zEnd; z += 14) tree(0, z, 0.9 + ((z * 7) % 5) / 10);
      for (let z = a0 + 6; z < AVENUE.zEnd; z += 23) {
        tree(AVENUE.half + 1, z, 0.8);
        tree(-AVENUE.half - 1, z + 11, 0.85);
      }
    }
    if (c && !isPond(c) && p.houses !== 'navigli') {
      const off = p.houses === 'gabled' ? 3.5 : 4;
      for (let z = c.z0; z < c.z1; z += 12) {
        if (p.houses === 'gabled' && Math.abs(z - Math.round(z / p.bridgeEvery) * p.bridgeEvery) < 8) continue;
        tree(c.cx + c.hw + off, z, 1);
        tree(c.cx - c.hw - off, z + 6, 1.1);
      }
    }
    // Paris: rows of trees down the Champ de Mars; Dubai: palms round the lake
    for (const [x0, x1, z0, z1] of p.parks) {
      if (palms) {
        for (const [a0, a1, b0, b1] of p.pools)
          for (let z = b0 - 4; z <= b1 + 4; z += 10) {
            tree(a0 - 5, z, 1);
            tree(a1 + 5, z, 1);
          }
      } else
        for (let z = z0 + 50; z < z1; z += 10) {
          tree(x0 + 3, z, 1.15);
          tree(x0 + 16, z, 1.1);
          tree(x1 - 3, z, 1.15);
          tree(x1 - 16, z, 1.1);
        }
    }
    // the park round the pond: scattered trees, clear of the water and the path
    if (p.trees === 'park' && c) {
      let seed = p.seed;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 900 && n < MAX; i++) {
        const x = c.cx + (rnd() - 0.5) * 420,
          z = (c.z0 + c.z1) / 2 + (rnd() - 0.5) * 460;
        const dx = Math.abs(x - c.cx) - c.hw,
          dz = Math.max(c.z0 - z, z - c.z1);
        if (dx < 12 && dz < 12) continue;
        tree(x, z, 0.9 + rnd() * 0.9);
      }
    }
    trunks.count = crowns.count = n;
    this.group.add(trunks, crowns);
    // Navigli: cafe umbrellas along both quays
    if (c && p.houses === 'navigli') {
      const cols = [0xf2efe6, 0xb5332e, 0x2e6b4a, 0xe0c27a];
      const tops = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 0.7, 8).translate(0, 2.6, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true }), 600);
      const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 4).translate(0, 1.2, 0), new THREE.MeshStandardMaterial({ color: 0x555555 }), 600);
      const col = new THREE.Color();
      let k = 0;
      for (let z = c.z0; z < c.z1 && k < 598; z += 6.5)
        for (const sd of [-1, 1]) {
          if ((z * 13 + sd * 7) % 5 < 1.5) continue;
          m.makeTranslation(c.cx + sd * (c.hw + 3), 0, z + sd * 2);
          tops.setMatrixAt(k, m);
          poles.setMatrixAt(k, m);
          tops.setColorAt(k, col.setHex(cols[Math.abs(Math.floor(z + sd)) % cols.length]));
          k++;
        }
      tops.count = poles.count = k;
      this.group.add(tops, poles);
    }
    // parked cars along the avenue's curbs
    if (onAvenue) {
      const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.3, 4.2).translate(0, 0.75, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), 400);
      const colors = p.landmark === 'empire' ? [0xf1c40f, 0xf1c40f, 0xd64541, 0x2b2b2b, 0xf2f2f2] : [0xd64541, 0x3a6ea5, 0xf2f2f2, 0x2b2b2b, 0xf1c40f, 0x7f8c8d, 0x27ae60];
      const col = new THREE.Color();
      let k = 0;
      for (let z = Math.max(30, p.avenueFrom + 10); z < AVENUE.zEnd && k < 400; z += 7.5) {
        for (const x of [-12.5, 12.5]) {
          const h = (z * 31 + x * 7) % 100;
          if (h < 35) continue;
          m.makeTranslation(x, 0, z);
          cars.setMatrixAt(k, m);
          cars.setColorAt(k, col.setHex(colors[Math.floor(h) % colors.length]));
          k++;
        }
      }
      cars.count = k;
      this.group.add(cars);
    }
  }

  private buildLamps(): void {
    const p = this.city.place;
    const c = this.city.canal;
    const m = new THREE.Matrix4();
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 5).translate(0, 3, 0), new THREE.MeshStandardMaterial({ color: 0x3d4248 }), 600);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 8, 6).translate(0, 6.1, 0), this.lampMat, 600);
    let n = 0;
    const lamp = (x: number, z: number) => {
      if (n >= 600) return;
      m.makeTranslation(x, 0, z);
      poles.setMatrixAt(n, m);
      heads.setMatrixAt(n, m);
      n++;
    };
    if (p.avenueFrom < AVENUE.zEnd)
      for (let z = Math.max(20, p.avenueFrom); z < AVENUE.zEnd && n < 560; z += 30) {
        lamp(-AVENUE.half + 3, z);
        lamp(AVENUE.half - 3, z + 15);
      }
    if (c && isPond(c)) {
      for (let z = c.z0; z <= c.z1; z += 30) {
        lamp(c.cx - c.hw - 3, z);
        lamp(c.cx + c.hw + 3, z + 15);
      }
    } else if (c) for (let z = c.z0; z < c.z1 && n < 600; z += 40) lamp(c.cx + c.hw + 1.5, z);
    poles.count = heads.count = n;
    this.group.add(poles, heads);
  }

  /** take this world out of the scene and free its GPU memory */
  dispose(): void {
    this.scene.remove(this.group);
    const mats = new Set<THREE.Material>();
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mt = mesh.material;
      if (Array.isArray(mt)) mt.forEach((x) => mats.add(x));
      else if (mt) mats.add(mt);
    });
    for (const mt of mats) mt.dispose();
  }

  setLook(tod: TimeOfDay, rain: number): void {
    const L = LOOKS[tod];
    const u = this.skyMat.uniforms;
    (u.top.value as THREE.Color).setHex(L.sky[0]);
    (u.mid.value as THREE.Color).setHex(L.sky[1]);
    (u.bottom.value as THREE.Color).setHex(L.sky[2]);
    this.scene.fog = new THREE.Fog(L.fog, L.fogNear * (1 - rain * 0.4), L.fogFar * (1 - rain * 0.45));
    this.sun.color.setHex(L.sun);
    this.sun.intensity = L.sunI * (1 - rain * 0.4);
    this.sun.position.set(L.sunDir[0] * 500, L.sunDir[1] * 500, L.sunDir[2] * 500);
    this.hemi.color.setHex(L.hemiSky);
    this.hemi.groundColor.setHex(L.hemiGround);
    this.hemi.intensity = L.hemiI;
    this.windowUniforms.uNight.value = L.night;
    this.lampMat.emissiveIntensity = L.night * 2.2;
    (this.stars.material as THREE.PointsMaterial).opacity = L.night > 0.9 && rain < 0.5 ? 0.85 : L.night > 0.3 ? 0.2 : 0;
    this.stars.visible = L.night > 0.3;
    this.rain.visible = rain > 0;
    const dim = tod === 'night' ? 0.55 : tod === 'dusk' ? 0.82 : 1;
    this.waterMat?.color.setHex(this.city.place.waterColor).multiplyScalar(dim);
    this.poolMat.color.setHex(0x2f7f9a).multiplyScalar(dim);
    for (const [mt, k] of this.glowMats) mt.emissiveIntensity = L.night * k * 2;
  }

  private seedDrop(i: number, around: THREE.Vector3, any = false): void {
    const a = this.rain.geometry.attributes.position.array as Float32Array;
    const x = around.x + (Math.random() - 0.5) * 60,
      z = around.z + (Math.random() - 0.5) * 60;
    const y = any ? around.y + (Math.random() - 0.5) * 40 : around.y + 20 + Math.random() * 10;
    a.set([x, y, z, x + 0.05, y - 0.7, z], i * 6);
  }

  update(dt: number, cam: THREE.Vector3): void {
    this.waterTime.value += dt;
    if (this.rain.visible) {
      const pos = this.rain.geometry.attributes.position;
      const a = pos.array as Float32Array;
      const fall = 18 * dt;
      for (let i = 0; i < 1500; i++) {
        const o = i * 6;
        a[o + 1] -= fall;
        a[o + 4] -= fall;
        if (a[o + 4] < Math.max(-1.5, cam.y - 20) || Math.abs(a[o] - cam.x) > 35 || Math.abs(a[o + 2] - cam.z) > 35) this.seedDrop(i, cam);
      }
      pos.needsUpdate = true;
    }
  }
}
