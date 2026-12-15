/**
 * The city in three.js: instanced buildings with procedural windows (a shader, no
 * textures), streets, sidewalks, trees, lamps, parked cars, the canal with moving water,
 * bridges, a gradient sky and day / dusk / night lighting.
 */
import * as THREE from 'three';
import { AVENUE, CANAL, City, STREET_EVERY, STREET_W, TOWER } from '../world/layout';
import type { TimeOfDay } from '../sim/env';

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
  private waterMat!: THREE.MeshStandardMaterial;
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

    this.buildGround();
    this.buildBuildings();
    this.buildCanal();
    this.buildStreetLife();

    this.lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd98a, emissiveIntensity: 0 });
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

  private buildGround(): void {
    // streets: one big plane either side of the canal's trench
    const mat = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.95 });
    const left = CANAL.cx - CANAL.hw,
      right = CANAL.cx + CANAL.hw;
    const wL = 3000 + left,
      wR = 3000 - right;
    const a1 = new THREE.Mesh(new THREE.PlaneGeometry(wL, 6000), mat);
    a1.rotation.x = -Math.PI / 2;
    a1.position.set(-3000 + wL / 2, 0, 0);
    const a2 = new THREE.Mesh(new THREE.PlaneGeometry(wR, 6000), mat);
    a2.rotation.x = -Math.PI / 2;
    a2.position.set(right + wR / 2, 0, 0);
    this.group.add(a1, a2);
    // sidewalks: one slab per block, slightly raised
    const blocks = this.city.blocks;
    const slab = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xb9b3a6, roughness: 1 }), blocks.length + 4);
    const m = new THREE.Matrix4();
    let n = 0;
    for (const [x0, x1, z0, z1] of blocks) {
      m.makeScale(x1 - x0 + 4, 0.15, z1 - z0 + 4).setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
      slab.setMatrixAt(n++, m);
    }
    // tower plaza
    m.makeScale(70, 0.15, 50).setPosition(0, 0, -10);
    slab.setMatrixAt(n++, m);
    slab.count = n;
    this.group.add(slab);
    // avenue median (grass) and lane marks
    const grass = new THREE.Mesh(new THREE.BoxGeometry(AVENUE.median * 2, 0.25, AVENUE.zEnd).translate(0, 0.125, AVENUE.zEnd / 2 + 20), new THREE.MeshStandardMaterial({ color: 0x6f9a4f, roughness: 1 }));
    this.group.add(grass);
    const marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.25, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8e4d8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 1200);
    let k = 0;
    for (let z = 22; z < AVENUE.zEnd && k < 1200; z += 10)
      for (const x of [-8, 8]) {
        m.makeTranslation(x, 0.04, z);
        marks.setMatrixAt(k++, m);
      }
    marks.count = k;
    this.group.add(marks);
  }

  private buildBuildings(): void {
    const boxes = this.city.boxes;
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
    const inst = new THREE.InstancedMesh(geo, mat, boxes.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    boxes.forEach((b, i) => {
      m.makeScale(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]).setPosition((b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, c.setHex(b.color));
    });
    this.group.add(inst);

    // rooftop clutter: AC units and water tanks
    const r = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x9a9a96 }), boxes.length * 2);
    let n = 0;
    boxes.forEach((b, i) => {
      if (b.kind !== 'building') return;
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

    // the launch tower: parapet + a door hut on the roof
    const t = TOWER;
    const par = new THREE.MeshStandardMaterial({ color: 0x5e6f80 });
    const W = t.x1 - t.x0,
      D = t.z1 - t.z0;
    for (const [x, z, w, d] of [
      [(t.x0 + t.x1) / 2, t.z0, W, 0.3],
      [t.x0, (t.z0 + t.z1) / 2, 0.3, D],
      [t.x1, (t.z0 + t.z1) / 2, 0.3, D],
    ] as const) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), par);
      p.position.set(x, t.h + 0.55, z);
      this.group.add(p);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0xd0d6dc, metalness: 0.6, roughness: 0.3 }));
    rail.position.set(0, t.h + 1.05, t.z1);
    this.group.add(rail);
    const hut = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 3), par);
    hut.position.set(-4.5, t.h + 1.5, t.z0 + 3);
    this.group.add(hut);
  }

  private buildCanal(): void {
    const c = CANAL;
    const len = 6000;
    // cut: dark walls and a stone floor below street level
    const stone = new THREE.MeshStandardMaterial({ color: 0x8c8474, roughness: 1 });
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.4, len), stone);
      wall.position.set(c.cx + s * (c.hw + 0.3), -1.0, 0);
      this.group.add(wall);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, len), new THREE.MeshStandardMaterial({ color: 0xcfc6b2 }));
      edge.position.set(c.cx + s * (c.hw + 0.6), 0.15, 0);
      this.group.add(edge);
    }
    // hide the asphalt over the canal: the water sits in a trench
    const trench = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2, 0.02, len), new THREE.MeshStandardMaterial({ color: 0x2a3a3f }));
    trench.position.set(c.cx, -2.2, 0);
    this.group.add(trench);
    const wgeo = new THREE.PlaneGeometry(c.hw * 2, len, 16, 1200);
    wgeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x2f6f86, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.92 });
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
    water.position.set(c.cx, c.level, 0);
    this.group.add(water);
    // bridges over the canal at the cross streets
    const deck = new THREE.MeshStandardMaterial({ color: 0xa38f73 });
    for (let z = 0; z < c.z1; z += STREET_EVERY) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2 + 3, 0.5, STREET_W - 4), deck);
      b.position.set(c.cx, -0.1, z);
      this.group.add(b);
      for (const s of [-1, 1]) {
        const rl = new THREE.Mesh(new THREE.BoxGeometry(c.hw * 2 + 3, 0.9, 0.3), deck);
        rl.position.set(c.cx, 0.6, z + s * (STREET_W / 2 - 2));
        this.group.add(rl);
      }
    }
    // steps down to the water where the boat starts
    const steps = new THREE.MeshStandardMaterial({ color: 0xbdb39d });
    for (let i = 0; i < 5; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 4), steps);
      st.position.set(c.cx + c.hw - 0.7 - i * 0.0, -0.15 - i * 0.24, -6 + i * 1.2);
      this.group.add(st);
    }
  }

  private buildStreetLife(): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    // trees: on the median, the canal promenade and some sidewalks
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.25, 3, 6).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: 0x6b4f35 }), 1600);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.8, 0).translate(0, 4.2, 0), new THREE.MeshStandardMaterial({ color: 0x4f8a3c, flatShading: true }), 1600);
    let n = 0;
    const tree = (x: number, z: number, sc: number) => {
      if (n >= 1600) return;
      m.compose(p.set(x, 0, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (x * 13 + z) % 6), s.setScalar(sc));
      trunks.setMatrixAt(n, m);
      crowns.setMatrixAt(n, m);
      n++;
    };
    for (let z = 24; z < AVENUE.zEnd; z += 14) tree(0, z, 0.9 + ((z * 7) % 5) / 10);
    for (let z = CANAL.z0; z < CANAL.z1; z += 12) {
      tree(CANAL.cx + CANAL.hw + 4, z, 1);
      tree(CANAL.cx - CANAL.hw - 4, z + 6, 1.1);
    }
    for (let z = 30; z < AVENUE.zEnd; z += 23) {
      tree(AVENUE.half + 1, z, 0.8);
      tree(-AVENUE.half - 1, z + 11, 0.85);
    }
    trunks.count = crowns.count = n;
    this.group.add(trunks, crowns);
    // parked cars along the avenue's curbs
    const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.3, 4.2).translate(0, 0.75, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), 400);
    const colors = [0xd64541, 0x3a6ea5, 0xf2f2f2, 0x2b2b2b, 0xf1c40f, 0x7f8c8d, 0x27ae60];
    const col = new THREE.Color();
    let k = 0;
    for (let z = 30; z < AVENUE.zEnd && k < 400; z += 7.5) {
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

  private buildLamps(): void {
    const m = new THREE.Matrix4();
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 5).translate(0, 3, 0), new THREE.MeshStandardMaterial({ color: 0x3d4248 }), 600);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 8, 6).translate(0, 6.1, 0), this.lampMat, 600);
    let n = 0;
    const lamp = (x: number, z: number) => {
      m.makeTranslation(x, 0, z);
      poles.setMatrixAt(n, m);
      heads.setMatrixAt(n, m);
      n++;
    };
    for (let z = 20; z < AVENUE.zEnd && n < 560; z += 30) {
      lamp(-AVENUE.half + 3, z);
      lamp(AVENUE.half - 3, z + 15);
    }
    for (let z = CANAL.z0; z < CANAL.z1 && n < 600; z += 40) lamp(CANAL.cx + CANAL.hw + 1.5, z);
    poles.count = heads.count = n;
    this.group.add(poles, heads);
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
    this.waterMat.color.setHex(tod === 'night' ? 0x1c3a4c : tod === 'dusk' ? 0x3a5f78 : 0x2f6f86);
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
