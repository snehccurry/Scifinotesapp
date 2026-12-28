// Find and replace in a page. Each paragraph, heading, cell or code block is searched as one piece of text,
// so words are found even when half of them are bold.
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { findAll, FIND_LIMIT, finder, sameQuery, toMatch, type FindQuery, type Span } from '../../core/find';
import type { FindState } from '../types';

interface State { q: FindQuery | null; spans: Span[]; at: number; marks: DecorationSet }
const NONE: State = { q: null, spans: [], at: -1, marks: DecorationSet.empty };
export const findPlugin = new PluginKey<State>('find');

/** One letter for everything that is not text, so places in the text are places in the page. */
const textOf = (n: PMNode) => n.textBetween(0, n.content.size, null, (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '￼'));
export function spansIn(doc: PMNode, q: FindQuery): Span[] {
  const re = finder(q), out: Span[] = [];
  if (!re) return out;
  doc.descendants((n, pos) => {
    if (!n.isTextblock || out.length >= FIND_LIMIT) return out.length < FIND_LIMIT;
    for (const s of findAll(textOf(n), re, FIND_LIMIT - out.length)) out.push({ from: pos + 1 + s.from, to: pos + 1 + s.to });
    return false;
  });
  return out;
}
const draw = (doc: PMNode, spans: Span[], at: number) => DecorationSet.create(doc, spans.map((s, i) => Decoration.inline(s.from, s.to, { class: i === at ? 'found is-now' : 'found' })));

export const findMarks = () => new Plugin<State>({
  key: findPlugin,
  state: {
    init: () => NONE,
    apply(tr, now) {
      const next = tr.getMeta(findPlugin) as { q?: FindQuery | null; at?: number } | undefined;
      const q = next?.q !== undefined ? next.q : now.q;
      if (!q) return NONE;
      const spans = tr.docChanged || next?.q !== undefined ? spansIn(tr.doc, q) : now.spans;
      let at = next?.at ?? now.at;
      if (tr.docChanged && next?.at === undefined && now.at >= 0) {
        const old = tr.mapping.map(now.spans[now.at]?.from ?? 0);
        at = spans.findIndex((s) => s.from >= old);
      }
      at = Math.min(at, spans.length - 1);
      return tr.docChanged || spans !== now.spans || at !== now.at ? { q, spans, at, marks: draw(tr.doc, spans, at) } : now;
    },
  },
  props: { decorations: (s) => findPlugin.getState(s)?.marks },
});

export const stateOf = (view: EditorView): FindState => { const s = findPlugin.getState(view.state)!; return { count: s.spans.length, at: s.at + 1 }; };

export function find(view: EditorView, q: FindQuery | null, stay = false): FindState {
  if (!q?.text) {
    view.dispatch(view.state.tr.setMeta(findPlugin, { q: null }));
    return { count: 0, at: 0 };
  }
  const was = findPlugin.getState(view.state)!, lit = was.spans[was.at], { from, to } = view.state.selection;
  if (sameQuery(was.q, q)) return stateOf(view); // a match may be lit that someone chose
  // More letters of the same word: it is still the one the cursor stands behind.
  const spans = spansIn(view.state.doc, q);
  return light(view, q, stay || !spans.length ? -1 : toMatch(spans, -1, 'next', lit?.to === to ? lit.from : from), spans, false);
}
/** Light one match up and bring it into view, without taking the focus. The cursor goes behind it, so the next letter does not replace it. */
function light(view: EditorView, q: FindQuery | undefined, at: number, spans = findPlugin.getState(view.state)!.spans, go = true): FindState {
  const tr = view.state.tr.setMeta(findPlugin, { ...(q ? { q } : {}), at }), s = spans[at];
  if (s && go) tr.setSelection(TextSelection.create(tr.doc, s.to));
  view.dispatch(tr);
  if (s) (view.dom.querySelector('.found.is-now') ?? view.domAtPos(s.from).node.parentElement)?.scrollIntoView?.({ block: 'center' });
  return stateOf(view);
}
export function findGo(view: EditorView, to: 'next' | 'previous' | number): FindState {
  const { spans, at } = findPlugin.getState(view.state)!;
  if (!spans.length) return { count: 0, at: 0 };
  return light(view, undefined, toMatch(spans, at, to, view.state.selection.from));
}
export function replace(view: EditorView, by: string): FindState {
  const { spans, at } = findPlugin.getState(view.state)!, s = spans[at];
  if (!s) return findGo(view, 'next');
  const tr = view.state.tr.insertText(by, s.from, s.to);
  tr.setSelection(TextSelection.create(tr.doc, s.from + by.length)); // on to the next one, never into what was just written
  view.dispatch(tr);
  const now = findPlugin.getState(view.state)!, i = now.spans.findIndex((x) => x.from >= s.from + by.length);
  return light(view, undefined, now.spans.length ? Math.max(0, i) : -1);
}
export function replaceAll(view: EditorView, by: string): number {
  const { q, spans } = findPlugin.getState(view.state)!;
  if (!q) return 0;
  // The marks stop at a limit, the replacing does not.
  let list = spans, n = 0;
  const tr = view.state.tr, re = finder(q)!;
  if (list.length >= FIND_LIMIT) {
    list = [];
    view.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      list.push(...findAll(textOf(node), re, Infinity).map((s) => ({ from: pos + 1 + s.from, to: pos + 1 + s.to })));
      return false;
    });
  }
  for (const s of [...list].reverse()) { tr.insertText(by, s.from, s.to); n++; }
  if (n) view.dispatch(tr);
  return n;
}
