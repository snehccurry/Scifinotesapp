// @vitest-environment happy-dom
// Models in and out, with shapes whose measures are known, and files that mean harm.
import { Box3, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { NothingToExport, toGlb, toStl } from '../../src/features/studio3d/export';
import { around, type Vec3 } from '../../src/features/studio3d/maths';
import { EMPTY, group, insert, setFlag, turn, type NewThing } from '../../src/features/studio3d/model';
import { BadModel, checkModel, imageSize, kindOf, MODEL_LIMITS, readModel, readStl, sizeToFit, type ModelKind } from '../../src/features/studio3d/models';
import type { Kit } from '../../src/features/studio3d/objects';

const HEX: Record<string, string> = { cyan: '#3ff0ff', rose: '#ff8fb1', sky: '#7cc4ff' };
const kit: Kit = { hex: (c) => HEX[c] ?? c, font: 'sans-serif', model: () => 'gone' };
const make = (...t: NewThing[]) => insert(EMPTY, t).scene;
const box = (size: Vec3, more = {}): NewThing => ({ kind: 'box', at: [0, size[1] / 2, 0], size, edge: 0, ...more });
const text = (s: string) => new TextEncoder().encode(s);
const near = (a: readonly number[], b: readonly number[], by = 2) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], by));
const holds = (t: Float32Array) => { let v = 0; for (let i = 0; i < t.length; i += 9) v += new Vector3(t[i], t[i + 1], t[i + 2]).dot(new Vector3(t[i + 3], t[i + 4], t[i + 5]).cross(new Vector3(t[i + 6], t[i + 7], t[i + 8]))); return v / 6; };
const refuses = async (kind: ModelKind, b: Uint8Array, why: RegExp) => { await expect(readModel(kind, b)).rejects.toThrow(BadModel); await expect(readModel(kind, b)).rejects.toThrow(why); };

/** A .glb with this inside. */
function glb(json: unknown, bin = new Uint8Array(0)): Uint8Array {
  const j = text(typeof json === 'string' ? json : JSON.stringify(json)), jl = Math.ceil(j.length / 4) * 4, bl = Math.ceil(bin.length / 4) * 4, out = new Uint8Array(20 + jl + 8 + bl).fill(32), v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, jl, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  out.set(j, 20);
  v.setUint32(20 + jl, bl, true); v.setUint32(24 + jl, 0x004e4942, true);
  out.set(bin, 28 + jl);
  return out;
}

