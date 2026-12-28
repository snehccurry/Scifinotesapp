// An ink drawing on a page: `<Name>.ink.json`, which is the drawing, and `<Name>.ink.svg`, which every other program can
// show. It is a block of its own, or it lies over a picture: then the picture's block names it, and the picture's file
// is never touched.
import type { App } from '../../core/app';
import type { Embed } from '../../format/embed';
import { PageDrawing, type DrawingKind, type DrawingSource } from '../media/drawing';
import { svgOf } from './draw';
import { readInk, writeInk } from './file';
import { EMPTY, strokesOf, type Ink } from './model';

export const DRAWING = '.ink.json', PICTURE = '.ink.svg';
/** The picture that belongs to a drawing's file. */
export const pictureOf = (file: string) => file.replace(/\.json$/i, '.svg');
export const inkOf = (e: Embed) => (typeof e.data.ink === 'string' ? e.data.ink : null);
export interface Source extends DrawingSource<Ink> {
  /** The picture under it: its file, its size, and the how manieth block with this file it is. */
  over?: { src: string; w: number; h: number; nth: number };
}

export const lookOf = (d: Ink, name?: string) => new Blob([svgOf(d, name)], { type: 'image/svg+xml' });
const KIND: DrawingKind<Ink> = {
  type: 'ink', file: DRAWING, picture: PICTURE, called: 'Ink drawing', empty: EMPTY, eager: true,
  isEmpty: (d) => !d.strokes.length,
  // How long all lines are together: a line that is rubbed through becomes two, and still that is less.
  much: (d) => strokesOf(d).reduce((sum, { at }) => at.reduce((n, _v, i) => (i % 2 || i < 2 ? n : n + Math.hypot(at[i] - at[i - 2], at[i + 1] - at[i - 1])), sum + 1), 0),
  read: readInk,
  write: writeInk,
};
export class InkFile extends PageDrawing<Ink> {
  constructor(app: App, private at: Source) {
    super(app, at, KIND);
    this.picture = async () => lookOf(this.latest, this.name.value);
  }
  private get over() { return this.at.over; }
  protected shows(e: Embed, file: string) { return this.over && e.type === 'image' ? e.data.ink === file : super.shows(e, file); }
  protected facts() { return this.over ? { data: { ink: this.file! } } : super.facts(); }
  protected async putDown(picture: Uint8Array) {
    const o = this.over;
    let n = -1;
    if (!o || !(await this.blocks((e) => e.type === 'image' && e.src === o.src && ++n === o.nth, () => this.facts()))) await super.putDown(picture);
  }
  protected without(e: Embed) { return e.type === 'image' ? { data: { ink: undefined } } : null; }
  /** Ink that was wiped off a picture is gone from it. */
  protected takesBack(last: Ink) { return this.over ? !last.strokes.length && !this.readOnly : super.takesBack(last); }
  protected blank() { return new TextEncoder().encode(svgOf(EMPTY)); }
}
