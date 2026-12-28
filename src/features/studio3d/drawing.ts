// A 3D drawing on a page: `<Name>.scene.json`, which is the drawing, and `<Name>.scene.png`, which every other program
// can show. How and when they are saved is the same for every kind of drawing: media/drawing.ts.
import type { App } from '../../core/app';
import { PageDrawing, type DrawingKind, type DrawingSource } from '../media/drawing';
import { readScene, writeScene } from './file';
import { EMPTY, seenPoints, type Scene } from './model';

export { readBytes, readText, whyShut } from '../media/drawing';
export const DRAWING = '.scene.json', PICTURE = '.scene.png';
export interface Source extends DrawingSource<Scene> { /** Model files to begin with. */ models?: File[] }

const KIND: DrawingKind<Scene> = {
  type: 'scene', file: DRAWING, picture: PICTURE, called: '3D drawing', empty: EMPTY,
  isEmpty: (s) => !s.things.length,
  much: (s) => s.things.length,
  unseen: (s) => !seenPoints(s).length,
  read: (text) => { const { scene, ...r } = readScene(text); return { ...r, drawing: scene }; },
  write: writeScene,
};
export class Drawing extends PageDrawing<Scene> {
  constructor(app: App, from: Source) { super(app, from, KIND); }
  /** A tall drawing as wide as the page would fill the whole window. The size is in the first bytes of a PNG. */
  protected width(png: Uint8Array) {
    const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
    return { width: v.getUint32(16) < v.getUint32(20) * 1.2 ? 50 : 70 };
  }
  protected blank(empty: boolean) { return empty ? NOTHING : BLANK; }
}
const png = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
/** One clear dot: the picture could not be made on this PC. The page says so. */
export const BLANK = png('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
/** Two clear dots: there is nothing to see in the drawing. */
export const NOTHING = png('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAC0lEQVR42mNggAIAAAkAAWj2z04AAAAASUVORK5CYII=');
