/**
 * Paper Sky: fold one sheet of paper, then throw it off a tower (planes) or set it on the
 * canal (boats) and watch. Once it leaves your hand there is no control at all: the
 * folds, the finishing touches and the weather you picked decide everything.
 *
 * Screens: home → fold (desk) → prep (tune + weather) → aim (hold to throw / push) →
 * watch (camera only) → result.
 */
import * as THREE from 'three';
import { current, Sheet, type FoldMode, type V2 } from './fold/paper';
import { clampKeel, isHalfDrag, isWingDrag, snapKeel, type WingPose } from './fold/wings';
import { cornerPoints, dropSnap, gridSnap } from './fold/snap';
import { getRecipe, matchesStep, RECIPES, type PlaneFinish, type Recipe, type ShapeKind } from './fold/recipes';
import { ENVS, GRAVITY_PRESETS, type Env } from './sim/env';
import { buildPlane, Flight, NO_DAMAGE, planeNotes, SHEET_W, type Damage, type DamageLevel, type PlaneModel } from './sim/plane';
import { buildBoat, Voyage, type BoatModel } from './sim/boat';
import { City } from './world/layout';
import { DEFAULT_PLACE, getPlace, placeEnv, placesFor, type Place } from './world/places';
import { CityView } from './render/cityView';
import { PeopleView } from './render/people';
import { NatureView } from './render/nature';
import { Crowd, type Shout } from './world/crowd';
import { deformPlane, hullMesh, paperMaterial, PAPERS, partsMesh, planeMesh, raftMesh, type PaperStyle } from './render/paperMesh';
import { addedMass, BATTERY_SIZES, clean, grip, MOTOR_COUNTS, MOTOR_PLACES, PAPER_GSMS, paperMass, PART, runTime, staticThrust, TAPE_STRIPS, thrust, type PowerRun, type PowerSetup } from './sim/motor';
import { Desk } from './render/desk';
import { Sfx } from './core/sfx';
import { MusicPlayer, TRACKS, type TrackId } from './core/music';
import { bests, recordBest, settings, updateSettings } from './core/settings';
import { applyLang, isRtl, lang, LANGS, setLang, t, type Lang } from './core/i18n';
import { cleanName, Garage, sheetFromDesign, type Design } from './core/garage';

type Screen = 'home' | 'garage' | 'fold' | 'prep' | 'aim' | 'watch' | 'result';

const FREE_PLANE: PlaneFinish = { keel: 0.12, dihedral: 8, tail: 8 };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmtDist = (m: number) => t('{n} m', { n: m < 100 ? m.toFixed(1) : Math.round(m).toString() });
const fmtTime = (s: number) => (s < 60 ? t('{n} s', { n: s.toFixed(1) }) : `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`);
const D2R = Math.PI / 180;
/** small drawings of the "open it up" steps that the flat desk can't fold */
function openPic(key: string, fill: string, ink: string): string {
  const P = (pts: string, f = fill, extra = '') => `<polygon points="${pts}" fill="${f}" ${extra}/>`;
  const dash = 'stroke-dasharray="3 3" fill="none"';
  const arrow = (x1: number, y1: number, x2: number, y2: number) => {
    const a = Math.atan2(y2 - y1, x2 - x1),
      h = 6;
    const p1 = `${x2 - h * Math.cos(a - 0.5)},${y2 - h * Math.sin(a - 0.5)}`,
      p2 = `${x2 - h * Math.cos(a + 0.5)},${y2 - h * Math.sin(a + 0.5)}`;
    return `<path d="M${x1},${y1} L${x2},${y2} M${p1} L${x2},${y2} L${p2}" fill="none" stroke="#ff6a3d" stroke-width="2.4" stroke-linecap="round"/>`;
  };
  let body = '';
  switch (key) {
    case 'hat-square':
      body = P('8,62 50,62 29,32') + P('8,62 50,62 50,70 8,70') + arrow(56, 52, 70, 52) + P('98,14 120,46 98,78 76,46') + `<line x1="98" y1="14" x2="98" y2="78" stroke="${ink}" ${dash}/>`;
      break;
    case 'triangle':
      body = P('60,10 100,50 60,90 20,50', 'none', `stroke="${ink}" ${dash}`) + P('20,50 100,50 60,10') + P('20,50 100,50 60,22', fill, 'opacity="0.75"') + arrow(60, 82, 60, 58);
      break;
    case 'square-small':
      body = P('8,66 52,66 30,40') + arrow(58, 54, 72, 54) + P('98,28 116,46 98,64 80,46') + `<line x1="98" y1="28" x2="98" y2="64" stroke="${ink}" ${dash}/>`;
      break;
    case 'boat':
      body = P('10,48 110,48 86,74 34,74') + P('36,48 84,48 60,14') + arrow(28, 40, 10, 34) + arrow(92, 40, 110, 34);
      break;
    case 'sampan-pull':
      body = P('10,45 22,38 98,38 110,45 98,52 22,52') + arrow(45, 38, 45, 22) + arrow(75, 38, 75, 22) + arrow(45, 52, 45, 68) + arrow(75, 52, 75, 68);
      break;
    case 'sampan':
      body = P('4,40 24,52 96,52 116,40 100,58 20,58') + P('4,40 30,44 30,52 24,52') + P('116,40 90,44 90,52 96,52');
      break;
    case 'punt-walls':
      body = P('20,30 100,30 100,72 20,72') + P('32,40 88,40 88,62 32,62', fill, 'opacity="0.7"') + arrow(26, 51, 26, 36) + arrow(94, 51, 94, 36) + arrow(60, 68, 60, 56);
      break;
    case 'punt':
      body = P('14,40 106,40 100,66 20,66') + P('14,40 106,40 112,32 20,32', fill, 'opacity="0.6"') + P('100,66 106,40 112,32 108,58');
      break;
    case 'duck-neck':
      body = P('20,50 100,50 100,82 20,82') + P('20,50 60,10 100,50') + `<path d="M60,22 L60,40" stroke="#ff6a3d" stroke-width="2" ${dash}/>` + arrow(60, 40, 60, 24);
      break;
    default:
      body = P('20,52 92,52 84,68 30,68') + P('70,52 84,52 80,18 74,18') + P('74,18 82,18 96,24 80,26', fill) + P('94,22 104,24 94,26', '#f08a24');
  }
  return `<svg class="open-pic" viewBox="0 0 120 90" aria-hidden="true"><g stroke="${ink}" stroke-width="1.6" stroke-linejoin="round">${body}</g></svg>`;
}

const fmtCm = (sheetWidths: number) => t('{n} cm', { n: (sheetWidths * SHEET_W * 100).toFixed(1) });

export class Game {
  private renderer: THREE.WebGLRenderer;
  private desk: Desk;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(55, 1, 0.05, 3000);
  private city = new City();
  private view: CityView;
  /** people and animals in the streets, and the nature props, rebuilt with each place */
  private crowd!: Crowd;
  private people!: PeopleView;
  private nature!: NatureView;
  private sfx = new Sfx();
  private music = new MusicPlayer();
  private clock = new THREE.Clock();
  private screen: Screen = 'home';

  private kind: ShapeKind = 'plane';
  private recipe: Recipe | null = null;
  /** step count at which the folder left the guide (−1 = still on it) */
  private offGuideAt = -1;
  private sheet = new Sheet();
  private finish: PlaneFinish = { ...FREE_PLANE };
  private env: Env = { ...ENVS[0] };
  private paper: PaperStyle;
  private mat: THREE.MeshStandardMaterial;

  private model: PlaneModel | null = null;
  private boat: BoatModel | null = null;
  private craft: THREE.Group | null = null;
  private shadow: THREE.Mesh;
  private flight: Flight | null = null;
  private voyage: Voyage | null = null;
  private endT = 0;
  private lastHits = 0;
  private lastBumps = 0;
  private lastImpacts = 0;
  private shownDamage: DamageLevel = 'none';
  /** the plane mesh's nose z, length and span, for denting it */
  private craftDims: [number, number, number] = [0, 0, 0];
  private lastWater = 0;
  /** power events already shown, parts already dropped, the plane balance the mesh was drawn for */
  private lastPowerEv = 0;
  private droppedParts = new Set<number>();
  private craftCom: [number, number, number] = [0, 0, 0];
  private debris: { obj: THREE.Object3D; vel: THREE.Vector3; spin: number; water: boolean; t: number }[] = [];
  private camMode = 0;
  /** the friends cheer a moment after the throw */
  private cheerT = -1;
  private simSpeed = 1;
  private orbit = 0;
  private aimAngle = 6;
  private charging: number | null = null;
  private trail: THREE.Line;
  private trailPts: number[] = [];

  private drag: { a: V2; b: V2 | null; id: number } | null = null;
  /** fold only the flap you grab, not every layer under it */
  private flap = false;
  /** planes end with two 3D folds on the desk: pick the wing crease, fold in half, fold the wings */
  private wingStage: null | 'crease' | 'half' | 'wings' = null;
  /** boats: which of the recipe's "open it up" pictures is showing (null: still folding) */
  private openStage: number | null = null;
  private creaseDrag: number | null = null;
  private wingDrag: { a: V2; id: number } | null = null;
  private toastTimer = 0;

  /** saved designs, on this device */
  private garage = new Garage();
  /** the garage design on the desk now, if it came from (or was saved to) the garage */
  private designId: string | null = null;
  /** the last result, so a design saved from the result screen keeps its best */
  private lastResult: { score: number; env: string } | null = null;
  /** what OK does in the name box */
  private dialogOk: ((name: string) => void) | null = null;
  /** garage card waiting for a second tap to delete */
  private armedDelete: string | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private ui: HTMLElement,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      // the city spans centimetres (a paper plane) to kilometres (the sky): a log depth
      // buffer keeps the street, lane marks and shadows from flickering in the distance
      logarithmicDepthBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.paper = PAPERS.find((p) => p.id === settings.paper) ?? PAPERS[0];
    this.mat = paperMaterial(this.paper);
    this.desk = new Desk(this.mat);
    this.view = new CityView(this.city, this.scene);
    this.view.setLook(this.env.tod, this.env.rain);
    this.makeLife();
    this.scene.add(this.cam);

