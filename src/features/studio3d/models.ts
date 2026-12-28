// Models from other programs: .glb, .obj and .stl. They are strangers: before anything big happens the file is looked
// over, and nothing in it can load something else. What comes out is only surfaces and colours, in a box of size one.
import {
  Box3, BufferAttribute, BufferGeometry, Group, LoadingManager, Matrix4, Mesh, MeshStandardMaterial, Object3D, Vector3,
  type Material, type MeshPhysicalMaterial, type Texture,
} from 'three';
import { round3, type Vec3 } from './maths';

export type ModelKind = 'glb' | 'obj' | 'stl';
export const MODEL_FILES = '.glb,.obj,.stl';
export const MODEL_LIMITS = { bytes: 64 * 1024 * 1024, triangles: 500_000, nodes: 5000, numbers: 6_000_000, side: 8192, pixels: 64_000_000, deep: 60 };
/** Its message can be shown as it is. */
export class BadModel extends Error {}
export interface Ready { /** Fills a box of size one, around the middle. */ object: Group; /** In centimetres. */ size: Vec3; triangles: number }

export const kindOf = (name: string): ModelKind | null => { const e = name.split('.').pop()?.toLowerCase(); return e === 'glb' || e === 'obj' || e === 'stl' ? e : null; };
const many = (n: number) => { if (n > MODEL_LIMITS.triangles) throw new BadModel(`This model has ${Math.round(n / 1000).toLocaleString('en')},000 triangles. The most this app can show is ${MODEL_LIMITS.triangles / 1000},000. Make it simpler in the program it came from.`); };
const DAMAGED = 'This model file is damaged or cut off.', NOTHING = 'There is no solid shape in this file.';

/** Look a file over before it is opened. Throws a BadModel that says what is wrong. */
export function checkModel(kind: ModelKind, bytes: Uint8Array): void {
  if (bytes.length > MODEL_LIMITS.bytes) throw new BadModel(`This model is bigger than ${MODEL_LIMITS.bytes / 1024 / 1024} MB, which is too big to open.`);
  if (bytes.length < 15) throw new BadModel(DAMAGED);
  if (kind === 'glb') checkGlb(bytes);
}

type Json = Record<string, any>;
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
const count = (v: unknown): number => { if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new BadModel(DAMAGED); return v; };
const PACKED = /draco|meshopt|basisu|quantized_mesh/i;

function checkGlb(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0, true) !== 0x46546c67) throw new BadModel('This is not a .glb model.');
  if (v.getUint32(4, true) !== 2) throw new BadModel('This .glb is of an old kind. Save it again as glTF 2.');
  const size = v.getUint32(12, true);
  if (v.getUint32(8, true) > b.length || size + 20 > b.length || v.getUint32(16, true) !== 0x4e4f534a) throw new BadModel(DAMAGED);
  let j: Json;
  try { j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + size))); } catch { throw new BadModel(DAMAGED); }
  if (!j || typeof j !== 'object') throw new BadModel(DAMAGED);
  if (arr(j.extensionsRequired).some((e) => PACKED.test(String(e)))) throw new BadModel('This model is packed in a way this app cannot open. Save it again without compression.');
  if (arr(j.buffers).some((x) => x?.uri !== undefined)) throw new BadModel('This model needs other files beside it. Save it again as one .glb file.');
  const nodes = arr(j.nodes), accessors = arr(j.accessors);
  if (nodes.length > MODEL_LIMITS.nodes) throw new BadModel('This model is made of too many parts to open.');
  if (accessors.reduce((n, a) => n + count(a?.count), 0) > MODEL_LIMITS.numbers) throw new BadModel('This model is too big to open.');
  const triangles = arr(j.meshes).map((m) => arr(m?.primitives).reduce((n, p) => { const i = p?.indices ?? p?.attributes?.POSITION; return n + (i === undefined ? 0 : count(accessors[i]?.count) / 3); }, 0));
  let all = 0;
  const parents = new Set<unknown>(), go = (i: unknown, deep: number) => {
    const n = nodes[i as number];
    if (!n) return;
    if (parents.has(i) || deep > MODEL_LIMITS.deep) throw new BadModel(DAMAGED); // a part inside itself
    parents.add(i);
    if (n.mesh !== undefined) many((all += triangles[n.mesh] ?? 0));
    for (const c of arr(n.children)) go(c, deep + 1);
  };
  const children = new Set(nodes.flatMap((n) => arr(n?.children) as unknown[]));
  nodes.forEach((_, i) => { if (!children.has(i)) go(i, 0); });
  if (nodes.some((_, i) => !parents.has(i))) throw new BadModel(DAMAGED);
  // A small file can hold a picture that needs all the memory there is.
  const bin = 20 + size + 8;
  let pixels = 0;
  for (const im of arr(j.images)) {
    const view = arr(j.bufferViews)[im?.bufferView];
    if (!view) continue;
    const from = bin + (view.byteOffset ?? 0), s = imageSize(b.subarray(from, from + count(view.byteLength)));
    if (!s) throw new BadModel('This model has a picture on it of a kind this app cannot open. Use PNG or JPEG.');
    if (Math.max(...s) > MODEL_LIMITS.side || (pixels += s[0] * s[1]) > MODEL_LIMITS.pixels) throw new BadModel('The pictures on this model are too big to open.');
  }
}

