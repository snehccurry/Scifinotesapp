// From things to what three.js draws. Used by the screen, the picture and the files that go out.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color as Hue, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, PointLight, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, type Material,
} from 'three';
import { len, quatOf, sub, type Vec3 } from './maths';
import { isShape, LAMP, type Color, type Label, type Look, type Model, type Thing } from './model';
import { solid, tube, type Mesh as Surface } from './solids';

/** What the drawing needs from outside: the app's colours, its font, and models that are ready. */
export interface Kit { hex(c: Color): string; font: string; model(file: string): Object3D | 'wait' | 'gone' }
export const PLAIN: Color = 'sky';

export function geometryOf(s: Surface): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(s.position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(s.normal), 3));
  g.setIndex(s.position.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(s.index), 1) : new BufferAttribute(new Uint16Array(s.index), 1));
  return g;
}

export function materialOf(hex: string, look: Look): Material {
  const color = new Hue(hex);
  switch (look) {
    case 'shiny': return new MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
    case 'metal': return new MeshStandardMaterial({ color, roughness: 0.27, metalness: 1 });
    case 'glass': return new MeshPhysicalMaterial({ color, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.34, depthWrite: false });
    case 'glow': return new MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 1.1, roughness: 1 });
    default: return new MeshStandardMaterial({ color, roughness: 0.74 });
  }
}
const materials = new Map<string, Material>();
/** One material for all things with the same colour and look. */
export function shared(hex: string, look: Look): Material {
  const k = `${hex}|${look}`;
  let m = materials.get(k);
  if (!m) { if (materials.size > 300) materials.clear(); materials.set(k, (m = materialOf(hex, look))); }
  return m;
}
export const forgetMaterials = () => { for (const m of materials.values()) m.dispose(); materials.clear(); };

/** Whether two states of a thing have the same surface, so that it need not be made again. */
export function sameForm(a: Thing, b: Thing): boolean {
  if (a.kind !== b.kind) return false;
  if (isShape(a) && isShape(b)) return a.size.every((v, i) => v === b.size[i]) && a.edge === b.edge && a.rounds === b.rounds && a.wire === b.wire;
  if (a.kind === 'line' && b.kind === 'line') return a.points === b.points && a.width === b.width && a.straight === b.straight;
  if (a.kind === 'sketch' && b.kind === 'sketch') return a.outline === b.outline && a.pull === b.pull && a.soft === b.soft;
  if (a.kind === 'spun' && b.kind === 'spun') return a.profile === b.profile && a.round === b.round && a.soft === b.soft && a.closed === b.closed;
  if (a.kind === 'label' && b.kind === 'label') return a.text === b.text && a.size === b.size && a.color === b.color && !a.tip === !b.tip && (!a.tip || len(sub(sub(a.tip, a.at), sub(b.tip!, b.at))) < 1e-6);
  if (a.kind === 'lamp' && b.kind === 'lamp') return a.power === b.power && a.color === b.color;
  if (a.kind === 'model' && b.kind === 'model') return a.file === b.file;
  return a.kind === 'group' && b.kind === 'group';
}

/** What one thing looks like, in its own measures. Groups are empty: their things are put in by whoever asks. */
export function bodyOf(t: Thing, kit: Kit, lines: boolean): Object3D[] {
  if (t.kind === 'group' || t.kind === 'odd') return [];
  if (t.kind === 'label') return labelOf(t, kit);
  if (t.kind === 'lamp') {
    const c = kit.hex(t.color ?? 'amber'), l = new PointLight(c, t.power * 90, 0, 1.7), ball = new Mesh(new SphereGeometry(LAMP, 24, 16), new MeshStandardMaterial({ color: 0, emissive: new Hue(c), emissiveIntensity: 1.6 }));
    l.userData.part = 'light';
    return [ball, l];
  }
  if (t.kind === 'model') return modelOf(t, kit);
  const m = new Mesh(geometryOf(solid(t)!), shared(kit.hex(t.color ?? PLAIN), t.look ?? 'matte'));
  m.castShadow = t.look !== 'glass' && t.look !== 'glow';
  m.receiveShadow = t.look !== 'glow';
  return lines && t.kind !== 'line' ? [m, edgesOf(t)] : [m];
}
const EDGE = new LineBasicMaterial({ color: 0x0a141c, transparent: true, opacity: 0.8 });
export function edgesOf(t: Thing): LineSegments {
  const sharp = geometryOf(solid(t, true)!), l = new LineSegments(new EdgesGeometry(sharp, 28), EDGE);
  sharp.dispose();
  l.userData.part = 'lines';
  return l;
}

