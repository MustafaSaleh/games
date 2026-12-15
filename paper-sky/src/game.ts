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
import { getRecipe, matchesStep, RECIPES, type PlaneFinish, type Recipe, type ShapeKind } from './fold/recipes';
import { ENVS, GRAVITY_PRESETS, type Env } from './sim/env';
import { buildPlane, Flight, planeNotes, SHEET_W, type PlaneModel } from './sim/plane';
import { buildBoat, Voyage, type BoatModel } from './sim/boat';
import { BOAT_START, CANAL, City, THROW_POINT, TOWER } from './world/layout';
import { CityView } from './render/cityView';
import { boatMesh, paperMaterial, PAPERS, planeMesh, raftMesh, type PaperStyle } from './render/paperMesh';
import { Desk } from './render/desk';
import { Sfx } from './core/sfx';
import { MusicPlayer, TRACKS, type TrackId } from './core/music';
import { bests, recordBest, settings, updateSettings } from './core/settings';

type Screen = 'home' | 'fold' | 'prep' | 'aim' | 'watch' | 'result';

const FREE_PLANE: PlaneFinish = { keel: 0.12, dihedral: 8, tail: 8 };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmtDist = (m: number) => (m < 100 ? m.toFixed(1) : Math.round(m).toString()) + ' m';
const fmtTime = (s: number) => (s < 60 ? s.toFixed(1) + ' s' : `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`);