describe('.glb', () => {
  it('goes out and comes back with the same size, place and colour', async () => {
    const s = make(box([2, 3, 4], { color: 'cyan', look: 'metal' }), { kind: 'ball', at: [10, 1, 0], size: [2, 2, 2], color: 'rose' }), b = await toGlb(s, kit, 'Two things');
    checkModel('glb', b);
    const m = await readModel('glb', b);
    near(m.size, [12, 3, 4]);
    const parts = m.object.children as Mesh[];
    expect(parts).toHaveLength(2);
    expect(parts.map((p) => (p.material as MeshStandardMaterial).color.getHexString())).toEqual(['3ff0ff', 'ff8fb1']);
    expect((parts[0].material as MeshStandardMaterial).metalness).toBe(1);
    const whole = new Box3().setFromObject(m.object);
    near([...whole.min.toArray(), ...whole.max.toArray()], [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5], 4);
    near([new Box3().setFromObject(parts[0], true).max.x], [-0.5 + 2 / 12], 4);
  });
  it('is in metres, as the format says, and leaves out hidden things, labels and lamps', async () => {
    const s = setFlag(make(box([2, 2, 2]), box([50, 50, 50]), { kind: 'label', at: [0, 9, 0], text: 'Top', size: 1 }, { kind: 'lamp', at: [0, 90, 0], power: 1 }), ['t2'], 'hidden', true), b = await toGlb(s, kit, 'X');
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js'), g = await new GLTFLoader().parseAsync(b.slice().buffer as ArrayBuffer, '');
    near(new Box3().setFromObject(g.scene, true).getSize(new Vector3()).toArray(), [0.02, 0.02, 0.02], 6);
    await expect(toGlb(EMPTY, kit, 'X')).rejects.toThrow(NothingToExport);
  });
  it('keeps groups in their place', async () => {
    const a = make(box([2, 2, 2]), box([2, 2, 2], { at: [6, 1, 0] })), g = group(a, ['t1', 't2'])!, s = turn(g.scene, [g.id], around([0, 1, 0], 90)), m = await readModel('glb', await toGlb(s, kit, 'X'));
    near(m.size, [2, 2, 8]);
  });
  it('is refused when it is damaged, asks for other files, or is packed', async () => {
    const good = await toGlb(make(box([2, 2, 2])), kit, 'X');
    await refuses('glb', good.slice(0, 300), /damaged/);
    await refuses('glb', good.slice(0, 9), /damaged/);
    await refuses('glb', text('this is only a letter to a friend'), /not a \.glb/);
    await refuses('glb', glb('{"nodes": ['), /damaged/);
    await refuses('glb', glb({ asset: { version: '2.0' }, buffers: [{ uri: 'https://example.com/x.bin', byteLength: 4 }] }), /other files/);
    await refuses('glb', glb({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }), /without compression/);
    await refuses('glb', glb({ asset: { version: '2.0' }, scenes: [{ nodes: [] }], scene: 0 }), /no solid shape/);
    await refuses('glb', glb({ asset: { version: '2.0' } }), /^There is no solid shape in this file\.$/);
    const cut = JSON.parse(new TextDecoder().decode(good.subarray(20, 20 + new DataView(good.buffer).getUint32(12, true))));
    cut.accessors[0].count = 9999;
    await refuses('glb', glb(cut, good.slice(28 + new DataView(good.buffer).getUint32(12, true))), /damaged/);
  });
  it('is refused when it would fill the memory', async () => {
    const mesh = { accessors: [{ count: 3_000_000, componentType: 5126, type: 'VEC3' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] };
    await refuses('glb', glb({ ...mesh, nodes: [{ mesh: 0 }] }), /1,000,000 triangles/);
    // One small shape, used thousands of times.
    const lots = { accessors: [{ count: 3000 }], meshes: mesh.meshes, nodes: Array.from({ length: 900 }, () => ({ mesh: 0 })) };
    await refuses('glb', glb(lots), /triangles/);
    await refuses('glb', glb({ nodes: Array(6000).fill({}) }), /too many parts/);
    await refuses('glb', glb({ nodes: [{ children: [1] }, { children: [0] }] }), /damaged/);
    await refuses('glb', glb({ nodes: [{ children: [1, 1] }, {}] }), /damaged/);
    await refuses('glb', glb({ accessors: Array(9).fill({ count: 900_000 }) }), /too big/);
    const png = new Uint8Array(40); new DataView(png.buffer).setUint32(0, 0x89504e47); new DataView(png.buffer).setUint32(16, 60_000); new DataView(png.buffer).setUint32(20, 60_000);
    await refuses('glb', glb({ images: [{ bufferView: 0, mimeType: 'image/png' }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 40 }] }, png), /pictures on this model are too big/);
    expect(() => checkModel('stl', { length: MODEL_LIMITS.bytes + 1 } as Uint8Array)).toThrow(/64 MB/);
  });
  it('reads the size of pictures', () => {
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 11, 8, 0, 100, 1, 44, 1, 1, 1]))).toEqual([300, 100]);
    expect(imageSize(text('GIF89a and more words here'))).toBeNull();
  });
});

