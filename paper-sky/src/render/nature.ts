/**
 * Draws the low-poly nature kit (models/nature.glb, CC0 from Gobkit): one instanced mesh per
 * model, near props lit like the rest of the city, the far hills and mountains drawn without
 * fog and blended into the fog's colour so they read as a hazy horizon. The file is small
 * (about 50 KB) and loads after the city is up; until then the city simply has no extras.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { City } from '../world/layout';
import { natureProps, type NatureModel } from '../world/nature';

let cache: Promise<Map<string, THREE.BufferGeometry> & { tex?: THREE.Texture }> | null = null;

function loadKit(): Promise<Map<string, THREE.BufferGeometry> & { tex?: THREE.Texture }> {
  if (!cache)
    cache = new GLTFLoader().loadAsync('models/nature.glb').then((g) => {
      const out = new Map<string, THREE.BufferGeometry>() as Map<string, THREE.BufferGeometry> & { tex?: THREE.Texture };
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        out.set(m.name || m.parent?.name || '', m.geometry);
        const map = (m.material as THREE.MeshStandardMaterial).map;
        if (map) out.tex = map;
      });
      return out;
    });
  return cache;
}

export class NatureView {
  readonly group = new THREE.Group();
  private haze = { value: new THREE.Color(0xcfe3ef) };
  private hazeAmt = { value: 0.5 };
  private mats: THREE.Material[] = [];
  private gone = false;

  constructor(city: City) {
    this.group.name = 'nature';
    const props = natureProps(city);
    loadKit()
      .then((kit) => {
        if (this.gone) return;
        this.build(props, kit, kit.tex ?? null);
      })
      .catch(() => {
        /* offline and never cached: the city goes without the extras */
      });
  }

  private build(props: ReturnType<typeof natureProps>, kit: Map<string, THREE.BufferGeometry>, tex: THREE.Texture | null): void {
    const near = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    const far = new THREE.MeshLambertMaterial({ map: tex, fog: false });
    const haze = this.haze,
      amt = this.hazeAmt;
    far.onBeforeCompile = (sh) => {
      sh.uniforms.uHaze = haze;
      sh.uniforms.uHazeAmt = amt;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHaze; uniform float uHazeAmt;')
        .replace('#include <fog_fragment>', '#include <fog_fragment>\n gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, uHazeAmt);');
    };
    this.mats.push(near, far);
    const groups = new Map<string, typeof props>();
    for (const p of props) {
      const k = p.m + (p.far ? '|far' : '');
      let a = groups.get(k);
      if (!a) groups.set(k, (a = []));
      a.push(p);
    }
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3(),
      v = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0);
    for (const [k, list] of groups) {
      const geo = kit.get(k.split('|')[0] as NatureModel);
      if (!geo) continue;
      const isFar = k.endsWith('|far');
      const im = new THREE.InstancedMesh(geo, isFar ? far : near, list.length);
      list.forEach((p, i) => {
        m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.r), s.setScalar(p.s));
        im.setMatrixAt(i, m);
      });
      im.computeBoundingSphere();
      im.renderOrder = isFar ? -1 : 0;
      this.group.add(im);
    }
  }

  /** follow the fog's colour so the far hills sit in the same haze */
  sync(fog: THREE.Fog | THREE.FogExp2 | null, night: boolean): void {
    if (fog) this.haze.value.copy(fog.color);
    this.hazeAmt.value = night ? 0.7 : 0.45;
  }

  dispose(): void {
    this.gone = true;
    this.group.removeFromParent();
    for (const mt of this.mats) mt.dispose();
    // the shared geometries and texture stay cached for the next place
  }
}
