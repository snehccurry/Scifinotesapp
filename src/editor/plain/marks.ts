// What stands out in a plain page: tags, `[[Title]]` and web addresses, and the places that match what is searched.
import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { findAll, FIND_LIMIT, finder, sameQuery, toMatch, type FindQuery, type Span } from '../../core/find';
import { tagsIn } from '../../core/words';
import type { FindState, PageContext } from '../types';

export interface Spot extends Span { href: string; kind: 'tag' | 'page' | 'web' }
/** Tags and links in one line. */
export function spots(line: string): Spot[] {
  const out: Spot[] = [];
  for (const m of line.matchAll(/\[\[[^[\]\n]+\]\]/g)) out.push({ from: m.index, to: m.index + m[0].length, href: m[0], kind: 'page' });
  for (const m of line.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    const url = m[0].replace(/[.,;:!?]+$/, '').replace(/\)+$/, (c) => (m[0].includes('(') ? c : ''));
    out.push({ from: m.index, to: m.index + url.length, href: url, kind: 'web' });
  }
  const taken = [...out];
  for (const t of tagsIn(line, true)) if (!taken.some((x) => t.from < x.to && t.to > x.from)) out.push({ from: t.from, to: t.to, href: `#${t.tag}`, kind: 'tag' });
  return out.sort((a, b) => a.from - b.from);
}
export function spotAt(state: EditorState, pos: number): Spot | null {
  const line = state.doc.lineAt(pos);
  return spots(line.text).find((s) => line.from + s.from <= pos && pos <= line.from + s.to) ?? null;
}

const again = StateEffect.define<null>();
export const redrawLinks = again.of(null);
export const linkMarks = (page: PageContext) => ViewPlugin.fromClass(class {
  marks: DecorationSet;
  constructor(view: EditorView) { this.marks = this.draw(view); }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || u.transactions.some((t) => t.effects.some((e) => e.is(again)))) this.marks = this.draw(u.view);
  }
  draw(view: EditorView) {
    const out = [];
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to; ) {
        const line = view.state.doc.lineAt(pos);
        for (const s of spots(line.text)) {
          const cls = s.kind === 'tag' ? 'tag-word' : s.kind === 'page' && !page.target(s.href) ? 'plain-link is-missing' : 'plain-link';
          out.push(Decoration.mark({ class: cls, attributes: { title: 'Ctrl+click to open' } }).range(line.from + s.from, line.from + s.to));
        }
        pos = line.to + 1;
      }
    }
    return Decoration.set(out, true);
  }
}, { decorations: (v) => v.marks });

interface Found { q: FindQuery | null; spans: Span[]; at: number; marks: DecorationSet }
const setFound = StateEffect.define<{ q?: FindQuery | null; at?: number }>();
const NONE: Found = { q: null, spans: [], at: -1, marks: Decoration.none };
const lit = Decoration.mark({ class: 'found' }), now = Decoration.mark({ class: 'found is-now' });

export const findField = StateField.define<Found>({
  create: () => NONE,
  update(v, tr) {
    const e = tr.effects.find((x) => x.is(setFound))?.value as { q?: FindQuery | null; at?: number } | undefined;
    const q = e?.q !== undefined ? e.q : v.q;
    if (!q?.text) return v.q ? NONE : v;
    const spans = tr.docChanged || e?.q !== undefined ? findAll(tr.newDoc.toString(), finder(q)!) : v.spans;
    let at = e?.at ?? v.at;
    if (tr.docChanged && e?.at === undefined && v.at >= 0) {
      const old = tr.changes.mapPos(v.spans[v.at]?.from ?? 0);
      at = spans.findIndex((s) => s.from >= old);
    }
    at = Math.min(at, spans.length - 1);
    if (spans === v.spans && at === v.at) return v;
    return { q, spans, at, marks: Decoration.set(spans.map((s, i) => (i === at ? now : lit).range(s.from, s.to))) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.marks),
});

/** Light one match up and bring it into view. The cursor goes behind it, so the next letter does not replace it. */
const light = (view: EditorView, at: number, q?: FindQuery, go = true): FindState => {
  view.dispatch({ effects: setFound.of(q ? { q, at } : { at }) });
  const f = view.state.field(findField), s = f.spans[f.at];
  if (s) view.dispatch({ ...(go && { selection: { anchor: s.to } }), effects: EditorView.scrollIntoView(s.from, { y: 'center' }) });
  return { count: f.spans.length, at: f.at + 1 };
};
export function find(view: EditorView, q: FindQuery | null, stay = false): FindState {
  if (!q?.text) {
    view.dispatch({ effects: setFound.of({ q: null }) });
    return { count: 0, at: 0 };
  }
  const was = view.state.field(findField), lit = was.spans[was.at], { from, to } = view.state.selection.main;
  if (sameQuery(was.q, q)) return stateOf(view); // a match may be lit that someone chose
  // More letters of the same word: it is still the one the cursor stands behind.
  const spans = findAll(view.state.doc.toString(), finder(q)!);
  return light(view, stay || !spans.length ? -1 : toMatch(spans, -1, 'next', lit?.to === to ? lit.from : from), q, false);
}
export function findGo(view: EditorView, to: 'next' | 'previous' | number): FindState {
  const { spans, at } = view.state.field(findField);
  if (!spans.length) return { count: 0, at: 0 };
  return light(view, toMatch(spans, at, to, view.state.selection.main.from));
}
export function stateOf(view: EditorView): FindState {
  const { spans, at } = view.state.field(findField);
  return { count: spans.length, at: at + 1 };
}
export function replace(view: EditorView, by: string): FindState {
  const { spans, at } = view.state.field(findField), s = spans[at];
  if (!s) return findGo(view, 'next');
  view.dispatch({ changes: { from: s.from, to: s.to, insert: by }, selection: { anchor: s.from + by.length }, userEvent: 'input.replace' });
  const next = view.state.field(findField).spans;
  return light(view, next.length ? Math.max(0, next.findIndex((x) => x.from >= s.from + by.length)) : -1);
}
export function replaceAll(view: EditorView, by: string): number {
  const { q, spans } = view.state.field(findField);
  if (!q?.text) return 0;
  // The marks stop at a limit, the replacing does not.
  const all = spans.length >= FIND_LIMIT ? findAll(view.state.doc.toString(), finder(q)!, Infinity) : spans;
  if (all.length) view.dispatch({ changes: all.map((s) => ({ from: s.from, to: s.to, insert: by })), userEvent: 'input.replace.all' });
  return all.length;
}