function modelOf(t: Model, kit: Kit): Object3D[] {
  const m = kit.model(t.file);
  if (typeof m === 'string') {
    // A box of thin lines keeps its place while the file is read, and when it is missing.
    const g = geometryOf(solid({ kind: 'box', id: '', name: '', at: [0, 0, 0], size: [1, 1, 1], edge: 0 })!), l = new LineSegments(new EdgesGeometry(g), new LineBasicMaterial({ color: kit.hex(m === 'gone' ? 'rose' : 'sky') }));
    const hold = new Mesh(g, new MeshBasicMaterial({ transparent: true, opacity: 0.06, depthWrite: false, color: kit.hex(m === 'gone' ? 'rose' : 'sky') }));
    hold.userData.part = l.userData.part = 'missing';
    return [hold, l];
  }
  const own = m.clone();
  own.traverse((o) => { const x = o as Mesh; if (!x.isMesh) return; x.userData.lent = true; x.castShadow = x.receiveShadow = true; if (t.color || t.look) x.material = t.color ? shared(kit.hex(t.color), t.look ?? 'matte') : x.material; });
  return [own];
}

const INCH = 96;
function labelOf(t: Label, kit: Kit): Object3D[] {
  const text = t.text.split('\n').slice(0, 8), px = 44, pad = 20, c = document.createElement('canvas'), x = c.getContext('2d')!, font = `600 ${px}px ${kit.font}`, hex = kit.hex(t.color ?? 'white');
  x.font = font;
  const w = Math.min(4000, Math.ceil(Math.max(...text.map((l) => x.measureText(l).width)) + pad * 2)), row = px * 1.3, h = Math.ceil(row * text.length + pad * 1.1);
  c.width = Math.max(w, INCH); c.height = h;
  const v = c.getContext('2d')!;
  v.fillStyle = 'rgb(7 12 18 / 0.78)';
  v.strokeStyle = hex;
  v.lineWidth = 3;
  v.beginPath(); v.roundRect(1.5, 1.5, c.width - 3, h - 3, 9); v.fill(); v.globalAlpha = 0.7; v.stroke(); v.globalAlpha = 1;
  v.font = font; v.fillStyle = hex; v.textAlign = 'center'; v.textBaseline = 'middle';
  text.forEach((l, i) => v.fillText(l, c.width / 2, pad * 0.55 + row * (i + 0.5)));
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const s = new Sprite(new SpriteMaterial({ map, depthTest: false, transparent: true, toneMapped: false }));
  s.scale.set((c.width / px) * t.size, (h / px) * t.size, 1);
  s.renderOrder = 20;
  s.userData.part = 'words';
  if (!t.tip) return [s];
  const to = sub(t.tip, t.at), hue = new MeshBasicMaterial({ color: hex, toneMapped: false }), r = t.size * 0.035;
  const l = new Mesh(geometryOf(tube([[0, 0, 0], to], [r, r], 6)), hue), dot = new Mesh(new SphereGeometry(r * 3.4, 16, 12), hue);
  dot.position.set(...to);
  l.userData.part = dot.userData.part = 'lead';
  return [l, dot, s];
}
/** Half the width and height of a label's words on their plate, in centimetres. */
export const plateOf = (o: Object3D): [number, number] | null => { const s = o.children.find((c) => c.userData.part === 'words'); return s ? [s.scale.x / 2, s.scale.y / 2] : null; };

export function place(o: Object3D, t: Pick<Thing, 'at' | 'turn'>) { o.position.set(...t.at); o.quaternion.set(...quatOf(t.turn)); }
export function stretchModel(o: Object3D, t: Thing) { if (t.kind === 'model') for (const c of o.children) c.scale.set(...(t.size.map((v) => Math.max(v, 1e-4)) as Vec3)); }

/** The whole drawing at once, for files that go out. Labels and lamps are left out: other programs have no place for them. */
export function treeOf(things: Thing[], kit: Kit): Group {
  const root = new Group();
  for (const t of things) {
    if (t.hidden || t.kind === 'odd' || t.kind === 'label' || t.kind === 'lamp' || (t.kind === 'model' && typeof kit.model(t.file) === 'string')) continue;
    const o = t.kind === 'group' ? treeOf(t.things, kit) : new Group();
    if (t.kind !== 'group') o.add(...bodyOf(t, kit, false));
    if (t.kind === 'group' && !o.children.length) continue;
    o.name = t.name;
    place(o, t);
    stretchModel(o, t);
    root.add(o);
  }
  return root;
}

/** Throw away what only this object used. */
export function drop(o: Object3D) {
  o.traverse((c) => {
    const m = c as Mesh;
    if (c.userData.part === 'words') { const s = (c as Sprite).material; s.map?.dispose(); s.dispose(); return; }
    if (m.geometry && !c.userData.lent) m.geometry.dispose();
  });
}