/** The size a PNG or JPEG says it has, without opening it. */
export function imageSize(b: Uint8Array): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && v.getUint32(0) === 0x89504e47) return [v.getUint32(16), v.getUint32(20)];
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [v.getUint16(i + 7), v.getUint16(i + 5)];
    i += 2 + (m === 1 || (m >= 0xd0 && m <= 0xd8) ? 0 : v.getUint16(i + 2));
  }
  return null;
}

/** Triangles of an .stl, three corners each, in the file's own millimetres. */
export function readStl(b: Uint8Array): Float32Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length >= 84 ? v.getUint32(80, true) : -1;
  let out: Float32Array;
  if (n >= 0 && 84 + n * 50 <= b.length && (84 + n * 50 === b.length || !looksWritten(b))) {
    many(n);
    out = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out[i * 9 + k] = v.getFloat32(84 + i * 50 + 12 + k * 4, true);
  } else {
    if (!looksWritten(b)) throw new BadModel(DAMAGED);
    const l: number[] = [], text = new TextDecoder().decode(b);
    for (const m of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) { l.push(Number(m[1]), Number(m[2]), Number(m[3])); if (l.length % 90_000 === 0) many(l.length / 9); }
    out = new Float32Array(l.slice(0, Math.floor(l.length / 9) * 9));
    many(out.length / 9);
  }
  if (!out.length) throw new BadModel(NOTHING);
  if (!out.every(Number.isFinite)) throw new BadModel(DAMAGED);
  return out;
}
const looksWritten = (b: Uint8Array) => { const t = new TextDecoder().decode(b.subarray(0, 600)); return /^\s*solid\b/i.test(t) && /\bfacet\b|\bendsolid\b/.test(t); };

const plain = () => new MeshStandardMaterial({ color: 0xc3ccd4, roughness: 0.62, metalness: 0.05 });

/** How long one unit of the file is, and what is up in it. Printing programs use millimetres and have Z up. */
const UNITS: Record<ModelKind, Matrix4> = {
  glb: new Matrix4().makeScale(100, 100, 100),
  obj: new Matrix4(),
  stl: new Matrix4().makeRotationX(-Math.PI / 2).scale(new Vector3(0.1, 0.1, 0.1)),
};