export class Game {
  private renderer: THREE.WebGLRenderer;
  private desk: Desk;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(55, 1, 0.05, 3000);
  private city = new City();
  private view: CityView;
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
  private lastWater = 0;
  private camMode = 0;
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
  private creaseDrag: number | null = null;
  private wingDrag: { a: V2; id: number } | null = null;
  private toastTimer = 0;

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
    if (this.screen !== 'home' && this.screen !== 'fold') {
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
    if (y1 - y0 < h * 0.2 || x1 - x0 < w * 0.25 || this.screen === 'home' || this.screen === 'result') {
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
        this.toast(this.flap ? 'Now a fold lifts only the flap you grab.' : 'Now a fold takes every layer under your finger.');
        return;
      case 'refold':
        return this.backToFold();
      case 'env':
        return this.setEnv(arg);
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
        this.camMode = (this.camMode + 1) % 3;
        this.updateWatchButtons();
        return;
      case 'speed': {
        const opts = this.kind === 'plane' ? [1, 2, 0.5] : [1, 4, 16];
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
        if (out) out.textContent = k === 'keel' ? `${(v * SHEET_W * 100).toFixed(1)} cm` : `${v}°`;
        this.rebuildPlane();
        this.renderNotes();
        return;
      case 'angle':
        this.aimAngle = v;
        if (out) out.textContent = `${v > 0 ? '+' : ''}${v}°`;
        return;
      case 'wind':
        if (out) out.textContent = `${v.toFixed(1)} m/s`;
        return this.labChange({ wind: v });
      case 'windDir':
        if (out) out.textContent = this.dirName(v);
        return this.labChange({ windDir: v });
      case 'gusts':
        if (out) out.textContent = `${Math.round(v * 100)}%`;
        return this.labChange({ gusts: v });
      case 'current':
        if (out) out.textContent = `${v.toFixed(2)} m/s`;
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
    this.screen = 'home';
    this.clearCraft();
    this.flight = this.voyage = null;
    this.env = { ...ENVS[0] };
    this.view.setLook('dusk', 0);
    this.sfx.rain(0);
    this.sfx.wind(0);
    const best = (id: string) => {
      const keys = Object.keys(bests).filter((k) => k.startsWith(id + ':'));
      if (!keys.length) return '';
      const b = Math.max(...keys.map((k) => bests[k].score));
      return `<span class="best">Best ${id.includes('boat') ? fmtTime(b) : fmtDist(b)}</span>`;
    };
    const card = (r: Recipe) => `
      <button class="shape" data-act="start" data-kind="${r.kind}" data-arg="${r.id}" style="--c1:${r.colors[0]};--c2:${r.colors[1]}">
        <b>${esc(r.name)}</b><small>${esc(r.blurb)}</small>${best(r.id)}
        <i>${r.steps.length} folds</i>
      </button>`;
    const planes = RECIPES.filter((r) => r.kind === 'plane');
    const boats = RECIPES.filter((r) => r.kind === 'boat');
    this.render(
      `<div class="home">
        <h1>Paper <span>Sky</span></h1>
        <p class="tag">One sheet of paper. Fold it, let go, and watch where it ends up.</p>
        <div class="cols">
          <section><h2>Fly it</h2><p class="sub">Thrown from the top of a ${TOWER.h} m tower, down the avenue.</p>
            <div class="shapes">${planes.map(card).join('')}
              <button class="shape free" data-act="start" data-kind="plane" data-arg=""><b>Freestyle plane</b><small>Fold it any way you like. Nose-heavy? Lopsided? You'll see.</small>${best('free-plane')}<i>your folds</i></button>
            </div></section>
          <section><h2>Float it</h2><p class="sub">Set down on the canal. How long before it sinks?</p>
            <div class="shapes">${boats.map(card).join('')}
              <button class="shape free" data-act="start" data-kind="boat" data-arg=""><b>Freestyle boat</b><small>Anything floats for a while. Proper hulls last longer.</small>${best('free-boat')}<i>your folds</i></button>
            </div></section>
        </div>
        <div class="home-foot"><button class="btn ghost" data-act="settings">Settings</button></div>
      </div>`,
      'menu',
    );
    this.pickTrack();
  }

  // ------------------------------------------------------------ settings

  private showSettings(): void {
    const el = document.createElement('div');
    el.className = 'modal';
    el.id = 'settings';
    const tracks = [`<option value="auto">Each screen picks</option>`, ...TRACKS.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`)];
    el.innerHTML = `<div class="panel settings">
      <h2>Settings</h2>
      <label class="row"><span>Music</span><input type="checkbox" data-in="music" ${settings.music ? 'checked' : ''}></label>
      <label class="row"><span>Music volume</span><input type="range" min="0" max="1" step="0.05" value="${settings.musicVolume}" data-in="musicVolume"></label>
      <label class="row"><span>Tune</span><select data-in="track">${tracks.join('')}</select></label>
      <label class="row"><span>Sounds</span><input type="checkbox" data-in="sfx" ${settings.sfx ? 'checked' : ''}></label>
      <label class="row"><span>Sound volume</span><input type="range" min="0" max="1" step="0.05" value="${settings.sfxVolume}" data-in="sfxVolume"></label>
      <label class="row"><span>Graphics</span><select data-in="quality"><option value="low">Fast</option><option value="medium">Balanced</option><option value="high">Sharp</option></select></label>
      <p class="note">All music and sounds are made live in your browser.</p>
      <button class="btn primary" data-act="close-settings">Done</button>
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
    this.sheet = new Sheet();
    this.finish = { ...(this.recipe?.finish ?? FREE_PLANE) };
    this.env = { ...ENVS[0] };
    this.backToFold();
    if (this.recipe) this.toast('Drag from the orange ring along the arrow, or tap "Show me".', 4000);
    else this.toast('Grab any point of the paper and drag it to where it should land.', 4000);
  }

  private backToFold(): void {
    this.screen = 'fold';
    this.wingStage = null;
    this.desk.showWings(null);
    this.desk.showCreases(null);
    this.clearCraft();
    this.flight = this.voyage = null;
    this.sfx.wind(0);
    this.sfx.rain(0);
    const papers = PAPERS.map((p) => `<button class="chip ${p.id === this.paper.id ? 'on' : ''}" data-act="paper" data-arg="${p.id}" title="${esc(p.name)}" style="--chip:${p.color}"></button>`).join('');
    this.render(
      `<div class="fold-top">
        <button class="btn ghost small" data-act="home">‹ Home</button>
        <div class="fold-title"><b id="ftitle"></b><span id="fstep"></span></div>
      </div>
      <div class="fold-bottom">
        <div class="tools">
          <button class="btn small" data-act="undo" id="undo">Undo</button>
          <button class="btn small" data-act="flip" id="flip">Turn over</button>
          <button class="btn small" data-act="reset">Start over</button>
          <button class="btn small" data-act="layers" id="layers"></button>
          <button class="btn small" data-act="showme" id="showme">Show me</button>
          <button class="btn primary" data-act="done-fold" id="donefold">Done</button>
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
    if (this.guidedDone) return this.recipe!.name;
    return this.kind === 'plane' ? 'Your plane' : 'Your boat';
  }

  private refreshFold(drawSheet = true): void {
    const step = this.guideStep;
    const ws = this.wingStage;
    if (drawSheet && !ws) {
      this.desk.showSheet(this.sheet.facets);
      this.desk.showHint(step ? step.a : null, step?.b);
    }
    const title = this.$('#ftitle'),
      st = this.$('#fstep');
    const n = this.sheet.steps;
    const plane = this.kind === 'plane';
    if (title) title.textContent = this.recipe ? this.recipe.name : plane ? 'Freestyle plane' : 'Freestyle boat';
    if (st) {
      const cm = `${(this.finish.keel * SHEET_W * 100).toFixed(1)} cm`;
      if (ws === 'crease') st.textContent = `Wings: drag an orange line to choose where the wings fold (${cm} from the middle). Then drag across to fold it in half.`;
      else if (ws === 'half') st.textContent = 'Folded in half. Now drag outwards to fold the wings down.';
      else if (ws === 'wings') st.textContent = 'A plane! Take it to the roof.';
      else if (step) st.textContent = `Fold ${n + 1} of ${this.recipe!.steps.length}: ${step.text}`;
      else if (this.guidedDone) st.textContent = plane ? 'Flat folds done! Now fold it in half and make the wings.' : 'A hat! Open it up and take it to the canal.';
      else if (this.recipe) st.textContent = `Off the guide (${n} folds). Undo to get back on it, or carry on freestyle.`;
      else st.textContent = n ? `${n} fold${n > 1 ? 's' : ''}. Keep going, or ${plane ? 'make the wings' : 'tap Done'}.` : 'Drag a point of the paper to where it should land.';
    }
    const done = this.$('#donefold');
    if (done) {
      done.textContent = !plane ? 'To the canal ›' : ws === 'crease' ? 'Fold in half ›' : ws === 'half' ? 'Fold the wings ›' : ws === 'wings' ? 'To the roof ›' : 'Make the wings ›';
      done.classList.toggle('pulse', ws === 'wings' || (!ws && this.guidedDone));
      if (!ws && this.recipe && !this.guidedDone && this.offGuideAt < 0) done.setAttribute('disabled', '');
      else done.removeAttribute('disabled');
    }
    const show = this.$('#showme');
    if (show) show.style.display = step && !ws ? '' : 'none';
    const undo = this.$('#undo');
    if (undo) {
      (undo as HTMLButtonElement).disabled = !ws && n === 0;
      undo.textContent = ws ? 'Back' : 'Undo';
    }
    const flip = this.$('#flip');
    if (flip) flip.style.display = ws ? 'none' : '';
    const layers = this.$('#layers');
    if (layers) {
      layers.style.display = ws ? 'none' : '';
      layers.textContent = this.flap ? 'Fold: top flap' : 'Fold: all layers';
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
    if (this.kind !== 'plane') return this.goPrep();
    if (this.wingStage === null) return this.enterWings();
    if (this.wingStage === 'crease') return this.foldHalf();
    if (this.wingStage === 'half') return this.foldWings();
    this.goPrep();
  }

  private enterWings(): void {
    if (this.sheet.bounds().maxX < 0.02 || this.sheet.bounds().minX > -0.02) {
      this.toast('Your folds already sit on one side of the middle, so it is ready as it is.');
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
    if (what === 'undo') {
      this.sheet.undo();
      if (this.offGuideAt >= 0 && this.sheet.steps <= this.offGuideAt) this.offGuideAt = -1;
      this.sfx.crinkle();
    } else if (what === 'reset') {
      this.sheet.reset();
      this.offGuideAt = -1;
      this.sfx.crinkle();
    } else if (what === 'flip') {
      if (this.recipe && this.offGuideAt < 0) this.offGuideAt = this.sheet.steps;
      this.sheet.flip();
      this.sfx.fold();
    } else if (what === 'showme') {
      const step = this.guideStep;
      if (step) this.doFold(step.a, step.b);
      return;
    }
    this.refreshFold();
  }

  private setPaper(id: string): void {
    const p = PAPERS.find((x) => x.id === id);
    if (!p) return;
    this.paper = p;
    updateSettings({ paper: id });
    this.mat.dispose();
    this.mat = paperMaterial(p);
    this.desk.setMaterial(this.mat);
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
      this.toast('That fold is off the guide. Undo to get back on it, or keep going freestyle.', 3800);
    }
    this.sfx.fold();
    this.desk.animateFold(this.sheet.facets, res, () => {
      this.refreshFold();
      if (this.guidedDone) {
        this.sfx.chime(true);
        this.toast(this.kind === 'plane' ? `Flat folds done! Tap "Make the wings" to fold it in half.` : 'Paper boat ready!');
      }
    });
    this.refreshFold(false);
    this.desk.showHint(null);
  }

  /** the guide's folds always take every layer, like the recipe */
  private foldMode(onGuide: boolean): FoldMode {
    return this.flap && !onGuide ? 'flap' : 'all';
  }

  private snapPoints(): V2[] {
    const pts: V2[] = [];
    for (const f of this.sheet.facets) {
      const c = current(f);
      for (let i = 0; i < c.length; i++) {
        const n = c[(i + 1) % c.length];
        pts.push(c[i], [(c[i][0] + n[0]) / 2, (c[i][1] + n[1]) / 2]);
      }
    }
    return pts;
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
    if (this.screen !== 'fold' || this.desk.animating || this.drag) return;
    const p = this.desk.pick(...this.ndc(e));
    if (!p) return;
    if (this.wingStage) {
      if (this.wingStage === 'crease' && Math.abs(Math.abs(p[0]) - this.finish.keel) < 0.05) this.creaseDrag = e.pointerId;
      else if (this.wingStage !== 'wings') this.wingDrag = { a: p, id: e.pointerId };
      e.preventDefault();
      return;
    }
    const step = this.guideStep;
    const a = this.snap(p, 0.06, step ? [step.a] : []);
    if (!this.sheet.covers(p) && a === p) return;
    this.drag = { a, b: null, id: e.pointerId };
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
    let b = this.snap(p, 0.05, step && matchesStep(step, this.drag.a, p) ? [step.b] : []);
    if (b === p && Math.abs(p[0]) < 0.03) b = [0, p[1]]; // the centre line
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
        this.toast(this.wingStage === 'crease' ? 'Drag from one side right across the middle to fold it in half.' : 'Drag from the middle outwards to fold the wings down.');
      return;
    }
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const { a, b } = this.drag;
    this.drag = null;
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
    this.shadow.visible = false;
    this.trailPts = [];
    this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  }

  private rebuildPlane(): void {
    this.model = buildPlane(this.sheet, this.finish);
    const keepPos = this.craft?.position.clone();
    const keepQ = this.craft?.quaternion.clone();
    this.clearCraft();
    this.craft = planeMesh(this.sheet.facets, this.finish, this.model.com, this.mat);
    if (keepPos) this.craft.position.copy(keepPos);
    if (keepQ) this.craft.quaternion.copy(keepQ);
    this.scene.add(this.craft);
  }

  private rebuildBoat(): void {
    this.boat = buildBoat(this.sheet);
    this.clearCraft();
    const b = this.boat;
    this.craft = b.isBoat ? boatMesh(b.L, b.B, b.D, this.mat) : raftMesh(this.sheet.facets, this.mat);
    this.scene.add(this.craft);
  }

  private placeOnRoof(): void {
    if (!this.craft) return;
    this.craft.position.set(THROW_POINT[0], THROW_POINT[1], THROW_POINT[2]);
    this.craft.rotation.set(0, 0, 0);
  }

  private placeOnCanal(): void {
    if (!this.craft || !this.boat) return;
    const draft = this.boat.mass / (1000 * 0.7 * this.boat.L * this.boat.B);
    this.craft.position.set(BOAT_START.x, CANAL.level - draft + (this.boat.isBoat ? 0 : this.boat.D), BOAT_START.z);
    this.craft.rotation.set(0, 0, 0);
  }

  // ------------------------------------------------------------ prep

  private goPrep(rebuild = true): void {
    if (this.desk.animating) return;
    this.screen = 'prep';
    this.flight = this.voyage = null;
    this.camMode = 0;
    this.simSpeed = 1;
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
    const names = ['tailwind', 'from the left', 'headwind', 'from the right'];
    return `${Math.round(a)}° ${names[Math.round(a / 90) % 4]}`;
  }

  private renderPrep(): void {
    const plane = this.kind === 'plane';
    const f = this.finish;
    const envCards = ENVS.map(
      (e) => `<button class="envc ${e.id === this.env.id ? 'on' : ''} tod-${e.tod}" data-act="env" data-arg="${e.id}"><b>${esc(e.name)}</b><small>${esc(e.desc)}</small></button>`,
    ).join('');
    const sl = (k: string, label: string, min: number, max: number, step: number, v: number, shown: string) =>
      `<label class="sl"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-in="${k}"><output>${shown}</output></label>`;
    const tune = plane
      ? `<div class="tune"><h3>Finishing touches</h3>
          ${sl('keel', 'Keel depth', 0.04, 0.22, 0.01, f.keel, `${(f.keel * SHEET_W * 100).toFixed(1)} cm`)}
          ${sl('dihedral', 'Wing angle', -10, 30, 1, f.dihedral, `${f.dihedral}°`)}
          ${sl('tail', 'Tail bend', -10, 25, 1, f.tail, `${f.tail}°`)}
          ${this.recipe?.finish && this.guidedDone ? `<button class="btn tiny ghost" data-act="recommend">Use the recommended touches</button>` : ''}
        </div>`
      : '';
    const e = this.env;
    const lab = `<div class="lab"><button class="lab-head" data-act="lab-toggle">Weather lab ▾</button><div class="lab-body">
        ${sl('wind', 'Wind', 0, 9, 0.1, e.wind, `${e.wind.toFixed(1)} m/s`)}
        ${sl('windDir', 'Wind blows', 0, 359, 1, e.windDir, this.dirName(e.windDir))}
        ${sl('gusts', 'Gusts', 0, 1, 0.05, e.gusts, `${Math.round(e.gusts * 100)}%`)}
        ${plane ? `<div class="sl"><span>Gravity</span><div class="seg">${GRAVITY_PRESETS.map((g) => `<button class="btn tiny ${Math.abs(g.g - e.gravity) < 0.01 ? 'on' : ''}" data-act="gravity" data-arg="${g.id}">${g.name}</button>`).join('')}</div></div>` : ''}
        ${!plane ? sl('current', 'Canal current', 0, 1.2, 0.05, e.current, `${e.current.toFixed(2)} m/s`) : ''}
        ${!plane ? sl('rain', 'Rain', 0, 1, 0.05, e.rain, `${Math.round(e.rain * 100)}%`) : ''}
      </div></div>`;
    this.render(
      `<div class="prep-top"><button class="btn ghost small" data-act="refold">‹ Fold again</button><button class="btn ghost small" data-act="home">Home</button></div>
      <div class="prep panel">
        <h2>${esc(this.shapeName)}</h2>
        <ul class="notes" id="notes"></ul>
        ${tune}
        <h3>Weather</h3>
        <div class="envs">${envCards}</div>
        ${lab}
        <button class="btn primary big" data-act="go-aim">${plane ? 'Go to the edge ›' : 'Down to the water ›'}</button>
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
      items = planeNotes(m).map((n) => ({ tone: n.tone, text: n.text }));
      items.unshift({ tone: 'info', text: `Wingspan ${(m.span * 100).toFixed(1)} cm, wing area ${Math.round(m.wingArea * 1e4)} cm²` });
    } else if (this.boat) {
      const b = this.boat;
      const pct = Math.round(b.quality * 100);
      if (b.isBoat) {
        items.push({ tone: pct > 85 ? 'good' : 'warn', text: `A proper paper boat (${pct}% neat). ${pct > 85 ? 'Tight folds leak slowly.' : 'Loose folds let water seep in sooner.'}` });
        items.push({ tone: 'info', text: `Hull ${(b.L * 100).toFixed(1)} cm long, ${(b.B * 100).toFixed(1)} cm wide, ${(b.D * 100).toFixed(1)} cm deep` });
      } else {
        items.push({ tone: 'bad', text: 'This is not a boat shape, so it floats like a flat raft: low sides, water gets on fast.' });
        items.push({ tone: 'info', text: 'For a real hull, follow the Paper Boat folds.' });
      }
      if (Math.abs(b.offset) > 0.004) items.push({ tone: 'warn', text: 'Heavier on one side, it will list.' });
    }
    ul.innerHTML = items.map((i) => `<li class="${i.tone}">${esc(i.text)}</li>`).join('');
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
    const best = bests[`${this.shapeId}:${this.env.id}`];
    this.render(
      `<div class="prep-top"><button class="btn ghost small" data-act="adjust">‹ Back</button><div class="envtag">${esc(this.env.name)} · wind ${this.env.wind.toFixed(1)} m/s ${this.dirName(this.env.windDir).split(' ').slice(1).join(' ')}${best ? ` · best ${plane ? fmtDist(best.score) : fmtTime(best.score)}` : ''}</div></div>
      <div class="aim">
        <label class="sl angle"><span>${plane ? 'Throw angle' : 'Push angle'}</span><input type="range" min="${plane ? -20 : -30}" max="${plane ? 30 : 30}" step="1" value="${plane ? this.aimAngle : 0}" data-in="angle"><output>${plane ? (this.aimAngle > 0 ? '+' : '') + this.aimAngle : 0}°</output></label>
        <div class="power"><div class="power-fill" id="pfill"></div></div>
        <button class="btn primary huge" id="hold">${plane ? 'Hold to throw' : 'Hold to push'}</button>
        <p class="hint">${plane ? 'Hold longer for a harder throw. Space works too. After you let go, you can only watch.' : 'Hold for a stronger push. After you let go, you can only watch.'}</p>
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
    this.lastHits = this.lastBumps = 0;
    this.lastWater = 0;
    this.trailPts = [];
    if (this.kind === 'plane') {
      this.flight = new Flight(this.model!, this.env, this.city, {
        pos: [...THROW_POINT],
        dir: [0, 1],
        speed: 4 + power * 10,
        angle: this.aimAngle,
      });
      this.sfx.throw(power);
    } else {
      this.voyage = new Voyage(this.boat!, this.env, CANAL, { x: BOAT_START.x, z: BOAT_START.z, speed: 0.15 + power * 1.5, angle: this.aimAngle });
      this.sfx.splash(false);
    }
    this.render(
      `<div class="watch-top">
        <div class="readout"><span class="lbl" id="w-l1">DISTANCE</span><b id="w-d">0 m</b><small id="w-s"></small></div>
        <div class="wind" id="w-wind"><div class="arrow" id="w-arrow">➤</div><small id="w-ws"></small></div>
      </div>
      <div class="watch-bottom">
        <button class="btn small" data-act="cam" id="w-cam"></button>
        <button class="btn small" data-act="speed" id="w-speed"></button>
        <button class="btn small ghost" data-act="skip">Skip to the end</button>
      </div>
      <div class="banner" id="w-banner"></div>`,
      'watch-screen',
    );
    this.updateWatchButtons();
  }

  private updateWatchButtons(): void {
    const names = this.kind === 'plane' ? ['Chase camera', 'Side camera', 'Tower camera'] : ['Follow camera', 'Side camera', 'Bridge camera'];
    const c = this.$('#w-cam'),
      s = this.$('#w-speed');
    if (c) c.textContent = names[this.camMode];
    if (s) s.textContent = this.simSpeed === 0.5 ? 'Slow motion' : `Speed ×${this.simSpeed}`;
  }

  private skip(): void {
    if (this.flight) {
      for (let i = 0; i < 400 && this.flight.outcome === 'flying'; i++) this.flight.advance(0.5);
    } else if (this.voyage) {
      for (let i = 0; i < 1000 && this.voyage.outcome === 'floating'; i++) this.voyage.advance(0.5);
    }
    this.endT = 99;
  }

  private outcomeText(): { head: string; sub: string; good: boolean } {
    if (this.flight) {
      const f = this.flight;
      const hit = f.hits ? ` after bumping into a building${f.hits > 1 ? ` ${f.hits} times` : ''}` : '';
      switch (f.outcome) {
        case 'roof':
          return { head: 'Landed on a roof', sub: `It settled on top of a building${hit}.`, good: f.dist > 40 };
        case 'water':
          return { head: 'Splash! Into the canal', sub: `It glided all the way to the water${hit}.`, good: true };
        case 'timeout':
          return { head: 'Still flying', sub: 'It was still in the air after two and a half minutes. Gone with the wind!', good: true };
        default:
          return { head: f.dist > 60 ? 'What a flight!' : f.dist > 25 ? 'Touched down on the avenue' : 'Down it went', sub: `It landed on the street${hit}.`, good: f.dist > 40 };
      }
    }
    const v = this.voyage!;
    switch (v.outcome) {
      case 'harbour':
        return { head: 'Made it to the harbour!', sub: 'It floated the whole length of the canal.', good: true };
      case 'timeout':
        return { head: 'Still afloat', sub: 'Over six minutes on the water and still going.', good: true };
      case 'capsized':
        return { head: 'Tipped over', sub: `A wave or a gust rolled it over and it filled up${v.bumps ? `, after ${v.bumps} bump${v.bumps > 1 ? 's' : ''} on the wall` : ''}.`, good: v.t > 90 };
      default:
        return { head: 'Sank', sub: `The paper soaked through and it slowly went under${v.bumps ? `, after ${v.bumps} bump${v.bumps > 1 ? 's' : ''} on the wall` : ''}.`, good: v.t > 90 };
    }
  }

  private goResult(): void {
    this.screen = 'result';
    this.sfx.wind(0);
    const plane = this.kind === 'plane';
    const o = this.outcomeText();
    const dist = plane ? this.flight!.dist : this.voyage!.dist;
    const time = plane ? this.flight!.t : this.voyage!.t;
    const score = plane ? dist : time;
    const key = `${this.shapeId}:${this.env.id}`;
    const prev = bests[key]?.score;
    const isBest = recordBest(key, score, dist, time);
    this.sfx.chime(o.good || isBest);
    const notes = plane && this.model ? planeNotes(this.model).filter((n) => n.tone !== 'good') : [];
    this.render(
      `<div class="result panel">
        <div class="res-kicker">${esc(this.shapeName)} · ${esc(this.env.name)}</div>
        <div class="res-big">${plane ? fmtDist(dist) : fmtTime(time)}</div>
        <div class="res-sub">${plane ? `in the air for ${fmtTime(time)}` : `afloat, drifted ${fmtDist(dist)}`}</div>
        <h2>${esc(o.head)}</h2>
        <p>${esc(o.sub)}</p>
        ${isBest ? `<div class="newbest">New best${prev !== undefined ? ` (was ${plane ? fmtDist(prev) : fmtTime(prev)})` : ''}!</div>` : prev !== undefined ? `<div class="oldbest">Best here: ${plane ? fmtDist(prev) : fmtTime(prev)}</div>` : ''}
        ${notes.length ? `<ul class="notes">${notes.map((n) => `<li class="${n.tone}">${esc(n.text)}</li>`).join('')}</ul>` : ''}
        <div class="btn-col">
          <button class="btn primary" data-act="again">${plane ? 'Throw it again' : 'Launch it again'}</button>
          <button class="btn" data-act="adjust">${plane ? 'Adjust and change weather' : 'Change the weather'}</button>
          <button class="btn" data-act="refold">Fold again</button>
          <button class="btn ghost" data-act="home">Home</button>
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
    if (this.screen === 'home') {
      this.orbit += dt * 0.05;
      const r = 70;
      cam.position.set(Math.sin(this.orbit) * r, TOWER.h + 25, -20 + Math.cos(this.orbit) * r);
      cam.lookAt(0, TOWER.h * 0.6, 60);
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
        this.craft!.position.z = THROW_POINT[2] - pw * 0.25; // drawn back as you wind up
        cam.position.set(c.x + 0.18, c.y + 0.22, THROW_POINT[2] - 0.95);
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
    this.view.update(dt, cam.position);
    this.renderer.render(this.scene, cam);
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
    // camera: watch only
    const vx = f.vel[0],
      vz = f.vel[2];
    const hv = Math.hypot(vx, vz);
    const ux = hv > 0.3 ? vx / hv : 0,
      uz = hv > 0.3 ? vz / hv : 1;
    const want = new THREE.Vector3();
    if (this.camMode === 0) want.set(x - ux * 1.3, y + 0.42, z - uz * 1.3);
    else if (this.camMode === 1) want.set(x + uz * 2.6, y + 0.5, z - ux * 2.6);
    else want.set(THROW_POINT[0] + 1.5, THROW_POINT[1] + 1.8, THROW_POINT[2] - 2.5);
    want.y = Math.max(want.y, gy + 0.25);
    if (this.camMode === 2) cam.position.copy(want);
    else cam.position.lerp(want, 1 - Math.exp(-dt * 5));
    cam.lookAt(x, y, z);
    cam.fov = this.camMode === 2 ? Math.max(8, Math.min(55, 400 / Math.max(1, Math.hypot(x - want.x, y - want.y, z - want.z)))) : 55;
    cam.updateProjectionMatrix();
    // HUD
    const d = this.$('#w-d'),
      s = this.$('#w-s');
    if (d) d.textContent = fmtDist(f.dist);
    if (s) s.textContent = `${fmtTime(f.t)} · ${Math.max(0, hgt).toFixed(1)} m up · ${(sp * 3.6).toFixed(0)} km/h`;
    this.windHud(f.windAt([0, 0, 0]), ux, uz);
    // finished?
    if (f.outcome !== 'flying') {
      if (this.endT === 0) {
        if (f.outcome === 'water') this.sfx.splash(false);
        else this.sfx.land();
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
    let sink = 0;
    if (v.outcome !== 'floating') sink = Math.min(0.08, this.endT * 0.03);
    const draft = Math.min(b.D, v.draft);
    const y = CANAL.level - draft - sink + (b.isBoat ? 0 : b.D);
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
    this.addTrail(v.x, CANAL.level + 0.01, v.z);
    // sounds
    if (v.bumps > this.lastBumps) {
      this.lastBumps = v.bumps;
      this.sfx.thud();
    }
    if (v.water - this.lastWater > Math.max(0.002, v.capacity * 0.08)) {
      this.lastWater = v.water;
      this.sfx.drip();
    }
    this.sfx.wind(Math.min(0.4, this.env.wind / 12));
    // camera
    const want = new THREE.Vector3();
    if (this.camMode === 0) want.set(v.x + 0.5, CANAL.level + 0.55, v.z - 1.3);
    else if (this.camMode === 1) want.set(v.x + 1.4, CANAL.level + 0.35, v.z + 0.2);
    else {
      // the nearest bridge ahead, looking down
      const bz = Math.ceil((v.z + 4) / 90) * 90;
      want.set(CANAL.cx, CANAL.level + 6.5, bz);
    }
    if (this.camMode === 2) cam.position.copy(want);
    else cam.position.lerp(want, 1 - Math.exp(-dt * 3));
    cam.lookAt(v.x, CANAL.level + 0.03, v.z + (this.camMode === 0 ? 0.3 : 0));
    // HUD
    const lbl = this.$('#w-l1'),
      d = this.$('#w-d'),
      s = this.$('#w-s');
    if (lbl) lbl.textContent = 'AFLOAT';
    if (d) d.textContent = fmtTime(v.t);
    const full = Math.min(100, Math.round((v.water / Math.max(1e-6, v.capacity + v.water)) * 100));
    if (s) s.textContent = `drifted ${fmtDist(v.dist)} · ${full}% full · paper ${Math.round(v.soak * 100)}% soaked`;
    const wv: [number, number, number] = [0, 0, 0];
    this.windHud(this.windFor(wv), 0, 1);
    if (v.outcome !== 'floating') {
      if (this.endT === 0) {
        this.sfx.splash(true);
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

  private windFor(out: [number, number, number]): [number, number, number] {
    // steady wind direction for the HUD (boats: the canal runs +z)
    const a = (this.env.windDir * Math.PI) / 180;
    out[0] = -Math.sin(a) * this.env.wind;
    out[2] = Math.cos(a) * this.env.wind;
    return out;
  }

  /** wind arrow relative to the direction of travel */
  private windHud(w: [number, number, number], ux: number, uz: number): void {
    const ar = this.$('#w-arrow'),
      ws = this.$('#w-ws');
    const sp = Math.hypot(w[0], w[2]);
    if (ws) ws.textContent = `wind ${sp.toFixed(1)} m/s`;
    if (!ar) return;
    // angle of the wind relative to travel; 0 = blowing the same way (arrow up)
    const fwd = w[0] * ux + w[2] * uz;
    const right = w[0] * -uz + w[2] * ux;
    const ang = Math.atan2(right, fwd);
    ar.style.transform = `rotate(${(-90 + (ang * 180) / Math.PI).toFixed(1)}deg)`;
    ar.style.opacity = sp < 0.2 ? '0.25' : '1';
  }
}
