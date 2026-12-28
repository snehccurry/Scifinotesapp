// A drawing as a file for other programs: .glb with its colours, .stl for printing.
import { Matrix4, Mesh, Vector3, type BufferGeometry, type Group } from 'three';
import { treeOf, type Kit } from './objects';
import type { Scene } from './model';

export class NothingToExport extends Error { constructor() { super('There is nothing solid in this drawing yet.'); } }

function solidsOf(s: Scene, kit: Kit, unit: Matrix4): Group {
  const root = treeOf(s.things, kit);
  let any = false;
  root.traverse((o) => { any ||= !!(o as Mesh).isMesh; });
  if (!any) throw new NothingToExport();
  unit.decompose(root.position, root.quaternion, root.scale);
  root.updateMatrixWorld(true);
  return root;
}

/** One .glb file. Its unit is the metre, as the format says, so 1 cm is 0.01. */
export async function toGlb(s: Scene, kit: Kit, name: string): Promise<Uint8Array> {
  const root = solidsOf(s, kit, new Matrix4().makeScale(0.01, 0.01, 0.01)), { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  root.name = name;
  root.traverse((o) => { o.userData = {}; });
  return new Uint8Array((await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: false })) as ArrayBuffer);
}

/** One binary .stl file, in millimetres and with Z up, which is what printing programs expect. It has no colours. */
export function toStl(s: Scene, kit: Kit): Uint8Array {
  const root = solidsOf(s, kit, new Matrix4().makeRotationX(Math.PI / 2).scale(new Vector3(10, 10, 10))), parts: { g: BufferGeometry; m: Matrix4 }[] = [];
  root.traverse((o) => { if ((o as Mesh).isMesh) parts.push({ g: (o as Mesh).geometry, m: o.matrixWorld }); });
  const n = parts.reduce((t, { g }) => t + Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3), 0);
  const out = new Uint8Array(84 + n * 50), v = new DataView(out.buffer), p = [new Vector3(), new Vector3(), new Vector3()], a = new Vector3(), b = new Vector3();
  out.set(new TextEncoder().encode('Made with Sci-fi Notes. Millimetres, Z is up.'));
  let at = 84, made = 0;
  for (const { g, m } of parts) {
    const pos = g.getAttribute('position'), l = g.index ? g.index.count : pos.count;
    for (let i = 0; i + 2 < l; i += 3) {
      for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(pos, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(m);
      const t = a.subVectors(p[1], p[0]).cross(b.subVectors(p[2], p[0]));
      if (t.lengthSq() < 1e-16) continue; // no surface at all
      t.normalize();
      for (const q of [t, ...p]) for (const c of [q.x, q.y, q.z]) { v.setFloat32(at, Math.round(c * 1e5) / 1e5 + 0, true); at += 4; } // corners that meet stay equal
      at += 2;
      made++;
    }
  }
  v.setUint32(80, made, true);
  return out.slice(0, at);
}