export async function readModel(kind: ModelKind, bytes: Uint8Array): Promise<Ready> {
  checkModel(kind, bytes);
  let root: Object3D;
  try {
    if (kind === 'stl') { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(readStl(bytes), 3)); g.computeVertexNormals(); root = new Mesh(g, plain()); }
    else if (kind === 'obj') {
      const text = new TextDecoder().decode(bytes);
      if (!/^\s*v\s/m.test(text)) throw new BadModel('This is not an .obj model.');
      let f = 0;
      for (const m of text.matchAll(/^\s*f\s+(.+)$/gm)) f += Math.max(1, m[1].trim().split(/\s+/).length - 2);
      many(f);
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
      root = new OBJLoader(new LoadingManager()).parse(text.replace(/^\s*mtllib.*$/gm, ''));
    } else {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js'), manager = new LoadingManager();
      // Only what is inside the file. Any other address becomes one that leads nowhere.
      manager.setURLModifier((url) => (url.startsWith('blob:') ? url : 'blob:none'));
      const g = await new GLTFLoader(manager).parseAsync(bytes.slice().buffer, '');
      root = g.scene ?? g.scenes[0];
      if (!root) throw new BadModel(NOTHING);
    }
    return tidy(root, UNITS[kind]);
  } catch (e) { throw e instanceof BadModel ? e : new BadModel(DAMAGED); }
}

/** Only surfaces are kept, each at its place, and the whole fills a box of size one. */
function tidy(root: Object3D, unit: Matrix4): Ready {
  root.updateMatrixWorld(true);
  const object = new Group(), box = new Box3();
  let triangles = 0;
  root.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    const m = o as Mesh, bent = (m as { isSkinnedMesh?: boolean }).isSkinnedMesh || Object.keys(m.geometry.morphAttributes).length > 0, g = new BufferGeometry(), p = m.geometry.getAttribute('position');
    if (!p?.count) return;
    for (const k of ['position', 'normal', 'uv', 'color', 'tangent']) { const a = m.geometry.getAttribute(k); if (a) g.setAttribute(k, a); }
    if (m.geometry.index) g.setIndex(m.geometry.index);
    for (const x of m.geometry.groups) g.addGroup(x.start, x.count, x.materialIndex);
    if (bent) { const at = new Vector3(), n = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) m.getVertexPosition(i, at).toArray(n, i * 3); g.setAttribute('position', new BufferAttribute(n, 3)); g.deleteAttribute('normal'); }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    many((triangles += (g.index ? g.index.count : p.count) / 3));
    const part = new Mesh(g, Array.isArray(m.material) ? m.material.map(calm) : calm(m.material));
    part.matrixAutoUpdate = false;
    part.matrix.copy(m.matrixWorld).premultiply(unit);
    part.updateMatrixWorld(true);
    box.expandByObject(part, true);
    object.add(part);
  });
  if (!object.children.length || box.isEmpty()) throw new BadModel(NOTHING);
  const size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3());
  if (![...size.toArray(), ...mid.toArray()].every(Number.isFinite) || !(size.length() > 0)) throw new BadModel(DAMAGED);
  const fit = new Matrix4().makeScale(1 / (size.x || 1), 1 / (size.y || 1), 1 / (size.z || 1)).multiply(new Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z));
  for (const c of object.children) { c.matrix.premultiply(fit); c.matrixWorldNeedsUpdate = true; }
  object.updateMatrixWorld(true);
  return { object, size: size.toArray() as Vec3, triangles: Math.round(triangles) };
}
/** Materials that would need the scene drawn twice, or that are no surface, become simple ones. */
function calm(m: Material): Material {
  const s = m as MeshPhysicalMaterial;
  if (!s.isMeshStandardMaterial) { const n = plain(), c = m as unknown as { color?: typeof n.color; map?: Texture | null; vertexColors?: boolean }; if (c.color) n.color.copy(c.color); n.map = c.map ?? null; n.vertexColors = !!c.vertexColors; return n; }
  if (s.isMeshPhysicalMaterial && s.transmission > 0) { s.transmission = 0; s.transparent = true; s.opacity = Math.min(s.opacity, 0.4); s.depthWrite = false; }
  return s;
}

/** A model that would be far too big or too small beside a drawing is brought to a size you can see. */
export function sizeToFit(size: Vec3): { size: Vec3; changed: boolean } {
  const big = Math.max(...size), f = big > 40 || big < 0.8 ? 8 / big : 1;
  return { size: round3(size.map((v) => Math.max(v * f, 0.01)) as Vec3), changed: f !== 1 };
}
