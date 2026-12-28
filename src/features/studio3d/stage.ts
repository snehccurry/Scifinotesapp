// The one place where a drawing is on the screen in 3D. There is never more than one stage in the app: opening another
// closes this one and gives its part of the graphics card back. It only draws when something changed.
import {
  AmbientLight, Color as Hue, CustomBlending, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, NeutralToneMapping, OneFactor, OneMinusSrcAlphaFactor,
  OrthographicCamera, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene as World, ShaderMaterial, ShadowMaterial, Sprite, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
  type Camera, type Object3D, type PointLight, type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { axes, between, eye, fit, LENS, onScreen, orbit, sameView, type View } from './camera';
import { add, boxOf, clamp, len, middle, quatOf, RAD, sizeOf, sub, times, unit, type Vec2, type Vec3 } from './maths';
import { EMPTY, seenPoints, walk, type Label, type Scene, type Thing } from './model';
import { bodyOf, drop, forgetMaterials, place, plateOf, PLAIN, sameForm, shared, stretchModel, type Kit } from './objects';

export interface Hit { /** The thing itself, and the outermost group it is in. */ id: string; top: string; at: Vec3; normal: Vec3 }
/** A sheet to draw on. `axis` shows the line that something is turned round. */
export interface SheetLook { at: Vec3; turn: Vec3; reach: number; axis?: boolean; /** It ends at the ground. */ cut?: boolean }
export interface StageOptions { /** Called after every picture, for what lies over it. */ onFrame?(v: View): void; /** Somebody else needs the only stage. */ onClosed?(): void; onLost?(back: boolean): void; /** No movement by itself. */ still?: boolean; ground?: boolean }

interface Node { o: Group; t: Thing; lines: boolean; kids: Map<string, Node>; stale: boolean }
const TAN = Math.tan((LENS / 2) * RAD);
const raw = (hex: string) => new Hue(hex).convertLinearToSRGB();

const GRID = {
  vertexShader: 'varying vec2 vP; varying float vY; uniform float uReach; uniform vec2 uMid; void main() { vP = position.xy * 2.0 * uReach + uMid; vec4 p = modelMatrix * vec4(position.xy * 2.0 * uReach, 0.0, 1.0); vY = p.y; gl_Position = projectionMatrix * viewMatrix * p; }',
  fragmentShader: `varying vec2 vP; varying float vY; uniform vec3 uColor, uAxis; uniform float uCut, uStep, uFine, uReach, uTint, uPower, uLine; uniform vec2 uMid;
    float net(float step) { vec2 g = vP / step, d = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), 1e-6); return 1.0 - min(min(d.x, d.y), 1.0); }
    float one(float v) { return 1.0 - min(abs(v) / max(fwidth(v), 1e-6) / 1.6, 1.0); }
    void main() {
      if (uCut > 0.5 && vY < 0.0) discard;
      float fade = 1.0 - smoothstep(0.35, 1.0, length(vP - uMid) / uReach);
      float a = max(net(uStep) * 0.20 * uFine, net(uStep * 10.0) * 0.42);
      vec3 c = uColor;
      if (uLine > 0.5) { float l = one(vP.x); c = mix(c, uAxis, l); a = max(a, l); }
      else a = max(a, max(one(vP.x), one(vP.y)) * 0.62);
      a = max(a, uTint) * fade * uPower;
      if (a < 0.004) discard;
      gl_FragColor = vec4(c, a);
    }`,
};
function netOf(): Mesh<PlaneGeometry, ShaderMaterial> {
  const m = new ShaderMaterial({ ...GRID, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uColor: { value: raw('#7cc4ff') }, uAxis: { value: raw('#ffc061') }, uStep: { value: 1 }, uFine: { value: 1 }, uReach: { value: 30 }, uTint: { value: 0 }, uPower: { value: 1 }, uLine: { value: 0 }, uCut: { value: 0 }, uMid: { value: new Vector2() } } });
  const g = new Mesh(new PlaneGeometry(1, 1), m);
  g.frustumCulled = false;
  g.renderOrder = -5;
  return g;
}
const RIM = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D uMask; uniform vec2 uPixel; uniform vec3 uOne, uTwo;
    void main() {
      vec4 here = texture2D(uMask, vUv); vec2 m = vec2(0.0);
      for (int i = 0; i < 12; i++) { float a = float(i) * 0.5235988; m = max(m, texture2D(uMask, vUv + vec2(cos(a), sin(a)) * uPixel).rg); }
      float one = clamp(m.r - here.r, 0.0, 1.0), two = clamp(m.g - here.g, 0.0, 1.0) * 0.6 * (1.0 - one);
      gl_FragColor = vec4(uOne * one + uTwo * two, one + two);
    }`,
};

let current: Stage | null = null;
/** For the tests and for whoever wants to know: how many stages are open. Never more than one. */
export const openStages = () => (current ? 1 : 0);
export const closeStage = () => current?.close();

export class Stage {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderer;
  private world = new World();
  private things = new Group();
  private nodes = new Map<string, Node>();
  private near = new PerspectiveCamera(LENS);
  private flat = new OrthographicCamera();
  private sun = new DirectionalLight();
  private sky = new HemisphereLight();
  private soft = new AmbientLight();
  private shade = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.34, depthWrite: false }));
  private ground = netOf();
  private sheet = netOf();
  private ghost: Group | null = null;
  private ghostOf: Thing | null = null;
  private room: Texture | null = null;
  private mask: WebGLRenderTarget | null = null;
  private rim = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ ...RIM, depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, uniforms: { uMask: { value: null }, uPixel: { value: new Vector2() }, uOne: { value: raw('#3ff0ff') }, uTwo: { value: raw('#ffffff') } } }));
  private rimWorld = new World();
  private white = [new MeshBasicMaterial({ color: 0xff0000 }), new MeshBasicMaterial({ color: 0x00ff00 })];
  private ray = new Raycaster();
  private watch: ResizeObserver;
  private asked = 0;
  private move: { from: View; to: View; at: number; ms: number } | null = null;
  private swing: { x: number; y: number; at: number } | null = null;
  private lit = '';
  private closed = false;
  w = 1; h = 1;
  scene: Scene = EMPTY;
  view: View;

  static open(host: HTMLElement, kit: Kit, view: View, o: StageOptions = {}): Stage {
    current?.close();
    return (current = new Stage(host, kit, view, o));
  }
  /** Throws when this PC cannot show 3D. */
  private constructor(host: HTMLElement, private kit: Kit, view: View, private o: StageOptions) {
    this.view = view;
    this.gl = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.gl.toneMapping = NeutralToneMapping;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.autoUpdate = false;
    this.gl.setClearColor(0, 0);
    this.canvas.className = 'stage-3d';
    host.append(this.canvas);
    this.canvas.addEventListener('webglcontextlost', this.lost);
    this.canvas.addEventListener('webglcontextrestored', this.found);
    this.makeRoom();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 5;
    this.shade.rotation.x = -Math.PI / 2;
    this.shade.receiveShadow = true;
    this.shade.renderOrder = -6;
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.visible = o.ground !== false;
    this.sheet.visible = false;
    this.things.userData.root = true;
    this.world.add(this.things, this.sun, this.sun.target, this.sky, this.soft, this.shade, this.ground, this.sheet);
    this.rim.frustumCulled = false;
    this.rimWorld.add(this.rim);
    this.colours();
    this.watch = new ResizeObserver(() => { if (this.fits()) this.frame(); });
    this.watch.observe(host);
    this.fits();
  }
  private makeRoom() {
    const p = new PMREMGenerator(this.gl), r = new RoomEnvironment();
    this.room = p.fromScene(r, 0.04).texture;
    this.world.environment = this.room;
    r.dispose();
    p.dispose();
  }
  private lost = (e: Event) => { e.preventDefault(); if (!this.closed) this.o.onLost?.(false); };
  private found = () => { this.makeRoom(); this.lit = ''; this.o.onLost?.(true); this.draw(); };

  /** After the app's colours changed. */
  colours() {
    const c = this.kit.hex;
    for (const g of [this.ground, this.sheet]) { g.material.uniforms.uColor.value = raw(c('sky')); g.material.uniforms.uAxis.value = raw(c('amber')); }
    this.sheet.material.uniforms.uColor.value = raw(c('cyan'));
    (this.rim.material as ShaderMaterial).uniforms.uOne.value = raw(c('white')); (this.rim.material as ShaderMaterial).uniforms.uTwo.value = raw(c('cyan'));
  }
  private fits(): boolean {
    const host = this.canvas.parentElement;
    if (!host || this.closed) return false;
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), r = Math.min(devicePixelRatio || 1, 2);
    if (w === this.w && h === this.h && r === this.gl.getPixelRatio()) return false;
    this.w = w; this.h = h;
    this.gl.setPixelRatio(r);
    this.gl.setSize(w, h);
    this.mask?.dispose();
    this.mask = null;
    return true;
  }

  // ---------------------------------------------------------------- content ---

  show(s: Scene) {
    if (s === this.scene && this.nodes.size) return;
    const was = this.scene;
    this.scene = s;
    this.sync(this.things, this.nodes, s.things, s.lines);
    if (was.things !== s.things) { this.gl.shadowMap.needsUpdate = true; this.lit = ''; this.lamps(); }
    this.marks();
    this.draw();
  }
  private sync(parent: Group, nodes: Map<string, Node>, things: Thing[], lines: boolean) {
    const now = new Set<string>();
    for (const t of things) {
      now.add(t.id);
      let n = nodes.get(t.id);
      if (n && n.t === t && n.lines === lines && !n.stale) continue;
      if (!n) { nodes.set(t.id, (n = { o: new Group(), t, lines: !lines, kids: new Map(), stale: true })); n.o.userData.id = t.id; parent.add(n.o); }
      if (n.stale || n.lines !== lines || !sameForm(n.t, t)) {
        for (const c of [...n.o.children]) if (c.userData.id === undefined) { drop(c); n.o.remove(c); }
        for (const c of bodyOf(t, this.kit, lines)) n.o.add(c);
        n.o.traverse((c) => { if (['lines', 'light', 'lead'].includes(c.userData.part) || (c.userData.part === 'missing' && !(c as Mesh).isMesh)) c.raycast = () => {}; });
      } else if ((t.color !== n.t.color || t.look !== n.t.look) && t.kind !== 'group') {
        if (t.kind === 'model') { for (const c of [...n.o.children]) { drop(c); n.o.remove(c); } for (const c of bodyOf(t, this.kit, lines)) n.o.add(c); } else {
          const m = n.o.children[0] as Mesh;
          m.material = shared(this.kit.hex(t.color ?? PLAIN), t.look ?? 'matte');
          m.castShadow = t.look !== 'glass' && t.look !== 'glow';
          m.receiveShadow = t.look !== 'glow';
        }
      }
      place(n.o, t);
      stretchModel(n.o, t);
      n.o.visible = !t.hidden;
      if (t.kind === 'group') this.sync(n.o, n.kids, t.things, lines);
      Object.assign(n, { t, lines, stale: false });
    }
    for (const [id, n] of nodes) if (!now.has(id)) { drop(n.o); n.o.removeFromParent(); nodes.delete(id); }
  }
  /** A model file was read, or turned out to be missing. */
  modelChanged(file: string) {
    const go = (l: Map<string, Node>) => { let any = false; for (const n of l.values()) if ((n.t.kind === 'model' && n.t.file === file) || go(n.kids)) any = n.stale = true; return any; };
    if (!go(this.nodes)) return;
    this.sync(this.things, this.nodes, this.scene.things, this.scene.lines);
    this.gl.shadowMap.needsUpdate = true;
    this.lit = '';
    this.marks();
    this.draw();
  }
  /** Each lamp costs time for every point of the picture: the first eight shine. */
  private lamps() { let n = 0; this.things.traverse((o) => { if ((o as PointLight).isPointLight) o.visible = ++n <= 8; }); }

  /** What would be put in, half see-through. */
  setGhost(t: Thing | null) {
    if (!t) { if (!this.ghost) return; drop(this.ghost); this.ghost.removeFromParent(); this.ghost = this.ghostOf = null; this.draw(); return; }
    if (this.ghost && this.ghostOf && !sameForm(this.ghostOf, t)) { drop(this.ghost); this.ghost.removeFromParent(); this.ghost = null; }
    if (!this.ghost) {
      this.ghost = new Group();
      for (const c of bodyOf({ ...t, look: undefined } as Thing, this.kit, true)) this.ghost.add(c);
      const m = new MeshBasicMaterial({ color: this.kit.hex(t.color ?? PLAIN), transparent: true, opacity: 0.42, depthWrite: false });
      this.ghost.traverse((o) => { if ((o as Mesh).isMesh) { (o as Mesh).material = m; o.castShadow = false; } });
      this.world.add(this.ghost);
    }
    this.ghostOf = t;
    place(this.ghost, t);
    this.draw();
  }
  setSheet(s: SheetLook | null) {
    this.sheet.visible = !!s;
    if (s) {
      const u = this.sheet.material.uniforms;
      this.sheet.position.set(...s.at);
      this.sheet.quaternion.set(...quatOf(s.turn));
      Object.assign(u.uReach, { value: s.reach }); Object.assign(u.uTint, { value: 0.055 }); Object.assign(u.uPower, { value: 1 }); Object.assign(u.uLine, { value: s.axis ? 1 : 0 }); Object.assign(u.uCut, { value: s.cut ? 1 : 0 });
    }
    this.draw();
  }
  setGround(on: boolean) { if (this.ground.visible !== on) { this.ground.visible = on; this.draw(); } }

  private chosen: string[] = [];
  private under: string[] = [];
  private marked = 0;
  /** A bright line around these, and a quiet one around what is under the pointer. */
  mark(chosen: string[], under: string[]) {
    if (chosen.join() === this.chosen.join() && under.join() === this.under.join()) return;
    this.chosen = chosen; this.under = under.filter((id) => !chosen.includes(id));
    this.marks();
    this.draw();
  }
  private marks() {
    this.marked = 0;
    const go = (l: Map<string, Node>, a: boolean, b: boolean) => {
      for (const [id, n] of l) {
        const c = a || this.chosen.includes(id), h = b || this.under.includes(id);
        for (const o of n.o.children) if (o.userData.id === undefined && !['light', 'lines', 'words', 'lead'].includes(o.userData.part)) o.traverse((x) => { x.layers[c ? 'enable' : 'disable'](1); x.layers[h && !c ? 'enable' : 'disable'](2); });
        if (c) this.marked |= 1; else if (h) this.marked |= 2;
        go(n.kids, c, h);
      }
    };
    go(this.nodes, false, false);
  }

  // ------------------------------------------------------------------- view ---

  setView(v: View) { this.move = null; this.swing = null; this.view = v; this.draw(); }
  /** Go there, unless the person asked for less movement: then be there. */
  glide(to: View, ms = 420) {
    this.swing = null;
    if (this.o.still || sameView(this.view, to)) { this.setView(to); return; }
    this.move = { from: this.view, to, at: performance.now(), ms };
    this.draw();
  }
  /** Go on turning a little after the hand let go. */
  letGo(x: number, y: number) { if (!this.o.still && Math.hypot(x, y) > 0.12) { this.swing = { x, y, at: performance.now() }; this.draw(); } }
  stop() { if (this.move) { this.view = this.move.to; this.move = null; } this.swing = null; }
  get gliding() { return !!this.move; }
  /** Where the view is going to be when it stands still. */
  get goal(): View { return this.move?.to ?? this.view; }

  draw() { if (!this.asked && !this.closed) this.asked = requestAnimationFrame(this.frame); }
  private frame = () => {
    cancelAnimationFrame(this.asked);
    this.asked = 0;
    if (this.closed) return;
    const now = performance.now();
    if (this.move) {
      const t = clamp((now - this.move.at) / this.move.ms, 0, 1);
      this.view = t >= 1 ? this.move.to : between(this.move.from, this.move.to, t);
      if (t >= 1) this.move = null;
    }
    if (this.swing) {
      const dt = Math.min(now - this.swing.at, 50);
      this.view = orbit(this.view, this.swing.x * dt, this.swing.y * dt);
      const k = Math.exp(-dt / 130);
      this.swing = Math.hypot(this.swing.x, this.swing.y) * k < 0.02 ? null : { x: this.swing.x * k, y: this.swing.y * k, at: now };
    }
    this.fits();
    this.paint(this.view, this.w, this.h, true);
    this.o.onFrame?.(this.view);
    if (this.move || this.swing) this.draw();
  };

  private camera(v: View, w: number, h: number): Camera {
    const b = this.reach(), at = eye(v), a = axes(v), far = len(sub(b.mid, at)) + b.size;
    const c = v.flat ? this.flat : this.near;
    if (v.flat) { const y = TAN * v.far, x = y * (w / h), deep = far + v.far + b.size * 2; Object.assign(this.flat, { left: -x, right: x, top: y, bottom: -y, near: -deep, far: deep }); this.flat.updateProjectionMatrix(); } else {
      Object.assign(this.near, { aspect: w / h, near: clamp(v.far / 60, 0.01, 10), far: Math.max(far * 2, v.far * 12) });
      this.near.updateProjectionMatrix();
    }
    c.position.set(...at);
    c.up.set(...a.up);
    c.lookAt(...v.to);
    c.updateMatrixWorld(true);
    return c;
  }
  private known: { s: Scene; mid: Vec3; size: number } | null = null;
  private reach() {
    if (this.known?.s !== this.scene) { const b = boxOf(seenPoints(this.scene)); this.known = { s: this.scene, mid: b ? middle(b) : [0, 0, 0], size: b ? Math.max(len(sizeOf(b)), 2) : 6 }; }
    return this.known;
  }

  private light() {
    const l = this.scene.light, k = JSON.stringify(l) + this.scene.back;
    if (this.lit === k) return;
    this.lit = k;
    const [ca, sa, ch, sh] = [Math.cos(l.angle * RAD), Math.sin(l.angle * RAD), Math.cos(l.height * RAD), Math.sin(l.height * RAD)], d: Vec3 = [sa * ch, sh, ca * ch];
    const mood = { studio: [0xffffff, 2.2, 0xeaf4ff, 0x6f8296, 0.2, 0.42], day: [0xfff1d6, 3.1, 0xbfe0ff, 0x9a8f7a, 0.9, 0.4], evening: [0xffa866, 2.9, 0x6f6cff, 0x5a3040, 1.1, 0.16], space: [0xe3f4ff, 3.2, 0x27406a, 0x05080c, 0.7, 0.05] }[l.mood] as number[];
    this.sun.color.set(mood[0]);
    this.sun.intensity = mood[1] * l.power;
    this.sky.color.set(mood[2]); this.sky.groundColor.set(mood[3]); this.sky.intensity = mood[4] * l.power;
    this.world.environmentIntensity = mood[5] * l.power;
    this.sun.castShadow = l.shadows;
    this.shade.visible = l.shadows;
    const b = this.reach(), r = Math.min(b.size * 0.75, 400);
    this.sun.target.position.set(...b.mid);
    this.sun.position.set(...add(b.mid, times(d, r * 3)));
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 8 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = r * 0.004;
    this.sun.shadow.bias = -0.0004;
    this.shade.scale.setScalar(b.size * 14);
    this.shade.position.set(b.mid[0], -0.004, b.mid[2]);
    const back = this.scene.back;
    this.gl.setClearColor(back === 'dark' ? this.kit.hex('ink') : back === 'light' ? this.kit.hex('white') : 0, back === 'clear' ? 0 : 1);
    this.gl.shadowMap.needsUpdate = true;
  }

  private paint(v: View, w: number, h: number, tools: boolean) {
    this.light();
    const c = this.camera(v, w, h), g = this.ground.material.uniforms, on = [this.ground.visible, this.sheet.visible, !!this.ghost?.visible];
    const size = Math.log10(v.far / 6), step = 10 ** Math.floor(size), fine = 1 - (size - Math.floor(size)) ** 2;
    for (const u of [g, this.sheet.material.uniforms]) { u.uStep.value = step; u.uFine.value = fine; }
    g.uReach.value = v.far * 2.4;
    const low = Math.abs(axes(v).back[1]);
    g.uPower.value = v.flat && low < 0.02 ? 0 : clamp(0.25 + low * 2.4, 0, 1) * (this.sheet.visible ? 0.45 : 1);
    this.ground.position.set(v.to[0], 0, v.to[2]);
    (g.uMid.value as Vector2).set(v.to[0], -v.to[2]);
    if (!tools) { this.ground.visible = this.sheet.visible = false; if (this.ghost) this.ghost.visible = false; }
    this.gl.render(this.world, c);
    if (!tools) { this.ground.visible = on[0]; this.sheet.visible = on[1]; if (this.ghost) this.ghost.visible = on[2]; return; }
    if (!this.marked) return;
    const r = this.gl.getPixelRatio(), size2: Vec2 = [Math.round(w * r), Math.round(h * r)], u = (this.rim.material as ShaderMaterial).uniforms;
    this.mask ??= new WebGLRenderTarget(size2[0], size2[1], { samples: 4 });
    const auto = this.gl.autoClear, old = this.gl.getClearColor(new Hue()), alpha = this.gl.getClearAlpha(), env = this.world.environment;
    this.gl.setRenderTarget(this.mask);
    this.gl.setClearColor(0, 0);
    this.gl.clear();
    this.gl.autoClear = false;
    this.world.environment = null;
    for (const i of [1, 2]) if (this.marked & i) { c.layers.set(i); this.world.overrideMaterial = this.white[i - 1]; this.gl.render(this.world, c); }
    this.world.overrideMaterial = null;
    this.world.environment = env;
    c.layers.set(0);
    this.gl.setRenderTarget(null);
    this.gl.setClearColor(old, alpha);
    u.uMask.value = this.mask.texture;
    (u.uPixel.value as Vector2).set((2 * r) / size2[0], (2 * r) / size2[1]);
    this.gl.render(this.rimWorld, c);
    this.gl.autoClear = auto;
  }

  // ---------------------------------------------------------------- touching ---

  /** What is under a point of the picture. `spread`: how many pixels beside it still count, for thin lines and fingers. */
  pick(x: number, y: number, spread = 5, not?: (id: string) => boolean): Hit | null {
    const c = this.camera(this.view, this.w, this.h);
    c.layers.set(0);
    const look = (dx: number, dy: number): Hit | null => {
      this.ray.setFromCamera(new Vector2(((x + dx) / this.w) * 2 - 1, 1 - ((y + dy) / this.h) * 2), c as PerspectiveCamera);
      const hits = this.ray.intersectObjects(this.things.children, true), words = hits.filter((h) => h.object.userData.part === 'words');
      next: for (const h of [...words, ...hits]) {
        const ids: string[] = [];
        for (let o: Object3D | null = h.object; o && !o.userData.root; o = o.parent) { if (!o.visible) continue next; if (o.userData.id) ids.push(o.userData.id); }
        if (!ids.length || (not && ids.some(not))) continue;
        const n = new Vector3(...axes(this.view).back);
        if (h.face && !(h.object as Sprite).isSprite) { const e = (h.object as Mesh).matrixWorld.elements, s = new Vector3(e[0] ** 2 + e[1] ** 2 + e[2] ** 2, e[4] ** 2 + e[5] ** 2 + e[6] ** 2, e[8] ** 2 + e[9] ** 2 + e[10] ** 2); n.copy(h.face.normal).set(h.face.normal.x / s.x, h.face.normal.y / s.y, h.face.normal.z / s.z).transformDirection(h.object.matrixWorld); }
        if (n.dot(this.ray.ray.direction) > 0) n.negate();
        return { id: ids[0], top: ids.at(-1)!, at: h.point.toArray() as Vec3, normal: n.toArray() as Vec3 };
      }
      return null;
    };
    const straight = look(0, 0);
    if (straight || !spread) return straight;
    for (let i = 0; i < 8; i++) { const h = look(Math.cos((i * Math.PI) / 4) * spread, Math.sin((i * Math.PI) / 4) * spread); if (h) return h; }
    return null;
  }
  /** Everything that is seen, as points, with the words of labels: for standing where all of it is in the picture. */
  points(v: View = this.view, shadow = false, only?: string[]): Vec3[] {
    const p = seenPoints(this.scene, only), a = axes(v), l = this.scene.light, low = shadow && l.shadows && !only;
    for (const { thing } of walk(this.scene.things)) {
      if (thing.kind !== 'label' || thing.hidden || (only && !only.includes(thing.id))) continue;
      const o = this.find(thing.id), s = o && plateOf(o), at = o?.getWorldPosition(new Vector3()).toArray() as Vec3;
      if (s) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.push(add(add(at, times(a.right, i * s[0])), times(a.up, j * s[1])));
    }
    if (low && v.pitch > 0) { const d = unit([Math.sin(l.angle * RAD) * Math.cos(l.height * RAD), Math.sin(l.height * RAD), Math.cos(l.angle * RAD) * Math.cos(l.height * RAD)]); for (const q of [...p]) if (q[1] > 0.05 && q[1] < 60) p.push(sub(q, times(d, Math.min(q[1] / d[1], q[1] * 2)))); }
    return p;
  }
  /** Half the size of a label's plate, in centimetres. */
  plate(t: Label): [number, number] { const o = this.find(t.id); return (o && plateOf(o)) ?? [t.size, t.size * 0.6]; }
  private find(id: string): Group | null {
    const go = (l: Map<string, Node>): Group | null => { for (const [k, n] of l) { if (k === id) return n.o; const c = go(n.kids); if (c) return c; } return null; };
    return go(this.nodes);
  }
  all(v: View = this.view, only?: string[], room = 0.74): View { return fit(v, this.points(v, false, only), { w: this.w, h: this.h }, room); }

  /** Where to stand for the picture in the page, and how wide it is for its height. */
  framed(cover?: View | null): { v: View; shape: number } {
    if (cover) return { v: cover, shape: 1.6 };
    const base = this.goal, p = this.points(base, true);
    if (!p.length) return { v: base, shape: 1.6 };
    const s = { w: 1000, h: 1000 }, f = fit(base, p, s, 1), q = p.map((x) => onScreen(f, s, x)), x = q.map((c) => c.x), y = q.map((c) => c.y);
    const shape = clamp((Math.max(...x) - Math.min(...x) + 60) / (Math.max(...y) - Math.min(...y) + 60), 0.8, 2.4);
    return { v: fit(base, p, { w: shape, h: 1 }, 0.9), shape };
  }
  /** A picture of the drawing without any of the tools. Null when there is nothing to see. */
  picture(o: { view?: View | null; wide?: number } = {}): Promise<{ blob: Blob; w: number; h: number } | null> {
    if (this.closed || this.gl.getContext().isContextLost()) return Promise.resolve(null);
    if (!this.points().length) return Promise.resolve(null);
    const { v, shape } = this.framed(o.view), wide = o.wide ?? 1600, w = Math.round(shape >= 1 ? wide : wide * shape), h = Math.round(w / shape), r = this.gl.getPixelRatio();
    // The picture is made on the same canvas and copied in the same moment, so nothing is seen of it.
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.paint(v, w, h, false);
    const blob = new Promise<Blob | null>((done) => this.canvas.toBlob(done, 'image/png'));
    this.gl.setPixelRatio(r);
    this.gl.setSize(this.w, this.h, false);
    this.paint(this.view, this.w, this.h, true);
    return blob.then((b) => (b ? { blob: b, w, h } : null));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (current === this) current = null;
    cancelAnimationFrame(this.asked);
    this.watch.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.found);
    drop(this.world);
    forgetMaterials();
    this.room?.dispose();
    this.mask?.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.canvas.remove();
    this.o.onClosed?.();
  }
}