    // a soft blob shadow under the plane / boat
    const sc = document.createElement('canvas');
    sc.width = sc.height = 64;
    const g = sc.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.visible = false;
    this.scene.add(this.shadow);
    // a faint line showing the path so far
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);

    this.applyQuality();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', () => this.cancelDrag());
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    const unlock = () => this.unlockAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    ui.addEventListener('click', (e) => this.onClick(e));
    ui.addEventListener('input', (e) => this.onInput(e));
    ui.addEventListener('pointerdown', (e) => this.onUiDown(e));

    applyLang();
    this.goHome();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ------------------------------------------------------------ audio

  private unlockAudio(): void {
    this.sfx.unlock();
    const ctx = this.sfx.context;
    if (ctx) {
      this.music.attach(ctx, this.sfx.noise);
      this.applyAudio();
    }
  }

  private applyAudio(): void {
    this.sfx.set(settings.sfx, settings.sfxVolume);
    this.music.set(settings.music, settings.musicVolume);
    this.pickTrack();
  }

  private pickTrack(): void {
    if (settings.track !== 'auto') {
      this.music.play(settings.track as TrackId);
      return;
    }
    let id: TrackId = 'breeze';
    if (this.screen !== 'home' && this.screen !== 'garage' && this.screen !== 'fold') {
      if (this.kind === 'boat') id = 'canal';
      else id = this.env.tod === 'night' ? 'neon' : 'rooftop';
    }
    this.music.play(id);
  }

  // ------------------------------------------------------------ sizing

  private applyQuality(): void {
    const cap = settings.quality === 'high' ? 2 : settings.quality === 'medium' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  private resize(): void {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.fitView();
  }

  /**
   * Keep what you are looking at in the part of the screen the panels leave free. On a phone
   * in portrait the bottom panel covers a third of the screen, so the 3D view (and the desk)
   * is shifted up into the gap between the top bar and the panel.
   */
  private fitView(): void {
    const w = window.innerWidth,
      h = window.innerHeight;
    const rect = (sel: string) => {
      const el = this.$(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    if (this.screen === 'fold') {
      const t = rect('.fold-top'),
        b = rect('.fold-bottom');
      this.desk.padTop = t ? Math.min(0.3, t.bottom / h + 0.015) : 0.18;
      this.desk.padBottom = b ? Math.min(0.45, (h - b.top) / h + 0.015) : 0.2;
      this.desk.resize(w, h);
      return;
    }
    let x0 = 0,
      x1 = w,
      y0 = 0,
      y1 = h;
    const top = rect('.prep-top') ?? rect('.watch-top');
    if (top) y0 = Math.max(y0, top.bottom);
    const bottom = this.screen === 'prep' ? rect('.prep') : this.screen === 'aim' ? rect('.aim') : this.screen === 'watch' ? rect('.watch-bottom') : null;
    if (bottom) {
      if (bottom.left > w * 0.35 && bottom.width < w * 0.65) x1 = Math.min(x1, bottom.left);
      else y1 = Math.min(y1, bottom.top);
    }
    if (y1 - y0 < h * 0.2 || x1 - x0 < w * 0.25 || this.screen === 'home' || this.screen === 'garage' || this.screen === 'result') {
      this.cam.clearViewOffset();
      return;
    }
    const dx = (x0 + x1) / 2 - w / 2,
      dy = (y0 + y1) / 2 - h / 2;
    this.cam.setViewOffset(w, h, -dx, -dy, w, h);
  }

  // ------------------------------------------------------------ UI plumbing

  private render(html: string, cls = ''): void {
    this.ui.innerHTML = `<div class="screen ${cls}">${html}</div><div class="toast" id="toast"></div>`;
    this.fitView();
  }

  private $(sel: string): HTMLElement | null {
    return this.ui.querySelector(sel);
  }

  private toast(text: string, ms = 2600): void {
    const t = this.$('#toast');
    if (!t) return;
    t.textContent = text;
    t.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), ms);
  }

  private onClick(e: MouseEvent): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el || el.hasAttribute('disabled')) return;
    this.sfx.click();
    const arg = el.dataset.arg ?? '';
    switch (el.dataset.act) {
      case 'home':
        return this.goHome();
      case 'start':
        return this.startFold(el.dataset.kind as ShapeKind, arg || null);
      case 'settings':
        return this.showSettings();
      case 'garage':
        return this.goGarage();
      case 'lang':
        return this.switchLang(arg as Lang);
      case 'save':
        return this.saveFlow();
      case 'save-new':
        return this.saveAsNew();
      case 'save-update':
        return this.saveChanges();
      case 'dlg-ok':
        return this.dialogConfirm();
      case 'dlg-cancel':
        return this.closeDialog();
      case 'g-play':
        return this.playDesign(arg);
      case 'g-copy':
        return this.copyDesign(arg);
      case 'g-rename':
        return this.renameDesign(arg);
      case 'g-delete':
        return this.deleteDesign(arg);
      case 'close-settings':
        return this.closeSettings();
      case 'undo':
        return this.foldTool('undo');
      case 'flip':
        return this.foldTool('flip');
      case 'reset':
        return this.foldTool('reset');
      case 'showme':
        return this.foldTool('showme');
      case 'paper':
        return this.setPaper(arg);
      case 'done-fold':
        return this.nextFromFold();
      case 'layers':
        this.flap = !this.flap;
        this.refreshFold(false);
        this.toast(this.flap ? t('Now a fold lifts only the flap you grab.') : t('Now a fold takes every layer under your finger.'));
        return;
      case 'refold':
        return this.backToFold();
      case 'env':
        return this.setEnv(arg);
      case 'place':
        return this.setPlace(arg);
      case 'pw': {
        const [k, v] = arg.split(':');
        return this.setPower(k, v);
      }
      case 'gravity': {
        const g = GRAVITY_PRESETS.find((p) => p.id === arg);
        if (g) this.labChange({ gravity: g.g });
        return;
      }
      case 'recommend':
        if (this.recipe?.finish) {
          this.finish = { ...this.recipe.finish };
          this.rebuildPlane();
          this.goPrep(false);
        }
        return;
      case 'go-aim':
        return this.goAim();
      case 'cam':
        this.camMode = (this.camMode + 1) % 5;
        this.updateWatchButtons();
        return;
      case 'speed': {
        const opts = this.kind === 'plane' ? [1, 2, 4, 8, 0.5] : [1, 4, 16];
        this.simSpeed = opts[(opts.indexOf(this.simSpeed) + 1) % opts.length];
        this.updateWatchButtons();
        return;
      }
      case 'skip':
        return this.skip();
      case 'again':
        return this.goAim();
      case 'adjust':
        return this.goPrep();
      case 'lab-toggle':
        this.$('.lab')?.classList.toggle('open');
        return;
    }
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.in;
    if (!k) return;
    const v = parseFloat(el.value);
    const out = el.parentElement?.querySelector('output');
    switch (k) {
      case 'keel':
      case 'dihedral':
      case 'tail':
        this.finish = { ...this.finish, [k]: v };
        if (out) out.textContent = k === 'keel' ? fmtCm(v) : `${v}°`;
        this.rebuildPlane();
        this.renderNotes();
        return;
      case 'angle':
        this.aimAngle = v;
        if (out) out.textContent = `${v > 0 ? '+' : ''}${v}°`;
        return;
      case 'wind':
        if (out) out.textContent = t('{n} m/s', { n: v.toFixed(1) });
        return this.labChange({ wind: v });
      case 'windDir':
        if (out) out.textContent = this.dirName(v);
        return this.labChange({ windDir: v });
      case 'gusts':
        if (out) out.textContent = `${Math.round(v * 100)}%`;
        return this.labChange({ gusts: v });
      case 'current':
        if (out) out.textContent = t('{n} m/s', { n: v.toFixed(2) });
        return this.labChange({ current: v });
      case 'rain':
        if (out) out.textContent = `${Math.round(v * 100)}%`;
        return this.labChange({ rain: v });
      case 'musicVolume':
      case 'sfxVolume':
        updateSettings({ [k]: v });
        return this.applyAudio();
      case 'music':
      case 'sfx':
        updateSettings({ [k]: el.checked });
        return this.applyAudio();
      case 'track':
        updateSettings({ track: (el as unknown as HTMLSelectElement).value });
        return this.applyAudio();
      case 'quality':
        updateSettings({ quality: (el as unknown as HTMLSelectElement).value as 'low' | 'medium' | 'high' });
        this.applyQuality();
        return this.resize();
    }
  }

  // ------------------------------------------------------------ home

  private goHome(): void {
    this.sfx.motor(0);
    this.screen = 'home';
    this.clearCraft();
    this.flight = this.voyage = null;
    this.env = { ...ENVS[0] };
    this.view.setLook('dusk', 0);
    this.sfx.rain(0);
    this.sfx.wind(0);
    const best = (id: string, boat = id === 'free-boat') => {
      const keys = Object.keys(bests).filter((k) => k.startsWith(id + ':'));
      if (!keys.length) return '';
      const b = Math.max(...keys.map((k) => bests[k].score));
      return `<span class="best">${t('Best {v}', { v: boat ? fmtTime(b) : fmtDist(b) })}</span>`;
    };
    const card = (r: Recipe) => `
      <button class="shape" data-act="start" data-kind="${r.kind}" data-arg="${r.id}" style="--c1:${r.colors[0]};--c2:${r.colors[1]}">
        <b>${esc(t(r.name))}</b><small>${esc(t(r.blurb))}</small>${best(r.id, r.kind === 'boat')}
        <i>${t('{n} folds', { n: r.steps.filter((s) => !s.turn).length })}</i>
      </button>`;
    const planes = RECIPES.filter((r) => r.kind === 'plane');
    const boats = RECIPES.filter((r) => r.kind === 'boat');
    this.render(
      `<div class="home">
        <h1>${t('Paper <span>Sky</span>')}</h1>
        <p class="tag">${t('One sheet of paper. Fold it, let go, and watch where it ends up.')}</p>
        <div class="home-top">
          <button class="btn garage-btn" data-act="garage">${t('My garage')}<span class="count">${this.garage.count}</span></button>
          ${this.langSwitch()}
        </div>
        <div class="cols">
          <section><h2>${t('Fly it')}</h2><p class="sub">${t('Thrown from a city tower, the Eiffel Tower, the Empire State Building or the Burj Khalifa.')}</p>
            <div class="shapes">${planes.map(card).join('')}
              <button class="shape free" data-act="start" data-kind="plane" data-arg=""><b>${t('Freestyle plane')}</b><small>${t("Fold it any way you like. Nose-heavy? Lopsided? You'll see.")}</small>${best('free-plane')}<i>${t('your folds')}</i></button>
            </div></section>
          <section><h2>${t('Float it')}</h2><p class="sub">${t('Set down on a city canal, in Amsterdam, on Milan\'s Navigli or on a park pond. How long before it sinks?')}</p>
            <div class="shapes">${boats.map(card).join('')}
              <button class="shape free" data-act="start" data-kind="boat" data-arg=""><b>${t('Freestyle boat')}</b><small>${t('Anything floats for a while. Proper hulls last longer.')}</small>${best('free-boat')}<i>${t('your folds')}</i></button>
            </div></section>
        </div>
        <div class="home-foot"><button class="btn ghost" data-act="settings">${t('Settings')}</button></div>
      </div>`,
      'menu',
    );
    this.pickTrack();
  }

  // ------------------------------------------------------------ language

  private langSwitch(): string {
    const now = lang();
    return `<div class="lang-switch">${LANGS.map((l) => `<button class="btn tiny ${l.id === now ? 'on' : ''}" data-act="lang" data-arg="${l.id}" lang="${l.id}">${l.name}</button>`).join('')}</div>`;
  }

  private switchLang(l: Lang): void {
    if (l !== 'en' && l !== 'ar') return;
    const settingsOpen = !!this.$('#settings');
    setLang(l);
    if (this.screen === 'garage') this.goGarage();
    else this.goHome();
    if (settingsOpen) this.showSettings();
  }

  // ------------------------------------------------------------ garage

  private designInput(name: string) {
    return { name, kind: this.kind, recipeId: this.recipe?.id ?? null, offGuideAt: this.offGuideAt, ops: this.sheet.ops, finish: { ...this.finish }, paper: this.paper.id, power: this.powerSetup };
  }

  /** has the design on the desk changed since it was saved? */
  private changedFrom(d: Design): boolean {
    const now = this.designInput(d.name);
    return d.kind !== now.kind || d.paper !== now.paper || JSON.stringify(clean(d.power)) !== JSON.stringify(now.power) || JSON.stringify(d.ops) !== JSON.stringify(now.ops) || JSON.stringify(d.finish) !== JSON.stringify(now.finish);
  }

  private get currentDesign(): Design | null {
    return this.designId ? (this.garage.get(this.designId) ?? null) : null;
  }

  private defaultName(): string {
    if (this.guidedDone) return t(this.recipe!.name);
    return this.kind === 'plane' ? t('My plane') : t('My boat');
  }

  /** the save part of the result screen */
  private saveBoxHtml(): string {
    const d = this.currentDesign;
    if (!d) return `<button class="btn save" data-act="save-new">${t('Save to my garage')}</button>`;
    if (!this.changedFrom(d)) return `<p class="saved">${t('Saved in your garage as “{name}”.', { name: esc(d.name) })}</p>`;
    return `<p class="saved">${t('You changed “{name}”.', { name: esc(d.name) })}</p>
      <div class="save-row"><button class="btn save" data-act="save-update">${t('Save changes')}</button><button class="btn save" data-act="save-new">${t('Save as new')}</button></div>`;
  }

  private refreshSaveBox(): void {
    const box = this.$('#savebox');
    if (box) box.innerHTML = this.saveBoxHtml();
  }

  /** the Save button on the tuning screen */
  private saveFlow(): void {
    const d = this.currentDesign;
    if (!d) return this.saveAsNew();
    if (!this.changedFrom(d)) {
      this.toast(t('Already saved in your garage as “{name}”.', { name: d.name }));
      return;
    }
    this.openDialog(t('Save “{name}”', { name: d.name }), '', '', null, [
      ['save-update', t('Save changes')],
      ['save-new', t('Save as new')],
    ]);
  }

  private saveAsNew(): void {
    const d = this.currentDesign;
    const base = d ? t('{name} copy', { name: d.name }) : this.defaultName();
    this.openDialog(t('Name your design'), this.garage.freeName(base), t('Save'), (name) => {
      const best = this.screen === 'result' ? this.lastResult : null;
      const { design, stored } = this.garage.add({ ...this.designInput(name), best });
      this.designId = design.id;
      this.toast(stored ? t('Saved to your garage as “{name}”.', { name: design.name }) : t('Saved for now, but this browser would not keep it after you close the game.'), 3200);
      this.afterSave();
    });
  }

  private saveChanges(): void {
    const d = this.currentDesign;
    if (!d) return this.saveAsNew();
    this.closeDialog();
    // a changed shape starts a fresh best; if you just tested it, that result is its best
    const best = this.screen === 'result' ? this.lastResult : null;
    const folds = JSON.stringify(d.ops) !== JSON.stringify(this.sheet.ops) || JSON.stringify(d.finish) !== JSON.stringify(this.finish);
    this.garage.update(d.id, { ...this.designInput(d.name), ...(folds ? { best } : {}) });
    this.toast(t('Saved the changes to “{name}”.', { name: d.name }));
    this.afterSave();
  }

  private afterSave(): void {
    this.refreshSaveBox();
    if (this.screen === 'prep') {
      const h = this.$('.prep h2');
      if (h) h.textContent = this.shapeName;
    }
  }

  /** a small box asking for a name (or offering a few choices) */
  private openDialog(title: string, value: string, okLabel: string, ok: ((name: string) => void) | null, choices: [string, string][] = []): void {
    this.closeDialog();
    this.dialogOk = ok;
    const el = document.createElement('div');
    el.className = 'modal';
    el.id = 'dlg';
    el.innerHTML = `<div class="panel dialog">
      <h2>${esc(title)}</h2>
      ${ok ? `<input type="text" id="dname" maxlength="40" value="${esc(value)}" autocomplete="off" enterkeyhint="done">` : ''}
      <div class="btn-col">
        ${choices.map(([act, label]) => `<button class="btn" data-act="${act}">${esc(label)}</button>`).join('')}
        ${ok ? `<button class="btn primary" data-act="dlg-ok">${esc(okLabel)}</button>` : ''}
        <button class="btn ghost" data-act="dlg-cancel">${t('Cancel')}</button>
      </div>
    </div>`;
    this.ui.appendChild(el);
    const input = el.querySelector<HTMLInputElement>('#dname');
    if (input) {
      input.focus();
      input.select();
    }
  }

  private dialogConfirm(): void {
    const input = this.$('#dname') as HTMLInputElement | null;
    const ok = this.dialogOk;
    if (!ok || !input) return;
    const name = cleanName(input.value, '');
    if (!name) {
      input.focus();
      return;
    }
    this.closeDialog();
    ok(name);
  }

  private closeDialog(): void {
    this.$('#dlg')?.remove();
    this.dialogOk = null;
  }

  private goGarage(): void {
    this.screen = 'garage';
    this.armedDelete = null;
    this.closeDialog();
    this.clearCraft();
    this.flight = this.voyage = null;
    this.view.setLook('dusk', 0);
    this.sfx.rain(0);
    this.sfx.wind(0);
    const list = this.garage.all();
    const body = list.length
      ? `<div class="gcards">${list.map((d) => this.designCard(d)).join('')}</div>`
      : `<div class="panel g-empty"><p>${t('No saved designs yet.')}</p><p>${t('Fold a plane or a boat, test it, then tap “Save to my garage”.')}</p></div>`;
    this.render(
      `<div class="home garage">
        <div class="g-head"><button class="btn ghost small" data-act="home">${t('‹ Home')}</button><h1>${t('My garage')}</h1><span></span></div>
        <p class="tag">${t('Your saved designs. Fly or float one again, or copy it to change it.')}</p>
        ${body}
      </div>`,
      'menu',
    );
    this.pickTrack();
  }

  private designCard(d: Design): string {
    const recipe = d.recipeId ? getRecipe(d.recipeId) : undefined;
    const folds = d.ops.filter((o) => o.t === 'fold').length;
    const kind = d.kind === 'plane' ? t('Plane') : t('Boat');
    const from = recipe && d.offGuideAt < 0 ? t(recipe.name) : t('freestyle');
    const at = d.best?.env.split('@')[1];
    const best = d.best
      ? t('Best {v}', { v: d.kind === 'plane' ? fmtDist(d.best.score) : fmtTime(d.best.score) }) + (at ? ` · ${esc(t(getPlace(at, d.kind).name))}` : '')
      : t('Not tested yet');
    const armed = this.armedDelete === d.id;
    return `<div class="gcard" data-id="${d.id}">
      ${this.thumb(d)}
      <div class="g-info"><b>${esc(d.name)}</b><small>${kind} · ${folds === 1 ? t('1 fold') : t('{n} folds', { n: folds })} · ${esc(from)}</small><small class="best">${best}</small></div>
      <div class="g-acts">
        <button class="btn primary small" data-act="g-play" data-arg="${d.id}">${d.kind === 'plane' ? t('Fly it') : t('Float it')}</button>
        <button class="btn small" data-act="g-copy" data-arg="${d.id}">${t('Copy and change')}</button>
        <button class="btn small ghost" data-act="g-rename" data-arg="${d.id}">${t('Rename')}</button>
        <button class="btn small ghost ${armed ? 'danger' : ''}" data-act="g-delete" data-arg="${d.id}">${armed ? t('Tap again to delete') : t('Delete')}</button>
      </div>
    </div>`;
  }

  /** a little top view of the folded sheet */
  private thumb(d: Design): string {
    const paper = PAPERS.find((p) => p.id === d.paper) ?? PAPERS[0];
    let polys = '';
    try {
      const facets = [...sheetFromDesign(d).facets].sort((a, b) => a.layer - b.layer);
      polys = facets.map((f) => `<polygon points="${current(f).map((p) => `${p[0].toFixed(3)},${(-p[1]).toFixed(3)}`).join(' ')}"/>`).join('');
    } catch {
      polys = '';
    }
    return `<svg class="g-thumb" viewBox="-0.8 -0.8 1.6 1.6" aria-hidden="true"><g fill="${paper.color}" stroke="${paper.ink}" stroke-width="0.012" stroke-linejoin="round">${polys}</g></svg>`;
  }

  /** put a saved design on the desk (folds, touches and paper) */
  private loadDesign(d: Design): void {
    this.kind = d.kind;
    this.recipe = d.recipeId ? (getRecipe(d.recipeId) ?? null) : null;
    this.offGuideAt = this.recipe ? d.offGuideAt : -1;
    this.sheet = sheetFromDesign(d);
    this.finish = { ...d.finish };
    this.env = { ...ENVS[0] };
    this.model = null;
    this.boat = null;
    this.applyPaper(d.paper);
    updateSettings(d.kind === 'plane' ? { planePower: clean(d.power) } : { boatPower: clean(d.power) });
    this.designId = d.id;
  }

  private playDesign(id: string): void {
    const d = this.garage.get(id);
    if (!d) return;
    this.loadDesign(d);
    this.goPrep();
  }

  private copyDesign(id: string): void {
    const d = this.garage.get(id);
    if (!d) return;
    this.openDialog(t('Name the copy'), this.garage.freeName(t('{name} copy', { name: d.name })), t('Copy'), (name) => {
      const c = this.garage.clone(id, name);
      if (!c) return;
      this.loadDesign(c);
      this.backToFold();
      this.toast(t('Copied as “{name}”. Change the folds, then save it.', { name: c.name }), 3800);
    });
  }

  private renameDesign(id: string): void {
    const d = this.garage.get(id);
    if (!d) return;
    this.openDialog(t('Rename'), d.name, t('Save'), (name) => {
      this.garage.rename(id, name);
      this.goGarage();
    });
  }

  private deleteDesign(id: string): void {
    if (this.armedDelete !== id) {
      this.armedDelete = id;
      for (const b of this.ui.querySelectorAll<HTMLElement>('[data-act=g-delete]')) {
        const on = b.dataset.arg === id;
        b.classList.toggle('danger', on);
        b.textContent = on ? t('Tap again to delete') : t('Delete');
      }
      return;
    }
    const d = this.garage.get(id);
    this.garage.remove(id);
    if (this.designId === id) this.designId = null;
    this.goGarage();
    if (d) this.toast(t('Deleted “{name}”.', { name: d.name }));
  }

  // ------------------------------------------------------------ settings

  private showSettings(): void {
    const el = document.createElement('div');
    el.className = 'modal';
    el.id = 'settings';
    const tracks = [`<option value="auto">${t('Each screen picks')}</option>`, ...TRACKS.map((tr) => `<option value="${tr.id}">${esc(t(tr.name))}</option>`)];
    el.innerHTML = `<div class="panel settings">
      <h2>${t('Settings')}</h2>
      <div class="row"><span>${t('Language')}</span>${this.langSwitch()}</div>
      <label class="row"><span>${t('Music')}</span><input type="checkbox" data-in="music" ${settings.music ? 'checked' : ''}></label>
      <label class="row"><span>${t('Music volume')}</span><input type="range" min="0" max="1" step="0.05" value="${settings.musicVolume}" data-in="musicVolume"></label>
      <label class="row"><span>${t('Tune')}</span><select data-in="track">${tracks.join('')}</select></label>
      <label class="row"><span>${t('Sounds')}</span><input type="checkbox" data-in="sfx" ${settings.sfx ? 'checked' : ''}></label>
      <label class="row"><span>${t('Sound volume')}</span><input type="range" min="0" max="1" step="0.05" value="${settings.sfxVolume}" data-in="sfxVolume"></label>
      <label class="row"><span>${t('Graphics')}</span><select data-in="quality"><option value="low">${t('Fast')}</option><option value="medium">${t('Balanced')}</option><option value="high">${t('Sharp')}</option></select></label>
      <p class="note">${t('All music and sounds are made live in your browser.')}</p>
      <button class="btn primary" data-act="close-settings">${t('Done')}</button>
    </div>`;
    this.ui.appendChild(el);
    (el.querySelector('[data-in=track]') as HTMLSelectElement).value = settings.track;
    (el.querySelector('[data-in=quality]') as HTMLSelectElement).value = settings.quality;
  }

  private closeSettings(): void {
    this.$('#settings')?.remove();
  }

  // ------------------------------------------------------------ folding

  private startFold(kind: ShapeKind, recipeId: string | null): void {
    this.kind = kind;
    this.recipe = recipeId ? (getRecipe(recipeId) ?? null) : null;
    this.offGuideAt = -1;
    this.designId = null;
    this.sheet = new Sheet();
    this.finish = { ...(this.recipe?.finish ?? FREE_PLANE) };
    this.env = { ...ENVS[0] };
    this.backToFold();
    if (this.recipe) this.toast(t('Drag from the orange ring along the arrow, or tap "Show me".'), 4000);
    else this.toast(t('Grab any point of the paper and drag it to where it should land.'), 4000);
  }

  private backToFold(): void {
    this.screen = 'fold';
    this.wingStage = null;
    this.openStage = null;
    this.desk.showModel(null);
    this.desk.showWings(null);
    this.desk.showCreases(null);
    this.clearCraft();
    this.flight = this.voyage = null;
    this.sfx.wind(0);
    this.sfx.rain(0);
    const papers = PAPERS.map((p) => `<button class="chip ${p.id === this.paper.id ? 'on' : ''}" data-act="paper" data-arg="${p.id}" title="${esc(t(p.name))}" style="--chip:${p.color}"></button>`).join('');
    this.render(
      `<div class="fold-top">
        <button class="btn ghost small" data-act="home">${t('‹ Home')}</button>
        <div class="fold-title"><b id="ftitle"></b><span id="fstep"></span></div>
      </div>
      <div class="open-card" id="opencard" hidden></div>
      <div class="fold-bottom">
        <div class="tools">
          <button class="btn small" data-act="undo" id="undo">${t('Undo')}</button>
          <button class="btn small" data-act="flip" id="flip">${t('Turn over')}</button>
          <button class="btn small" data-act="reset">${t('Start over')}</button>
          <button class="btn small" data-act="layers" id="layers"></button>
          <button class="btn small" data-act="showme" id="showme">${t('Show me')}</button>
          <button class="btn primary" data-act="done-fold" id="donefold">${t('Done')}</button>
        </div>
        <div class="papers">${papers}</div>
      </div>`,
      'fold',
    );
    this.refreshFold();
    this.pickTrack();
  }

  private get guideStep() {
    if (!this.recipe || this.offGuideAt >= 0) return null;
    return this.recipe.steps[this.sheet.steps] ?? null;
  }

  private get guidedDone(): boolean {
    return !!this.recipe && this.offGuideAt < 0 && this.sheet.steps === this.recipe.steps.length;
  }

  /** what this fold will be called and remembered as */
  private get shapeId(): string {
    if (this.guidedDone) return this.recipe!.id;
    return this.kind === 'plane' ? 'free-plane' : 'free-boat';
  }

  private get shapeName(): string {
    const d = this.designId ? this.garage.get(this.designId) : null;
    if (d) return d.name;
    if (this.guidedDone) return t(this.recipe!.name);
    return this.kind === 'plane' ? t('Your plane') : t('Your boat');
  }

  private refreshFold(drawSheet = true): void {
    const step = this.guideStep;
    const ws = this.wingStage;
    if (drawSheet && !ws) {
      if (this.openStage === null) {
        this.desk.showSheet(this.sheet.facets);
        this.desk.showHint(step && !step.turn ? step.a : null, step && !step.turn ? step.b : undefined);
      }
    }
    const open = this.guidedDone ? (this.recipe?.open ?? null) : null;
    const os = open && this.openStage !== null ? Math.min(this.openStage, open.length - 1) : null;
    const card = this.$('#opencard');
    if (card) {
      if (open && os !== null) {
        card.hidden = false;
        card.innerHTML = `${os === open.length - 1 ? '' : openPic(open[os].pic, this.paper.color, this.paper.ink)}<p>${esc(t(open[os].text))}</p>`;
        card.classList.toggle('last', os === open.length - 1);
      } else card.hidden = true;
    }
    const title = this.$('#ftitle'),
      st = this.$('#fstep');
    const n = this.sheet.steps;
    const plane = this.kind === 'plane';
    const design = this.designId ? this.garage.get(this.designId) : null;
    if (title) title.textContent = design ? design.name : this.recipe ? t(this.recipe.name) : plane ? t('Freestyle plane') : t('Freestyle boat');
    if (st) {
      const cm = fmtCm(this.finish.keel);
      if (ws === 'crease') st.textContent = t('Wings: drag an orange line to choose where the wings fold ({cm} from the middle). Then drag across to fold it in half.', { cm });
      else if (ws === 'half') st.textContent = t('Folded in half. Now drag outwards to fold the wings down.');
      else if (ws === 'wings') st.textContent = t('A plane! Take it to the roof.');
      else if (open && os !== null) st.textContent = t('Open it up: {n} of {total}', { n: os + 1, total: open.length });
      else if (step) st.textContent = t('Fold {n} of {total}: {text}', { n: n + 1, total: this.recipe!.steps.length, text: t(step.text) });
      else if (this.guidedDone) st.textContent = plane ? t('Flat folds done! Now fold it in half and make the wings.') : open ? t('Flat folds done! Now open it up into a boat.') : t('Done! Take it to the canal.');
      else if (this.recipe) st.textContent = t('Off the guide ({n} folds). Undo to get back on it, or carry on freestyle.', { n });
      else if (!n) st.textContent = t('Drag a point of the paper to where it should land.');
      else if (n === 1) st.textContent = plane ? t('1 fold. Keep going, or make the wings.') : t('1 fold. Keep going, or tap Done.');
      else st.textContent = plane ? t('{n} folds. Keep going, or make the wings.', { n }) : t('{n} folds. Keep going, or tap Done.', { n });
    }
    const done = this.$('#donefold');
    if (done) {
      done.textContent = !plane
        ? open && (os === null || os < open.length - 1)
          ? os === null
            ? t('Open it up ›')
            : t('Next ›')
          : t('To the canal ›')
        : ws === 'crease' ? t('Fold in half ›') : ws === 'half' ? t('Fold the wings ›') : ws === 'wings' ? t('To the roof ›') : t('Make the wings ›');
      done.classList.toggle('pulse', ws === 'wings' || (!ws && this.guidedDone));
      if (!ws && this.recipe && !this.guidedDone && this.offGuideAt < 0) done.setAttribute('disabled', '');
      else done.removeAttribute('disabled');
    }
    const show = this.$('#showme');
    if (show) show.style.display = step && !ws ? '' : 'none';
    const undo = this.$('#undo');
    if (undo) {
      (undo as HTMLButtonElement).disabled = !ws && os === null && n === 0;
      undo.textContent = ws || os !== null ? t('Back') : t('Undo');
    }
    const flip = this.$('#flip');
    if (flip) {
      flip.style.display = ws || os !== null ? 'none' : '';
      flip.classList.toggle('pulse', !!step?.turn);
    }
    const layers = this.$('#layers');
    if (layers) {
      layers.style.display = ws || os !== null ? 'none' : '';
      layers.textContent = this.flap ? t('Fold: top flap') : t('Fold: all layers');
      layers.classList.toggle('on', this.flap);
    }
    this.fitView();
  }

  // ------------------------------------------------------------ wings (planes only)

  private wingPose(half: number, wings: number): WingPose {
    return { keel: this.finish.keel, dihedral: Math.max(6, this.finish.dihedral), half, wings, topLayer: this.sheet.top };
  }

  private nextFromFold(): void {
    if (this.desk.animating) return;
    if (this.kind !== 'plane') {
      const open = this.guidedDone ? this.recipe?.open : undefined;
      if (open?.length && (this.openStage === null || this.openStage < open.length - 1)) return this.showOpen(this.openStage === null ? 0 : this.openStage + 1);
      return this.goPrep();
    }
    if (this.wingStage === null) return this.enterWings();
    if (this.wingStage === 'crease') return this.foldHalf();
    if (this.wingStage === 'half') return this.foldWings();
    this.goPrep();
  }

  /** boats: one picture of opening the flat folds up; the last one shows the boat itself */
  private showOpen(i: number | null): void {
    const open = this.recipe?.open ?? [];
    this.openStage = i;
    this.desk.showHint(null);
    const hs = this.recipe?.hull;
    if (i !== null && i === open.length - 1 && hs) {
      const W = SHEET_W;
      this.desk.showModel(hullMesh(hs.shape, hs.len * W, hs.beam * W, hs.depth * W, this.mat), 1 / W);
      this.sfx.chime(true);
    } else {
      this.desk.showModel(null);
      this.desk.showSheet(this.sheet.facets);
      this.sfx.crinkle();
    }
    this.refreshFold(false);
  }

  private enterWings(): void {
    if (this.sheet.bounds().maxX < 0.02 || this.sheet.bounds().minX > -0.02) {
      this.toast(t('Your folds already sit on one side of the middle, so it is ready as it is.'));
      return this.goPrep();
    }
    this.wingStage = 'crease';
    this.desk.showHint(null);
    this.desk.showSheet(this.sheet.facets);
    this.desk.showCreases(this.finish.keel, this.sheet.facets);
    this.refreshFold(false);
    this.sfx.crinkle();
  }

  private foldHalf(): void {
    this.wingStage = 'half';
    this.desk.showCreases(null);
    this.desk.showWings(this.sheet.facets, this.wingPose(0, 0));
    this.desk.animateWings(this.wingPose(1, 0), () => this.refreshFold(false));
    this.sfx.fold();
    this.refreshFold(false);
  }

  private foldWings(): void {
    this.wingStage = 'wings';
    this.desk.animateWings(this.wingPose(1, 1), () => {
      this.refreshFold(false);
      this.sfx.chime(true);
    });
    this.sfx.fold();
    this.refreshFold(false);
  }

  /** one wing step back */
  private wingBack(): void {
    if (this.wingStage === 'wings') {
      this.wingStage = 'half';
      this.desk.animateWings(this.wingPose(1, 0), () => this.refreshFold(false));
    } else if (this.wingStage === 'half') {
      this.wingStage = 'crease';
      this.desk.animateWings(this.wingPose(0, 0), () => {
        this.desk.showWings(null);
        this.desk.showSheet(this.sheet.facets);
        this.desk.showCreases(this.finish.keel, this.sheet.facets);
        this.refreshFold(false);
      });
    } else {
      this.wingStage = null;
      this.desk.showCreases(null);
      this.refreshFold();
      return;
    }
    this.sfx.crinkle();
    this.refreshFold(false);
  }

  private foldTool(what: 'undo' | 'flip' | 'reset' | 'showme'): void {
    if (this.desk.animating) return;
    if (this.wingStage) {
      if (what === 'undo') return this.wingBack();
      if (what === 'reset') {
        this.wingStage = null;
        this.desk.showWings(null);
        this.desk.showCreases(null);
      } else return;
    }
    if (this.openStage !== null) {
      if (what === 'undo') return this.showOpen(this.openStage > 0 ? this.openStage - 1 : null);
      if (what !== 'reset') return;
      this.openStage = null;
      this.desk.showModel(null);
    }
    if (what === 'undo') {
      this.sheet.undo();
      if (this.offGuideAt >= 0 && this.sheet.steps <= this.offGuideAt) this.offGuideAt = -1;
      this.sfx.crinkle();
    } else if (what === 'reset') {
      this.sheet.reset();
      this.offGuideAt = -1;
      this.sfx.crinkle();
    } else if (what === 'flip') {
      if (this.recipe && this.offGuideAt < 0 && !this.guideStep?.turn) {
        this.offGuideAt = this.sheet.steps;
        this.toast(t('That turn is off the guide. Undo to get back on it, or keep going freestyle.'), 3800);
      }
      this.sheet.flip();
      this.sfx.fold();
    } else if (what === 'showme') {
      const step = this.guideStep;
      if (step?.turn) return this.foldTool('flip');
      if (step) this.doFold(step.a, step.b);
      return;
    }
    this.refreshFold();
  }

  private applyPaper(id: string): boolean {
    const p = PAPERS.find((x) => x.id === id);
    if (!p) return false;
    if (p.id === this.paper.id) return true;
    this.paper = p;
    updateSettings({ paper: id });
    this.mat.dispose();
    this.mat = paperMaterial(p);
    this.desk.setMaterial(this.mat);
    return true;
  }

  private setPaper(id: string): void {
    if (!this.applyPaper(id)) return;
    for (const c of this.ui.querySelectorAll('.chip')) c.classList.toggle('on', (c as HTMLElement).dataset.arg === id);
    if (this.wingStage === 'half' || this.wingStage === 'wings') this.desk.showWings(this.sheet.facets, this.wingPose(1, this.wingStage === 'wings' ? 1 : 0));
    this.refreshFold();
  }

  private doFold(a: V2, b: V2): void {
    const before = this.sheet.steps;
    const step = this.guideStep;
    const onGuide = !!step && ((a === step.a && b === step.b) || matchesStep(step, a, b));
    const res = this.sheet.fold(a, b, this.foldMode(onGuide));
    if (!res) {
      this.refreshFold();
      return;
    }
    if (step && !onGuide) {
      this.offGuideAt = before;
      this.toast(t('That fold is off the guide. Undo to get back on it, or keep going freestyle.'), 3800);
    }
    this.sfx.fold();
    this.desk.animateFold(this.sheet.facets, res, () => {
      this.refreshFold();
      if (this.guidedDone) {
        this.sfx.chime(true);
        this.toast(this.kind === 'plane' ? t('Flat folds done! Tap "Make the wings" to fold it in half.') : this.recipe?.open ? t('Flat folds done! Tap "Open it up".') : t('Paper boat ready!'));
      }
    });
    this.refreshFold(false);
    this.desk.showHint(null);
  }

  /** the guide's folds always take every layer, like the recipe */
  private foldMode(onGuide: boolean): FoldMode {
    if (onGuide) return this.guideStep?.mode ?? 'all';
    return this.flap ? 'flap' : 'all';
  }

  private outlines(): V2[][] {
    return this.sheet.facets.map((f) => current(f));
  }

  private snapPoints(): V2[] {
    return cornerPoints(this.outlines());
  }

  private snap(p: V2, r: number, extra: V2[] = []): V2 {
    let best: V2 | null = null,
      bd = Infinity;
    for (const q of extra) {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < r * 2 && d < bd) (best = q), (bd = d);
    }
    if (best) return best;
    for (const q of this.snapPoints()) {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < r && d < bd) (best = q), (bd = d);
    }
    return best ?? p;
  }

  private ndc(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1];
  }

  private onDown(e: PointerEvent): void {
    if (this.screen !== 'fold' || this.desk.animating || this.drag || this.openStage !== null) return;
    const p = this.desk.pick(...this.ndc(e));
    if (!p) return;
    if (this.wingStage) {
      if (this.wingStage === 'crease' && Math.abs(Math.abs(p[0]) - this.finish.keel) < 0.05) {
        this.creaseDrag = e.pointerId;
        this.desk.showGrid(true);
      }
      else if (this.wingStage !== 'wings') this.wingDrag = { a: p, id: e.pointerId };
      e.preventDefault();
      return;
    }
    const step = this.guideStep;
    let a = this.snap(p, 0.06, step ? [step.a] : []);
    if (a === p) {
      // no corner or edge nearby: settle on the 5% grid if that is still on the paper
      const g = gridSnap(p);
      if (this.sheet.covers(g)) a = g;
    }
    if (!this.sheet.covers(p) && a === p) return;
    this.drag = { a, b: null, id: e.pointerId };
    this.desk.showGrid(true);
    this.sfx.crinkle();
    e.preventDefault();
  }

  private onMove(e: PointerEvent): void {
    if (this.creaseDrag !== null && e.pointerId === this.creaseDrag) {
      const p = this.desk.pick(...this.ndc(e));
      if (!p) return;
      const k = snapKeel(Math.abs(p[0]), this.recipe?.finish?.keel ?? null);
      if (k !== this.finish.keel) {
        this.finish = { ...this.finish, keel: clampKeel(k) };
        this.desk.showCreases(this.finish.keel, this.sheet.facets);
        this.refreshFold(false);
      }
      return;
    }
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const p = this.desk.pick(...this.ndc(e));
    if (!p) return;
    const step = this.guideStep;
    // the guide's target first, then edge-to-edge folds, corners, edges and creases, then the 5% grid
    const target = step && matchesStep(step, this.drag.a, p) && Math.hypot(step.b[0] - p[0], step.b[1] - p[1]) < 0.07 ? step.b : null;
    const b = target ?? dropSnap(p, this.drag.a, this.outlines());
    const a = this.drag.a;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.03) {
      this.drag.b = null;
      this.desk.showGhost(null, null);
      return;
    }
    const exact = step && matchesStep(step, a, b);
    const fa = exact ? step.a : a,
      fb = exact ? step.b : b;
    const pv = this.sheet.preview(fa, fb, this.foldMode(!!exact));
    this.drag.b = b;
    if (!pv || pv.result.moved === 0) this.desk.showGhost(null, null);
    else this.desk.showGhost(pv.facets, pv.result, fa, fb);
  }

  private onUp(e: PointerEvent): void {
    if (this.creaseDrag !== null && e.pointerId === this.creaseDrag) {
      this.creaseDrag = null;
      this.desk.showGrid(false);
      this.sfx.click();
      return;
    }
    if (this.wingDrag && e.pointerId === this.wingDrag.id) {
      const a = this.wingDrag.a;
      this.wingDrag = null;
      const b = this.desk.pick(...this.ndc(e));
      if (!b || this.desk.animating) return;
      if (this.wingStage === 'crease' && isHalfDrag(a, b)) this.foldHalf();
      else if (this.wingStage === 'half' && isWingDrag(a, b)) this.foldWings();
      else if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.05)
        this.toast(this.wingStage === 'crease' ? t('Drag from one side right across the middle to fold it in half.') : t('Drag from the middle outwards to fold the wings down.'));
      return;
    }
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const { a, b } = this.drag;
    this.drag = null;
    this.desk.showGrid(false);
    this.desk.showGhost(null, null);
    if (!b) return;
    const step = this.guideStep;
    if (step && matchesStep(step, a, b)) this.doFold(step.a, step.b);
    else this.doFold(a, b);
  }

  private cancelDrag(): void {
    this.drag = null;
    this.creaseDrag = null;
    this.wingDrag = null;
    this.desk.showGrid(false);
    this.desk.showGhost(null, null);
    this.charging = null;
  }

  // ------------------------------------------------------------ craft in the city

  private clearCraft(): void {
    if (this.craft) {
      this.scene.remove(this.craft);
      this.craft.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.craft = null;
    }
    this.clearDebris();
    this.shadow.visible = false;
    this.trailPts = [];
    this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  }

  private clearDebris(): void {
    for (const d of this.debris) this.scene.remove(d.obj);
    this.debris = [];
  }

  /** the motor setup for the kind of craft on the desk */
  private get powerSetup(): PowerSetup {
    return clean(this.kind === 'plane' ? settings.planePower : settings.boatPower);
  }

  private setPower(key: string, value: string): void {
    const cur = this.powerSetup as unknown as Record<string, unknown>;
    const v = key === 'place' ? value : Number(value);
    const next = clean({ ...cur, [key]: v } as Partial<PowerSetup>);
    updateSettings(this.kind === 'plane' ? { planePower: next } : { boatPower: next });
    if (this.kind === 'plane') {
      this.rebuildPlane();
      this.placeOnRoof();
    } else {
      this.rebuildBoat();
      this.placeOnCanal();
    }
    this.renderPrep();
  }

  /** draw the motor parts on the craft */
  private addParts(parts: PowerRun['parts'], origin: [number, number, number]): void {
    if (!this.craft || !parts.length) return;
    this.craft.add(partsMesh(parts, origin, this.powerSetup.tape));
  }

  private rebuildPlane(): void {
    this.model = buildPlane(this.sheet, this.finish, this.powerSetup);
    const keepPos = this.craft?.position.clone();
    const keepQ = this.craft?.quaternion.clone();
    this.clearCraft();
    this.craft = planeMesh(this.sheet.facets, this.finish, this.model.com, this.mat);
    this.craftCom = [...this.model.com];
    this.craftDims = [this.model.nose, this.model.length, this.model.span];
    this.addParts(this.model.parts, this.model.com);
    if (keepPos) this.craft.position.copy(keepPos);
    if (keepQ) this.craft.quaternion.copy(keepQ);
    this.scene.add(this.craft);
  }

  private rebuildBoat(): void {
    this.boat = buildBoat(this.sheet, this.powerSetup);
    this.clearCraft();
    const b = this.boat;
    this.craft = new THREE.Group();
    this.craft.add(b.isBoat && b.hull !== 'raft' ? hullMesh(b.hull, b.L, b.B, b.D, this.mat) : raftMesh(this.sheet.facets, this.mat));
    this.addParts(b.parts, [0, 0, 0]);
    this.scene.add(this.craft);
  }

  private placeOnRoof(): void {
    if (!this.craft) return;
    this.craft.position.set(...this.city.throwPoint);
    this.craft.rotation.set(0, 0, 0);
  }

  private placeOnCanal(): void {
    if (!this.craft || !this.boat) return;
    const draft = this.boat.mass / (1000 * this.boat.fullness * this.boat.L * this.boat.B);
    const c = this.city.canal!,
      st = this.city.boatStart!;
    this.craft.position.set(st.x, c.level - draft + (this.boat.isBoat ? 0 : this.boat.D), st.z);
    this.craft.rotation.set(0, 0, 0);
  }

  // ------------------------------------------------------------ launch spots

  private get place(): Place {
    return this.city.place;
  }

  /** the weather as it is at the launch spot (more wind high up, thinner air) */
  private get spotEnv(): Env {
    return placeEnv(this.env, this.place);
  }

  /** results are kept per shape, weather and spot; the city keeps the old keys */
  private get envKey(): string {
    return this.place.id === DEFAULT_PLACE[this.kind] ? this.env.id : `${this.env.id}@${this.place.id}`;
  }

  private get bestKey(): string {
    const p = this.powerSetup;
    const motor = p.motors ? `+${p.motors}${p.place[0]}${p.battery}t${p.tape}` : '';
    const paper = p.paper !== 80 ? `~${p.paper}` : '';
    return `${this.shapeId}:${this.envKey}${motor}${paper}`;
  }

  private chosenPlace(): Place {
    return getPlace(this.kind === 'plane' ? settings.planePlace : settings.boatPlace, this.kind);
  }

  /** build the world for a spot (only when it changes) */
  private usePlace(p: Place): void {
    if (this.city.place.id === p.id) return;
    this.view.dispose();
    this.people.dispose();
    this.nature.dispose();
    this.city = new City(p);
    this.view = new CityView(this.city, this.scene);
    this.view.setLook(this.env.tod, this.env.rain);
    this.makeLife();
  }

  /** the crowd, its drawing and the nature props for the current place */
  private makeLife(): void {
    const p = this.city.place;
    this.crowd = new Crowd(this.city, p.seed, p.kind === 'boat' ? 30 : 34);
    this.people = new PeopleView(this.crowd, p.seed);
    this.nature = new NatureView(this.city);
    this.scene.add(this.people.group, this.nature.group);
  }

  /** show and play what the crowd says */
  private hear(shouts: Shout[]): void {
    const cam = this.cam.position;
    let voices = 0;
    for (const s of shouts) {
      const p = this.crowd.people[s.i];
      if (!p) continue;
      this.people.say(s.i, t(s.say), isRtl());
      const d = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
      const near = Math.max(0, 1 - d / 45);
      // two voices at a time is plenty; the rest still show their bubble
      if (near > 0.03 && voices < 2) {
        this.sfx.shout(s.loud, near, s.i);
        voices++;
      }
    }
  }

  private setPlace(id: string): void {
    const p = getPlace(id, this.kind);
    updateSettings(this.kind === 'plane' ? { planePlace: p.id } : { boatPlace: p.id });
    this.usePlace(p);
    if (this.kind === 'plane') this.placeOnRoof();
    else this.placeOnCanal();
    this.renderPrep();
  }

  // ------------------------------------------------------------ prep

  private goPrep(rebuild = true): void {
    if (this.desk.animating) return;
    this.sfx.motor(0);
    this.screen = 'prep';
    this.flight = this.voyage = null;
    this.camMode = 0;
    this.cam.fov = 55;
    this.cam.updateProjectionMatrix();
    this.simSpeed = 1;
    this.usePlace(this.chosenPlace());
    this.view.setLook(this.env.tod, this.env.rain);
    if (this.kind === 'plane') {
      if (rebuild || !this.model) this.rebuildPlane();
      this.placeOnRoof();
    } else {
      this.rebuildBoat();
      this.placeOnCanal();
    }
    this.sfx.rain(this.env.rain);
    this.renderPrep();
    this.pickTrack();
  }

  private dirName(d: number): string {
    const a = ((d % 360) + 360) % 360;
    return `${Math.round(a)}° ${this.dirWord(d)}`;
  }

  private dirWord(d: number): string {
    const a = ((d % 360) + 360) % 360;
    const names = [t('tailwind'), t('from the left'), t('headwind'), t('from the right')];
    return names[Math.round(a / 90) % 4];
  }

  private renderPrep(): void {
    // a tap on an option redraws the panel: keep it scrolled where it was, and the lab open if it was
    const oldPanel = this.$('.prep-screen .prep');
    const keepScroll = oldPanel ? oldPanel.scrollTop : 0;
    const labOpen = !!this.$('.prep-screen .lab.open');
    this.drawPrep();
    const panel = this.$('.prep');
    if (labOpen) this.$('.lab')?.classList.add('open');
    if (panel && keepScroll) {
      panel.scrollTop = keepScroll;
      // once more after layout settles (fonts, the 3D view resizing)
      requestAnimationFrame(() => (panel.scrollTop = keepScroll));
    }
  }

  private drawPrep(): void {
    const plane = this.kind === 'plane';
    const f = this.finish;
    const envCards = ENVS.map(
      (e) => `<button class="envc ${e.id === this.env.id ? 'on' : ''} tod-${e.tod}" data-act="env" data-arg="${e.id}"><b>${esc(t(e.name))}</b><small>${esc(t(e.desc))}</small></button>`,
    ).join('');
    const placeCards = placesFor(this.kind)
      .map(
        (p) =>
          `<button class="envc place ${p.id === this.place.id ? 'on' : ''}" data-act="place" data-arg="${p.id}"><b>${esc(t(p.name))}</b><i>${esc(t(p.where))}${plane ? ` · ${t('{n} m up', { n: p.deck })}` : ''}</i><small>${esc(t(p.desc))}</small></button>`,
      )
      .join('');
    const sl = (k: string, label: string, min: number, max: number, step: number, v: number, shown: string) =>
      `<label class="sl"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-in="${k}"><output>${shown}</output></label>`;
    const tune = plane
      ? `<div class="tune"><h3>${t('Finishing touches')}</h3>
          ${sl('keel', t('Keel depth'), 0.04, 0.22, 0.01, f.keel, fmtCm(f.keel))}
          ${sl('dihedral', t('Wing angle'), -10, 30, 1, f.dihedral, `${f.dihedral}°`)}
          ${sl('tail', t('Tail bend'), -10, 25, 1, f.tail, `${f.tail}°`)}
          ${this.recipe?.finish && this.guidedDone ? `<button class="btn tiny ghost" data-act="recommend">${t('Use the recommended touches')}</button>` : ''}
        </div>`
      : '';
    const pw = this.powerSetup;
    const seg = (key: string, label: string, opts: [string | number, string][], cur: string | number) =>
      `<div class="sl"><span>${label}</span><div class="seg">${opts.map(([v, txt]) => `<button class="btn tiny ${String(v) === String(cur) ? 'on' : ''}" data-act="pw" data-arg="${key}:${v}">${txt}</button>`).join('')}</div></div>`;
    const countName = [t('No motor'), t('1 motor'), t('2 motors')];
    const placeName = plane ? { front: t('Nose'), middle: t('Middle'), back: t('Tail') } : { front: t('Bow'), middle: t('Middle'), back: t('Stern') };
    const paperName = { 60: t('Light 60 g'), 80: t('Printer 80 g'), 160: t('Card 160 g') };
    const motorBox = `<div class="tune motor-kit"><h3>${t('Motor (optional)')}</h3>
        ${seg('motors', t('Motors'), MOTOR_COUNTS.map((n) => [n, countName[n]]), pw.motors)}
        ${
          pw.motors
            ? seg('place', t('Where'), MOTOR_PLACES.map((m) => [m, placeName[m]]), pw.place) +
              seg('battery', t('Battery'), BATTERY_SIZES.map((b) => [b, t('{n} mAh', { n: b })]), pw.battery) +
              seg('tape', t('Tape'), TAPE_STRIPS.map((n) => [n, n === 1 ? t('1 strip') : t('{n} strips', { n })]), pw.tape)
            : ''
        }
        ${seg('paper', t('Paper'), PAPER_GSMS.map((g) => [g, paperName[g]]), pw.paper)}
      </div>`;
    const e = this.env;
    const lab = `<div class="lab"><button class="lab-head" data-act="lab-toggle">${t('Weather lab ▾')}</button><div class="lab-body">
        ${sl('wind', t('Wind'), 0, 9, 0.1, e.wind, t('{n} m/s', { n: e.wind.toFixed(1) }))}
        ${sl('windDir', t('Wind blows'), 0, 359, 1, e.windDir, this.dirName(e.windDir))}
        ${sl('gusts', t('Gusts'), 0, 1, 0.05, e.gusts, `${Math.round(e.gusts * 100)}%`)}
        ${plane ? `<div class="sl"><span>${t('Gravity')}</span><div class="seg">${GRAVITY_PRESETS.map((g) => `<button class="btn tiny ${Math.abs(g.g - e.gravity) < 0.01 ? 'on' : ''}" data-act="gravity" data-arg="${g.id}">${t(g.name)}</button>`).join('')}</div></div>` : ''}
        ${!plane ? sl('current', t('Canal current'), 0, 1.2, 0.05, e.current, t('{n} m/s', { n: e.current.toFixed(2) })) : ''}
        ${!plane ? sl('rain', t('Rain'), 0, 1, 0.05, e.rain, `${Math.round(e.rain * 100)}%`) : ''}
      </div></div>`;
    this.render(
      `<div class="prep-top"><button class="btn ghost small" data-act="refold">${t('‹ Fold again')}</button><button class="btn ghost small" data-act="save">${t('Save')}</button><button class="btn ghost small" data-act="home">${t('Home')}</button></div>
      <div class="prep panel">
        <h2>${esc(this.shapeName)}</h2>
        <ul class="notes" id="notes"></ul>
        ${tune}
        ${motorBox}
        <h3>${plane ? t('Throw from') : t('Set it down on')}</h3>
        <div class="envs places">${placeCards}</div>
        <h3>${t('Weather')}</h3>
        <div class="envs">${envCards}</div>
        ${lab}
        <button class="btn primary big" data-act="go-aim">${plane ? t('Go to the edge ›') : t('Down to the water ›')}</button>
      </div>`,
      'prep-screen',
    );
    this.renderNotes();
  }

  private renderNotes(): void {
    const ul = this.$('#notes');
    if (!ul) return;
    let items: { tone: string; text: string }[] = [];
    if (this.kind === 'plane' && this.model) {
      const m = this.model;
      items = planeNotes(m).map((n) => ({ tone: n.tone, text: t(n.text) }));
      items.unshift({ tone: 'info', text: t('Wingspan {span} cm, wing area {area} cm²', { span: (m.span * 100).toFixed(1), area: Math.round(m.wingArea * 1e4) }) });
    } else if (this.boat) {
      const b = this.boat;
      const pct = Math.round(b.quality * 100);
      if (b.isBoat) {
        const name = t(getRecipe(b.recipeId ?? 'boat')?.name ?? 'Paper Boat');
        items.push({ tone: pct > 85 ? 'good' : 'warn', text: pct > 85 ? t('Folded as a {name} ({pct}% neat). Tight folds leak slowly.', { name, pct }) : t('Folded as a {name} ({pct}% neat). Loose folds let water seep in sooner.', { name, pct }) });
        items.push({ tone: 'info', text: t('Hull {l} cm long, {b} cm wide, {d} cm deep', { l: (b.L * 100).toFixed(1), b: (b.B * 100).toFixed(1), d: (b.D * 100).toFixed(1) }) });
        const how: Record<string, string> = {
          classic: t('The sail in the middle catches the wind and helps it along.'),
          sampan: t('Covered ends keep spray out. Long and narrow, it rolls more in waves.'),
          punt: t('Wide and flat: very hard to tip, but slow, and the pinched corners leak.'),
          duck: t('Short and wide, so it sits steady, but the neck catches the wind and pushes it off course.'),
        };
        if (how[b.hull]) items.push({ tone: 'info', text: how[b.hull] });
      } else {
        items.push({ tone: 'bad', text: t('This is not a boat shape, so it floats like a flat raft: low sides, water gets on fast.') });
        items.push({ tone: 'info', text: t('For a real hull, follow the Paper Boat folds.') });
      }
      if (Math.abs(b.offset) > 0.004) items.push({ tone: 'warn', text: t('Heavier on one side, it will list.') });
    }
    items.push(...this.powerNotes());
    ul.innerHTML = items.map((i) => `<li class="${i.tone}">${esc(i.text)}</li>`).join('');
  }

  /** what the motor kit and the paper do to the craft, in plain words */
  private powerNotes(): { tone: string; text: string }[] {
    const p = this.powerSetup;
    const plane = this.kind === 'plane';
    const mass = plane ? this.model?.mass : this.boat?.mass;
    const parts = (plane ? this.model?.parts : this.boat?.parts) ?? [];
    if (!mass) return [];
    const out: { tone: string; text: string }[] = [];
    const g = (kg: number) => (kg * 1000).toFixed(1);
    if (p.paper !== 80) out.push({ tone: 'info', text: p.paper < 80 ? t('Light paper: the sheet weighs {w} g, but it soaks and tears sooner.', { w: g(paperMass(p.paper)) }) : t('Card: the sheet weighs {w} g. Stiff and slow to soak, but heavy.', { w: g(paperMass(p.paper)) }) });
    if (!p.motors) return out;
    out.push({ tone: 'info', text: t('The motor kit adds {a} g, so it weighs {w} g in all.', { a: g(addedMass(p)), w: g(mass) }) });
    const push = staticThrust(p);
    const ratio = push / (mass * 9.81);
    out.push({
      tone: plane ? (ratio > 0.45 ? 'good' : ratio > 0.25 ? 'warn' : 'bad') : 'good',
      text: plane
        ? ratio > 0.45
          ? t('Push {t} g against {w} g of weight: enough to climb.', { t: g(push / 9.81), w: g(mass) })
          : ratio > 0.25
            ? t('Push {t} g against {w} g of weight: it can hold its height, not climb.', { t: g(push / 9.81), w: g(mass) })
            : t('Push {t} g against {w} g of weight: too heavy, it only slows the fall.', { t: g(push / 9.81), w: g(mass) })
        : t('Push {t} g: it will chug along the canal.', { t: g(push / 9.81) }),
    });
    out.push({ tone: 'info', text: t('The battery runs the motors for about {v}.', { v: fmtTime(runTime(p)) }) });
    // will the tape hold? a typical knock in flight or on the water is about 2 g
    parts.forEach((pt, i) => {
      const hold = grip(p.tape, pt.layers, p.paper);
      const load = PART.shake + (pt.kind === 'motor' ? thrust(1, 0) * 0.6 : 0) + pt.mass * 20;
      const r = hold / load;
      const name = this.partName(i, parts);
      if (r < 1.2) out.push({ tone: 'bad', text: t('The tape on the {part} is too weak. It will shake loose fast.', { part: name }) });
      else if (r < 2.5) out.push({ tone: 'warn', text: t('The tape on the {part} may work loose on a long run.', { part: name }) });
      else out.push({ tone: 'good', text: t('The tape holds the {part} firmly.', { part: name }) });
    });
    return out;
  }

  private partName(i: number, parts: PowerRun['parts']): string {
    const pt = parts[i];
    if (pt.kind === 'battery') return t('battery');
    if (parts.filter((q) => q.kind === 'motor').length > 1) return pt.at[0] > 0 ? t('left motor') : t('right motor');
    return t('motor');
  }

  private setEnv(id: string): void {
    const e = ENVS.find((x) => x.id === id);
    if (!e) return;
    this.env = { ...e };
    this.view.setLook(e.tod, e.rain);
    this.sfx.rain(e.rain);
    this.pickTrack();
    this.renderPrep();
  }

  private labChange(p: Partial<Env>): void {
    const base = ENVS.find((x) => x.id === this.env.id);
    this.env = { ...this.env, ...p, id: 'lab', name: 'Your lab' };
    if (base) this.env.desc = 'Changed in the weather lab.';
    for (const c of this.ui.querySelectorAll('.envc')) c.classList.remove('on');
    if ('gravity' in p) for (const b of this.ui.querySelectorAll('[data-act=gravity]')) b.classList.toggle('on', GRAVITY_PRESETS.find((g) => g.id === (b as HTMLElement).dataset.arg)?.g === p.gravity);
    this.view.setLook(this.env.tod, this.env.rain);
    this.sfx.rain(this.env.rain);
  }

  // ------------------------------------------------------------ aim

  private goAim(): void {
    this.sfx.motor(0);
    this.screen = 'aim';
    this.flight = this.voyage = null;
    this.charging = null;
    this.endT = 0;
    if (this.kind === 'plane') {
      if (!this.model) this.rebuildPlane();
      this.placeOnRoof();
    } else {
      this.rebuildBoat();
      this.placeOnCanal();
    }
    this.trailPts = [];
    this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    this.shadow.visible = false;
    const plane = this.kind === 'plane';
    const best = bests[this.bestKey];
    const se = this.spotEnv;
    this.render(
      `<div class="prep-top"><button class="btn ghost small" data-act="adjust">${t('‹ Back')}</button><div class="envtag">${esc(t(this.place.name))} · ${esc(t(this.env.name))} · ${t('wind {n} m/s', { n: se.wind.toFixed(1) })} ${this.dirWord(se.windDir)}${best ? ` · ${t('best {v}', { v: plane ? fmtDist(best.score) : fmtTime(best.score) })}` : ''}</div></div>
      <div class="aim">
        <label class="sl angle"><span>${plane ? t('Throw angle') : t('Push angle')}</span><input type="range" min="${plane ? -20 : -30}" max="${plane ? 30 : 30}" step="1" value="${plane ? this.aimAngle : 0}" data-in="angle"><output>${plane ? (this.aimAngle > 0 ? '+' : '') + this.aimAngle : 0}°</output></label>
        <div class="power"><div class="power-fill" id="pfill"></div></div>
        <button class="btn primary huge" id="hold">${plane ? t('Hold to throw') : t('Hold to push')}</button>
        <p class="hint">${plane ? t('Hold longer for a harder throw. Space works too. After you let go, you can only watch.') : t('Hold for a stronger push. After you let go, you can only watch.')}</p>
      </div>`,
      'aim-screen',
    );
    if (!plane) this.aimAngle = 0;
    this.pickTrack();
  }

  private onUiDown(e: PointerEvent): void {
    const el = (e.target as HTMLElement).closest('#hold');
    if (!el || this.screen !== 'aim') return;
    e.preventDefault();
    this.startCharge();
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.release();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private startCharge(): void {
    if (this.charging === null) this.charging = performance.now();
  }

  private power(): number {
    if (this.charging === null) return 0;
    const t = (performance.now() - this.charging) / 1000;
    return Math.min(1, t / 1.3);
  }

  private release(): void {
    if (this.charging === null || this.screen !== 'aim') return;
    const p = Math.max(0.08, this.power());
    this.charging = null;
    this.launch(p);
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (e.code === 'Space' && this.screen === 'aim') {
      e.preventDefault();
      if (down && !e.repeat) this.startCharge();
      else if (!down) this.release();
    } else if (down && this.$('#dlg')) {
      if (e.key === 'Enter') this.dialogConfirm();
      else if (e.key === 'Escape') this.closeDialog();
    } else if (e.code === 'Escape' && down) {
      if (this.$('#settings')) this.closeSettings();
      else if (this.screen === 'fold') this.goHome();
      else if (this.screen === 'prep') this.backToFold();
      else if (this.screen === 'aim') this.goPrep(false);
    } else if (down && this.screen === 'fold' && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      this.foldTool('undo');
    }
  }

  // ------------------------------------------------------------ launch + watch

  private launch(power: number): void {
    this.screen = 'watch';
    this.endT = 0;
    this.lastHits = this.lastBumps = this.lastImpacts = 0;
    this.shownDamage = 'none';
    if (this.kind === 'plane') this.dent(NO_DAMAGE, 'none');
    this.lastWater = 0;
    this.lastPowerEv = 0;
    this.droppedParts.clear();
    this.trailPts = [];
    this.crowd.reset();
    this.cheerT = 0.35;
    const city = this.city,
      crowd = this.crowd;
    // people in the street are solid to the plane; the friends beside you are not
    const world = { ground: (x: number, z: number) => city.ground(x, z), solid: (x: number, y: number, z: number) => city.solid(x, y, z) ?? crowd.solid(x, y, z) };
    if (this.kind === 'plane') {
      const ps = this.powerSetup;
      this.flight = new Flight(
        this.model!,
        this.spotEnv,
        world,
        {
          pos: [...this.city.throwPoint],
          dir: [0, 1],
          speed: 4 + power * 10,
          angle: this.aimAngle,
        },
        ps.motors ? (kept) => buildPlane(this.sheet, this.finish, ps, kept) : undefined,
      );
      this.flight.maxT = this.place.maxT + (ps.motors ? runTime(ps) : 0);
      this.sfx.throw(power);
    } else {
      const st = this.city.boatStart!;
      this.voyage = new Voyage(this.boat!, this.spotEnv, this.city.canal!, { x: st.x, z: st.z, speed: 0.15 + power * 1.5, angle: this.aimAngle });
      this.voyage.maxT = this.place.maxT + (this.powerSetup.motors ? runTime(this.powerSetup) : 0);
      this.sfx.splash(false);
    }
    this.render(
      `<div class="watch-top">
        <div class="readout"><span class="lbl" id="w-l1">${t('DISTANCE')}</span><b id="w-d">${fmtDist(0)}</b><small id="w-s"></small></div>
        <div class="wind" id="w-wind"><div class="arrow" id="w-arrow">➤</div><small id="w-ws"></small></div>
      </div>
      <div class="watch-bottom">
        <button class="btn small" data-act="cam" id="w-cam"></button>
        <button class="btn small" data-act="speed" id="w-speed"></button>
        <button class="btn small ghost" data-act="skip">${t('Skip to the end')}</button>
      </div>
      <div class="banner" id="w-banner"></div>`,
      'watch-screen',
    );
    this.updateWatchButtons();
  }

  private updateWatchButtons(): void {
    const names = (this.kind === 'plane' ? ['Chase camera', 'Side camera', 'Tower camera', 'Wide camera behind', 'Friends camera'] : ['Follow camera', 'Side camera', 'Bridge camera', 'Wide camera behind', 'Friends camera']).map((n) => t(n));
    const c = this.$('#w-cam'),
      s = this.$('#w-speed');
    if (c) c.textContent = names[this.camMode];
    if (s) s.textContent = this.simSpeed === 0.5 ? t('Slow motion') : t('Speed ×{n}', { n: this.simSpeed });
  }

  private skip(): void {
    if (this.flight) {
      for (let i = 0; i < this.flight.maxT * 2 + 20 && this.flight.outcome === 'flying'; i++) this.flight.advance(0.5);
    } else if (this.voyage) {
      for (let i = 0; i < this.voyage.maxT * 2 + 20 && this.voyage.outcome === 'floating'; i++) this.voyage.advance(0.5);
    }
    this.endT = 99;
  }

  private outcomeText(): { head: string; sub: string; good: boolean } {
    if (this.flight) {
      const f = this.flight;
      const walls = f.hits;
      const hit = [
        walls <= 0 ? '' : walls === 1 ? t('It bumped into a building on the way.') : t('It bumped into buildings {n} times on the way.', { n: walls }),
        f.people > 0 ? t('It bumped into someone on the way.') : '',
      ]
        .filter(Boolean)
        .join(' ');
      const sub = (s: string) => (hit ? `${s} ${hit}` : s);
      switch (f.outcome) {
        case 'roof': {
          const box = this.city.boxUnder(f.pos[0], f.pos[1], f.pos[2]);
          if (box && (box.kind === 'tower' || box.kind === 'landmark') && this.place.landmark !== 'block')
            return { head: t('Landed on {name}', { name: t(this.place.name) }), sub: sub(t('It came down on a ledge of the tower itself.')), good: false };
          return { head: t('Landed on a roof'), sub: sub(t('It settled on top of a building.')), good: f.dist > 40 };
        }
        case 'water':
          return { head: t('Splash! Into {water}', { water: t(this.place.waterName) }), sub: sub(t('It glided all the way to the water.')), good: true };
        case 'timeout':
          return { head: t('Still flying'), sub: t('It was still in the air after {v}. Gone with the wind!', { v: fmtTime(f.maxT) }), good: true };
        default: {
          const g = this.city.ground(f.pos[0], f.pos[2]);
          const street = this.place.avenueFrom < 1500 && Math.abs(f.pos[0]) < 20 && f.pos[2] > this.place.avenueFrom;
          const head = f.dist > 60 ? t('What a flight!') : f.dist > 25 ? (street ? t('Touched down on the avenue') : t('Touched down')) : t('Down it went');
          return { head, sub: sub(g.lawn ? t('It landed on the grass.') : t('It landed on the street.')), good: f.dist > 40 };
        }
      }
    }
    const v = this.voyage!;
    const bumps = !v.bumps ? '' : v.bumps === 1 ? t('It bumped the wall once.') : t('It bumped the wall {n} times.', { n: v.bumps });
    const sub = (s: string) => (bumps ? `${s} ${bumps}` : s);
    switch (v.outcome) {
      case 'harbour': {
        const a = this.place.arrive ?? { head: 'Made it to the harbour!', sub: 'It floated the whole length of the canal.' };
        return { head: t(a.head), sub: t(a.sub), good: true };
      }
      case 'timeout':
        return { head: t('Still afloat'), sub: t('Over six minutes on the water and still going.'), good: true };
      case 'capsized':
        return { head: t('Tipped over'), sub: sub(t('A wave or a gust rolled it over and it filled up.')), good: v.t > 90 };
      default:
        return { head: t('Sank'), sub: sub(t('The paper soaked through and it slowly went under.')), good: v.t > 90 };
    }
  }

  /** bend the plane mesh to match the damage */
  private dent(d: Damage, level: DamageLevel): void {
    if (!this.craft || this.kind !== 'plane') return;
    const [nose, len, span] = this.craftDims;
    deformPlane(this.craft, { crumple: d.crumple, yaw: d.yaw, droop: d.droop, wings: d.wings, wrecked: level === 'wrecked' }, nose, len, span);
  }

  /** new knocks since the last frame: dent the paper and say so when it gets worse in the air */
  private noticeImpacts(f: Flight): void {
    const fresh = f.impacts.slice(this.lastImpacts);
    this.lastImpacts = f.impacts.length;
    const level = f.damageLevel;
    this.dent(f.damage, level);
    const rank: DamageLevel[] = ['none', 'bent', 'crumpled', 'wrecked'];
    if (rank.indexOf(level) <= rank.indexOf(this.shownDamage)) return;
    this.shownDamage = level;
    const last = fresh.filter((i) => i.energy > 0).pop();
    if (!last) return;
    this.sfx.crinkle();
    if (last.ground) return; // the landing is told on the result screen
    if (level === 'wrecked') this.toast(t('Wrecked! The paper crumpled into a wad.'));
    else if (level === 'crumpled') this.toast(t('Crumpled the nose!'));
    else if (last.part === 'nose') this.toast(t('Bent the nose. It will curve off course.'));
    else if (last.part === 'left' || last.part === 'right') this.toast(t('Bent a wing tip. It will drift to one side.'));
    else this.toast(t('Bent the wings.'));
  }

  /** one line on the result screen about crash damage */
  private damageLine(): string {
    const f = this.flight;
    if (!f) return '';
    const hits = f.impacts.filter((i) => i.energy > 0);
    if (!hits.length) return '';
    const air = hits.filter((i) => !i.ground);
    const worst = (air.length ? air : hits).reduce((a, b) => (b.energy > a.energy ? b : a));
    const v = t('{n} km/h', { n: (worst.speed * 3.6).toFixed(0) });
    const d = f.damage;
    const cm = (d.crumple * 100).toFixed(1);
    const level = f.damageLevel;
    let text: string;
    if (!air.length) {
      if (d.crumple < 0.003) return '';
      text = t('The nose tip got blunted {cm} cm when it landed at {v}.', { cm, v });
    } else if (level === 'wrecked') text = t('It hit at {v} and crumpled into a wad of paper.', { v });
    else if (level === 'crumpled') text = t('It hit nose first at {v}: the nose crumpled {cm} cm and the plane lost its glide.', { v, cm });
    else if (worst.part === 'nose') text = t('A knock at {v} bent the nose {deg}°, so it curved off course.', { v, deg: Math.round(Math.max(Math.abs(d.yaw), d.droop) / D2R) });
    else if (worst.part === 'left' || worst.part === 'right') text = t('A knock at {v} bent a wing tip {deg}°, so it drifted to one side.', { v, deg: Math.round(Math.max(...d.wings.map(Math.abs)) / D2R) });
    else if (level === 'none') return '';
    else text = t('A flat knock at {v} bent the wings.', { v });
    return `<p class="motor-line">${esc(text)}</p>`;
  }

  /** one line on the result screen about the motor */
  private motorLine(): string {
    const pw = this.flight?.power ?? this.voyage?.power;
    if (!pw) return '';
    const ran = fmtTime(Math.min(pw.t, pw.run));
    const name = (i: number) => this.partName(i, pw.parts);
    const first = pw.events.find((e) => e.what !== 'cut');
    let text: string;
    if (!first) text = t('Motor still running when it ended ({v} on the battery).', { v: ran });
    else if (first.what === 'loose') text = t('After {v} the tape let go and the {part} fell off.', { v: ran, part: name(first.i) });
    else if (first.what === 'broken') text = t('After {v} the propeller snapped on a wall.', { v: ran });
    else if (first.what === 'wet') text = pw.parts[first.i].kind === 'battery' ? t('After {v} water reached the battery and it shorted.', { v: ran }) : t('After {v} water got into the {part} and it stopped.', { v: ran, part: name(first.i) });
    else text = t('The motor ran for {v} until the battery was flat.', { v: ran });
    return `<p class="motor-line">${esc(text)}</p>`;
  }

  private goResult(): void {
    this.screen = 'result';
    this.sfx.wind(0);
    this.sfx.motor(0);
    this.cam.fov = 55;
    this.cam.updateProjectionMatrix();
    const plane = this.kind === 'plane';
    const o = this.outcomeText();
    const dist = plane ? this.flight!.dist : this.voyage!.dist;
    const time = plane ? this.flight!.t : this.voyage!.t;
    const score = plane ? dist : time;
    const key = this.bestKey;
    const prev = bests[key]?.score;
    const isBest = recordBest(key, score, dist, time);
    this.lastResult = { score, env: this.envKey };
    const design = this.currentDesign;
    if (design && !this.changedFrom(design)) this.garage.recordResult(design.id, score, this.envKey);
    this.sfx.chime(o.good || isBest);
    const notes = plane && this.model ? planeNotes(this.model).filter((n) => n.tone !== 'good') : [];
    this.render(
      `<div class="result panel">
        <div class="res-kicker">${esc(this.shapeName)} · ${esc(t(this.place.name))} · ${esc(t(this.env.name))}</div>
        <div class="res-big">${plane ? fmtDist(dist) : fmtTime(time)}</div>
        <div class="res-sub">${plane ? t('in the air for {v}', { v: fmtTime(time) }) : t('afloat, drifted {v}', { v: fmtDist(dist) })}</div>
        <h2>${esc(o.head)}</h2>
        <p>${esc(o.sub)}</p>
        ${this.damageLine()}
        ${this.motorLine()}
        ${isBest ? `<div class="newbest">${prev !== undefined ? t('New best (was {v})!', { v: plane ? fmtDist(prev) : fmtTime(prev) }) : t('New best!')}</div>` : prev !== undefined ? `<div class="oldbest">${t('Best here: {v}', { v: plane ? fmtDist(prev) : fmtTime(prev) })}</div>` : ''}
        ${notes.length ? `<ul class="notes">${notes.map((n) => `<li class="${n.tone}">${esc(t(n.text))}</li>`).join('')}</ul>` : ''}
        <div class="save-box" id="savebox">${this.saveBoxHtml()}</div>
        <div class="btn-col">
          <button class="btn primary" data-act="again">${plane ? t('Throw it again') : t('Launch it again')}</button>
          <button class="btn" data-act="adjust">${plane ? t('Adjust and change weather') : t('Change the weather')}</button>
          <button class="btn" data-act="refold">${t('Fold again')}</button>
          <button class="btn ghost" data-act="home">${t('Home')}</button>
        </div>
      </div>`,
      'result-screen',
    );
  }

  // ------------------------------------------------------------ frame

  private frame(): void {
    const dt = Math.min(0.05, this.clock.getDelta());
    if (this.screen === 'fold') {
      this.desk.update(dt);
      this.renderer.render(this.desk.scene, this.desk.camera);
      return;
    }
    const cam = this.cam;
    if (this.screen === 'home' || this.screen === 'garage') {
      this.orbit += dt * 0.05;
      const f = this.city.focus;
      cam.position.set(f.x + Math.sin(this.orbit) * f.r, f.y, f.z + Math.cos(this.orbit) * f.r);
      cam.lookAt(f.x, f.look, f.z + 80);
    } else if (this.screen === 'prep') {
      this.orbit += dt * 0.35;
      if (this.kind === 'plane') {
        const c = this.craft!.position;
        cam.position.set(c.x + Math.sin(this.orbit) * 0.75, c.y + 0.32, c.z + Math.cos(this.orbit) * 0.75);
        cam.lookAt(c.x, c.y - 0.02, c.z);
      } else {
        this.bob(dt);
        const c = this.craft!.position;
        cam.position.set(c.x + Math.sin(this.orbit * 0.6) * 0.9, c.y + 0.45, c.z + Math.cos(this.orbit * 0.6) * 0.9);
        cam.lookAt(c.x, c.y + 0.03, c.z);
      }
    } else if (this.screen === 'aim') {
      const c = this.craft!.position;
      const pw = this.power();
      const pf = this.$('#pfill');
      if (pf) pf.style.width = `${pw * 100}%`;
      if (this.charging !== null && Math.random() < 0.3) this.sfx.charge(pw);
      if (this.kind === 'plane') {
        this.craft!.rotation.set((-this.aimAngle * Math.PI) / 180, 0, 0);
        this.craft!.position.z = this.city.throwPoint[2] - pw * 0.25; // drawn back as you wind up
        cam.position.set(c.x + 0.18, c.y + 0.22, this.city.throwPoint[2] - 0.95);
        const ta = Math.tan((this.aimAngle * Math.PI) / 180);
        // portrait: look nearer, so the plane stays in view above the throw button
        if (cam.aspect < 1) cam.lookAt(c.x, c.y + ta * 0.8 - 0.05, c.z + 1.6);
        else cam.lookAt(c.x, c.y + ta * 3, c.z + 6);
      } else {
        this.bob(dt);
        this.craft!.rotation.y = (-this.aimAngle * Math.PI) / 180;
        cam.position.set(c.x + 0.25, c.y + 0.55, c.z - 1.1);
        if (cam.aspect < 1) cam.lookAt(c.x - Math.sin((this.aimAngle * Math.PI) / 180) * 0.8, c.y, c.z + 1.2);
        else cam.lookAt(c.x - Math.sin((this.aimAngle * Math.PI) / 180) * 2, c.y, c.z + 3);
      }
    } else if (this.screen === 'watch' || this.screen === 'result') {
      if (this.flight) this.watchPlane(dt);
      else if (this.voyage) this.watchBoat(dt);
    }
    this.liveCrowd(dt);
    this.people.update(dt, cam.position);
    this.nature.sync(this.scene.fog as THREE.Fog | null, this.env.tod === 'night');
    this.view.update(dt, cam.position);
    this.renderer.render(this.scene, cam);
  }

  /** move the crowd and let it react to the plane or boat in the air or on the water */
  private liveCrowd(dt: number): void {
    const f = this.flight,
      v = this.voyage;
    const watching = this.screen === 'watch' || this.screen === 'result';
    if (watching && this.cheerT > 0) {
      this.cheerT -= dt;
      if (this.cheerT <= 0) this.hear(this.crowd.launch());
    }
    let craft: Parameters<Crowd['update']>[1] = null;
    if (watching && f) craft = { kind: 'plane', pos: [f.pos[0], f.pos[1], f.pos[2]], live: f.outcome === 'flying' };
    else if (watching && v) craft = { kind: 'boat', pos: [v.x, this.city.canal!.level, v.z], live: v.outcome === 'floating' };
    this.hear(this.crowd.update(dt * (watching ? Math.min(this.simSpeed, 4) : 1), craft));
  }

  /** the boat before launch: just rocking on the water */
  private bob(_dt: number): void {
    if (!this.craft || !this.boat) return;
    const t = performance.now() / 1000;
    this.craft.rotation.z = Math.sin(t * 2.1) * 0.05;
    this.craft.rotation.x = Math.sin(t * 1.7 + 1) * 0.03;
  }

  private addTrail(x: number, y: number, z: number): void {
    const n = this.trailPts.length;
    if (n >= 3) {
      const dx = x - this.trailPts[n - 3],
        dy = y - this.trailPts[n - 2],
        dz = z - this.trailPts[n - 1];
      if (dx * dx + dy * dy + dz * dz < 0.25) return;
    }
    this.trailPts.push(x, y, z);
    if (this.trailPts.length > 3 * 3000) this.trailPts.splice(0, 3);
    this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.trailPts, 3));
  }

  private watchPlane(dt: number): void {
    const f = this.flight!;
    const cam = this.cam;
    if (f.outcome === 'flying') f.advance(dt * this.simSpeed);
    // the plane got lighter: its balance point moved, so move the paper to match
    const nc = f.model.com;
    if (nc[0] !== this.craftCom[0] || nc[1] !== this.craftCom[1] || nc[2] !== this.craftCom[2]) {
      for (const ch of this.craft!.children) ch.position.add(new THREE.Vector3(this.craftCom[0] - nc[0], this.craftCom[1] - nc[1], this.craftCom[2] - nc[2]));
      this.craftCom = [...nc];
    }
    this.powerFx(f.power, dt, f.outcome === 'flying', (i) => {
      const d = f.drops.find((q) => q.i === i);
      return { vel: new THREE.Vector3(...(d?.vel ?? f.vel)), water: false };
    });
    const [x, y, z] = f.pos;
    const q = f.quat;
    this.craft!.position.set(x, y, z);
    this.craft!.quaternion.set(q[1], q[2], q[3], q[0]);
    this.addTrail(x, y, z);
    // shadow on the street, roof or water
    const g = this.city.ground(x, z);
    const roof = this.city.roofAt(x, z);
    const gy = Math.max(g.h, roof) + 0.05;
    const hgt = y - gy;
    this.shadow.visible = hgt < 30;
    this.shadow.position.set(x, gy, z);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - hgt / 30);
    // sounds
    const sp = f.speed();
    this.sfx.wind(f.outcome === 'flying' ? Math.min(1, sp / 14) : 0);
    if (f.hits > this.lastHits) {
      this.lastHits = f.hits;
      this.sfx.thud();
    }
    if (f.impacts.length > this.lastImpacts) this.noticeImpacts(f);
    // camera: watch only
    const vx = f.vel[0],
      vz = f.vel[2];
    const hv = Math.hypot(vx, vz);
    const ux = hv > 0.3 ? vx / hv : 0,
      uz = hv > 0.3 ? vz / hv : 1;
    const want = new THREE.Vector3();
    if (this.camMode === 0) want.set(x - ux * 1.3, y + 0.42, z - uz * 1.3);
    else if (this.camMode === 1) want.set(x + uz * 2.6, y + 0.5, z - ux * 2.6);
    else if (this.camMode === 3) this.behind(want, 0.34, 0.11);
    else if (this.camMode === 4) this.friendsView(want);
    else {
      const tp = this.city.throwPoint;
      want.set(tp[0] + 1.5, tp[1] + 1.8, tp[2] - 2.5);
    }
    want.y = Math.max(want.y, gy + 0.25);
    if (this.camMode === 2 || this.camMode === 4) cam.position.copy(want);
    else cam.position.lerp(want, 1 - Math.exp(-dt * 5));
    if (this.camMode === 3) cam.position.copy(want);
    cam.lookAt(x, y + (this.camMode === 3 ? 0.02 : 0), z);
    if (this.camMode === 4) this.friendsLook(x, y, z);
    cam.fov = this.camMode === 2 ? Math.max(8, Math.min(55, 400 / Math.max(1, Math.hypot(x - want.x, y - want.y, z - want.z)))) : this.camMode === 3 ? 88 : this.camMode === 4 ? 70 : 55;
    cam.updateProjectionMatrix();
    // HUD
    const d = this.$('#w-d'),
      s = this.$('#w-s');
    if (d) d.textContent = fmtDist(f.dist);
    if (s) s.textContent = `${fmtTime(f.t)} · ${t('{n} m up', { n: Math.max(0, hgt).toFixed(1) })} · ${t('{n} km/h', { n: (sp * 3.6).toFixed(0) })}${this.powerHud(f.power)}`;
    this.windHud(f.windAt([0, 0, 0]), ux, uz);
    // finished?
    if (f.outcome !== 'flying') {
      if (this.endT === 0) {
        if (f.outcome === 'water') this.sfx.splash(false);
        else this.sfx.land();
        this.hear(this.crowd.finish(this.outcomeText().good));
        const b = this.$('#w-banner');
        if (b) {
          b.textContent = this.outcomeText().head;
          b.classList.add('on');
        }
      }
      this.endT += dt;
      if (this.endT > 2 && this.screen === 'watch') {
        cam.fov = 55;
        cam.updateProjectionMatrix();
        this.goResult();
      }
    }
  }

  private watchBoat(dt: number): void {
    const v = this.voyage!;
    const b = this.boat!;
    const cam = this.cam;
    if (v.outcome === 'floating') v.advance(dt * this.simSpeed);
    this.powerFx(v.power, dt, v.outcome === 'floating', () => ({ vel: new THREE.Vector3(0, 0, 0), water: true }));
    let sink = 0;
    if (v.outcome !== 'floating') sink = Math.min(0.08, this.endT * 0.03);
    const draft = Math.min(b.D, v.draft);
    const y = this.city.canal!.level - draft - sink + (b.isBoat ? 0 : b.D);
    const c = this.craft!;
    c.position.set(v.x, y, v.z);
    c.rotation.order = 'YXZ';
    const extraRoll = v.outcome === 'capsized' ? Math.min(2.4, this.endT * 1.5) * Math.sign(v.roll || 1) : 0;
    c.rotation.set(v.pitch, v.heading, v.roll + extraRoll);
    const bilge = c.getObjectByName('bilge');
    if (bilge && b.isBoat) {
      const h = Math.min(b.D * 0.95, v.water / (1000 * 0.45 * b.L * b.B));
      bilge.visible = h > 0.0005;
      bilge.position.y = 0.002 + h;
    }
    this.addTrail(v.x, this.city.canal!.level + 0.01, v.z);
    // sounds
    if (v.bumps > this.lastBumps) {
      this.lastBumps = v.bumps;
      this.sfx.thud();
    }
    if (v.water - this.lastWater > Math.max(0.002, v.capacity * 0.08)) {
      this.lastWater = v.water;
      this.sfx.drip();
    }
    this.sfx.wind(Math.min(0.4, this.spotEnv.wind / 12));
    // camera
    const want = new THREE.Vector3();
    if (this.camMode === 0) want.set(v.x + 0.5, this.city.canal!.level + 0.55, v.z - 1.3);
    else if (this.camMode === 1) want.set(v.x + 1.4, this.city.canal!.level + 0.35, v.z + 0.2);
    else if (this.camMode === 3) {
      // behind the stern along the heading, level with the water (not rolling with the hull)
      const hb = v.heading;
      want.set(v.x - Math.sin(hb) * 0.36, this.city.canal!.level + 0.16, v.z - Math.cos(hb) * 0.36);
    } else if (this.camMode === 4) this.friendsView(want);
    else {
      // the nearest bridge ahead, looking down
      const bz = Math.ceil((v.z + 4) / 90) * 90;
      want.set(this.city.canal!.cx, this.city.canal!.level + 6.5, bz);
    }
    if (this.camMode === 2 || this.camMode === 4) cam.position.copy(want);
    else cam.position.lerp(want, 1 - Math.exp(-dt * 3));
    if (this.camMode === 3) cam.position.lerp(want, 1 - Math.exp(-dt * 12));
    cam.lookAt(v.x, this.city.canal!.level + 0.03, v.z + (this.camMode === 0 ? 0.3 : 0));
    if (this.camMode === 4) this.friendsLook(v.x, this.city.canal!.level, v.z);
    const fov = this.camMode === 3 ? 88 : this.camMode === 4 ? 70 : 55;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    // HUD
    const lbl = this.$('#w-l1'),
      d = this.$('#w-d'),
      s = this.$('#w-s');
    if (lbl) lbl.textContent = t('AFLOAT');
    if (d) d.textContent = fmtTime(v.t);
    const full = Math.min(100, Math.round((v.water / Math.max(1e-6, v.capacity + v.water)) * 100));
    if (s) s.textContent = t('drifted {d} · {full}% full · paper {soak}% soaked', { d: fmtDist(v.dist), full, soak: Math.round(v.soak * 100) }) + this.powerHud(v.power);
    const wv: [number, number, number] = [0, 0, 0];
    this.windHud(this.windFor(wv), 0, 1);
    if (v.outcome !== 'floating') {
      if (this.endT === 0) {
        this.sfx.splash(true);
        this.hear(this.crowd.finish(this.outcomeText().good));
        const bn = this.$('#w-banner');
        if (bn) {
          bn.textContent = this.outcomeText().head;
          bn.classList.add('on');
        }
      }
      this.endT += dt;
      if (this.endT > 2.6 && this.screen === 'watch') this.goResult();
    }
  }

  /** a wide camera behind the friends at the launch spot, so they are in the picture as they watch */
  private friendsView(out: THREE.Vector3): void {
    const fr = this.crowd.people.filter((p) => p.role === 'friend');
    if (!fr.length) {
      const tp = this.city.throwPoint;
      out.set(tp[0], tp[1] + 1, tp[2] - 4);
      return;
    }
    let x = 0,
      y = 0,
      z = 0;
    for (const p of fr) {
      x += p.x;
      y += p.y;
      z += p.z;
    }
    x /= fr.length;
    y /= fr.length;
    z /= fr.length;
    if (this.kind === 'plane') out.set(x + 0.8, y + 2.3, z - 4.2);
    else {
      // on the quay behind them, looking out over the water
      const c = this.city.canal!;
      const side = Math.sign(x - c.cx) || 1;
      out.set(x + side * 3.2, y + 3.2, z - 3.5);
    }
  }

  /** look between the friends and the craft, so both stay in frame until it is far away */
  private friendsLook(x: number, y: number, z: number): void {
    const cam = this.cam;
    const fr = this.crowd.people.filter((p) => p.role === 'friend');
    const f = fr[0];
    if (!f) return cam.lookAt(x, y, z);
    const d = Math.hypot(x - cam.position.x, z - cam.position.z);
    // close by: aim between them and the craft; far off: at the craft, with the friends low in frame
    const k = Math.min(1, Math.max(0.35, d / 40));
    cam.lookAt(f.x + (x - f.x) * k, f.y + 1.2 + (y - f.y - 1.2) * k, f.z + (z - f.z) * k);
  }

  /** a wide camera fixed behind and a little above the plane's tail, turning with it but kept upright */
  private behind(out: THREE.Vector3, back: number, up: number): void {
    const c = this.craft!;
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(c.quaternion);
    fwd.y *= 0.5;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    out.copy(c.position).addScaledVector(fwd, -back);
    out.y += up;
  }

  /** spin the propellers, drop parts that came loose, and play what happened */
  private powerFx(pw: PowerRun | null, dt: number, live: boolean, drop: (i: number) => { vel: THREE.Vector3; water: boolean }): void {
    this.stepDebris(dt);
    if (!pw || !this.craft) return;
    const kit = this.craft.getObjectByName('parts');
    const left = pw.left;
    let on = 0;
    pw.parts.forEach((pt, i) => {
      const pg = kit?.getObjectByName(`part-${i}`);
      if (!pg) return;
      if (pt.kind === 'motor') {
        const running = pw.on(i);
        if (running) on++;
        const prop = pg.getObjectByName('prop');
        const blur = pg.getObjectByName('blur');
        if (prop) {
          if (running) prop.rotation.z += dt * this.simSpeed * 60 * pt.spin * (0.4 + 0.6 * left);
          prop.visible = pw.state[i] !== 'broken' && !(running && this.simSpeed >= 1);
        }
        if (blur) blur.visible = running && this.simSpeed >= 1;
      }
      if (!pw.attached(i) && !this.droppedParts.has(i)) {
        this.droppedParts.add(i);
        const d = drop(i);
        this.scene.attach(pg);
        this.debris.push({ obj: pg, vel: d.vel, spin: (Math.random() - 0.5) * 12, water: d.water, t: 0 });
        const wires = kit?.getObjectByName('wires');
        if (wires) wires.visible = false;
      }
    });
    if (this.screen === 'watch' && live) this.sfx.motor(on ? 0.5 + 0.5 * (on / Math.max(1, pw.setup.motors)) : 0, 0.3 + 0.7 * left);
    else this.sfx.motor(0);
    // what happened since the last frame
    const said = new Set<string>();
    for (; this.lastPowerEv < pw.events.length; this.lastPowerEv++) {
      const ev = pw.events[this.lastPowerEv];
      const name = this.partName(ev.i, pw.parts);
      if (said.has(ev.what)) continue;
      said.add(ev.what);
      if (this.screen !== 'watch') continue;
      switch (ev.what) {
        case 'loose':
          this.sfx.tapeTear();
          this.toast(t('The tape let go: the {part} fell off!', { part: name }));
          break;
        case 'broken':
          this.sfx.snap();
          this.toast(t('The propeller snapped on the wall!'));
          break;
        case 'wet':
          this.sfx.fizz();
          this.toast(pw.parts[ev.i].kind === 'battery' ? t('Water reached the battery. It shorted out.') : t('Water got into the {part}. It fizzled out.', { part: name }));
          break;
        case 'cut':
          this.sfx.windDown();
          break;
        case 'empty':
          this.sfx.windDown();
          this.toast(t('The battery is flat.'));
          break;
      }
    }
  }

  /** parts that came off fall to the ground, or sink in the water */
  private stepDebris(dt: number): void {
    const h = dt * this.simSpeed;
    for (const d of this.debris) {
      d.t += h;
      const o = d.obj;
      if (d.water) {
        const lvl = this.city.canal?.level ?? 0;
        o.position.y = Math.max(lvl - 0.06, o.position.y - h * (o.position.y > lvl ? 0.3 : 0.015));
        o.rotation.x += h * d.spin * 0.05;
        if (d.t > 8) o.visible = false;
        continue;
      }
      const g = this.city.ground(o.position.x, o.position.z);
      const floor = Math.max(g.h, this.city.roofAt(o.position.x, o.position.z)) + 0.004;
      if (o.position.y <= floor) {
        o.position.y = floor;
        continue;
      }
      d.vel.multiplyScalar(Math.exp(-h * 1.2));
      d.vel.y -= 9.81 * h;
      o.position.addScaledVector(d.vel, h);
      o.rotation.x += d.spin * h;
      o.rotation.y += d.spin * 0.7 * h;
    }
  }

  /** the motor in the readout under the distance */
  private powerHud(pw: PowerRun | null): string {
    if (!pw) return '';
    if (pw.anyOn) return ` · ${t('battery {n}%', { n: Math.round(pw.left * 100) })}`;
    return ` · ${this.motorEnd(pw)}`;
  }

  /** how the motor run ended, in a few words */
  private motorEnd(pw: PowerRun): string {
    const what = new Set(pw.events.map((e) => e.what));
    if (what.has('broken')) return t('prop snapped');
    if (pw.events.some((e) => e.what === 'loose' && pw.parts[e.i].kind === 'motor')) return t('motor fell off');
    if (pw.events.some((e) => e.what === 'loose')) return t('battery fell off');
    if (what.has('wet')) return t('motor got wet');
    if (what.has('empty')) return t('battery flat');
    return t('motor off');
  }

  private windFor(out: [number, number, number]): [number, number, number] {
    // steady wind direction for the HUD (boats: the canal runs +z)
    const a = (this.env.windDir * Math.PI) / 180;
    out[0] = -Math.sin(a) * this.spotEnv.wind;
    out[2] = Math.cos(a) * this.spotEnv.wind;
    return out;
  }

  /** wind arrow relative to the direction of travel */
  private windHud(w: [number, number, number], ux: number, uz: number): void {
    const ar = this.$('#w-arrow'),
      ws = this.$('#w-ws');
    const sp = Math.hypot(w[0], w[2]);
    if (ws) ws.textContent = t('wind {n} m/s', { n: sp.toFixed(1) });
    if (!ar) return;
    // angle of the wind relative to travel; 0 = blowing the same way (arrow up)
    const fwd = w[0] * ux + w[2] * uz;
    const right = w[0] * -uz + w[2] * ux;
    const ang = Math.atan2(right, fwd);
    ar.style.transform = `rotate(${(-90 + (ang * 180) / Math.PI).toFixed(1)}deg)`;
    ar.style.opacity = sp < 0.2 ? '0.25' : '1';
  }
}