describe('.stl', () => {
  it('goes out in millimetres with Z up, closed and with the right volume', async () => {
    const b = toStl(make(box([2, 3, 4])), kit), t = readStl(b);
    expect(t.length).toBe(12 * 9);
    expect(holds(t)).toBeCloseTo(20 * 30 * 40, 2);
    const z = t.filter((_, i) => i % 3 === 2);
    expect([Math.min(...z), Math.max(...z)]).toEqual([0, 30]);
    const m = await readModel('stl', b);
    near(m.size, [2, 3, 4]);
    expect(m.triangles).toBe(12);
    // Which side is which: a ramp is high on the right, and still is after going out and coming back.
    const ramp = (await readModel('stl', toStl(make({ kind: 'wedge', at: [0, 1, 0], size: [4, 2, 2], edge: 0 }), kit))).object.children[0] as Mesh, p = ramp.geometry.getAttribute('position'), v = new Vector3();
    const right: number[] = [], left: number[] = [];
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(ramp.matrix); (v.x > 0 ? right : left).push(v.y); }
    near([Math.max(...right), Math.max(...left)], [0.5, -0.5], 4);
  });
  it('comes in as text too, and is refused when it is damaged', async () => {
    const f = (a: string, b: string, c: string) => `facet normal 0 0 0\n outer loop\n  vertex ${a}\n  vertex ${b}\n  vertex ${c}\n endloop\nendfacet\n`;
    const m = await readModel('stl', text(`solid thing\n${f('0 0 0', '10 0 0', '0 10 0')}${f('0 0 0', '0 10 0', '0 0 2e1')}endsolid thing`));
    near(m.size, [1, 2, 1]);
    const b = toStl(make(box([2, 3, 4])), kit);
    await refuses('stl', b.slice(0, 400), /damaged/);
    new DataView(b.buffer).setFloat32(100, NaN, true);
    await refuses('stl', b, /damaged/);
    await refuses('stl', text('solid empty of everything\nendsolid empty'), /no solid shape/);
    const huge = new Uint8Array(84 + 50 * 501_000); new DataView(huge.buffer).setUint32(80, 501_000, true);
    await refuses('stl', huge, /triangles/);
  });
});

describe('.obj', () => {
  it('comes in, one unit for one centimetre, without looking for its other files', async () => {
    const m = await readModel('obj', text('mtllib http://example.com/a.mtl\nv 0 0 0\nv 4 0 0\nv 4 2 0\nv 0 2 0\nv 0 0 1\nusemtl red\nf 1 2 3 4\nf 1 2 5\n'));
    near(m.size, [4, 2, 1]);
    expect(m.triangles).toBe(3);
    await refuses('obj', text('a letter without any points in it'), /not an \.obj/);
    await refuses('obj', text('v 0 0 0\nv 1 1 1\nv 2 2 2\n'), /no solid shape/);
  });
});

describe('models in a drawing', () => {
  it('knows its files by name, and brings far too big or small ones to a size you can see', () => {
    expect([kindOf('a.GLB'), kindOf('b.x.stl'), kindOf('c.fbx'), kindOf('glb')]).toEqual(['glb', 'stl', null, 'glb']);
    expect(sizeToFit([400, 100, 200])).toEqual({ size: [8, 2, 4], changed: true });
    expect(sizeToFit([0.02, 0.01, 0])).toEqual({ size: [8, 4, 0.01], changed: true });
    expect(sizeToFit([6, 3, 2])).toEqual({ size: [6, 3, 2], changed: false });
  });
  it('goes out again inside a drawing, with the size it has there', async () => {
    const m = await readModel('stl', toStl(make(box([2, 3, 4])), kit)), has: Kit = { ...kit, model: () => m.object as Group };
    const back = await readModel('glb', await toGlb(make({ kind: 'model', at: [0, 0, 0], size: [1, 6, 1], file: 'a.stl', color: 'rose' }), has, 'X'));
    near(back.size, [1, 6, 1]);
    expect(((back.object.children[0] as Mesh).material as MeshStandardMaterial).color.getHexString()).toBe('ff8fb1');
  });
});
