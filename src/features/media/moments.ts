// Notes tied to a moment: `[0:42](files/lecture.mp4#t=42)`. They are ordinary links in the page, and a click on one
// plays that moment.
import { signal } from '@preact/signals';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { momentIn, momentLink } from '../../core/links';
import type { RichEditor } from '../../editor/rich/rich';
import { clock } from './maths';

export interface Moment { at: number; words: string }

/** Goes up when words changed, so the marks on the timelines are looked for again. */
export const wordsSeen = signal(0);

const linkOf = (n: PMNode) => n.marks.find((m) => m.type.name === 'link')?.attrs.href as string | undefined;
/** The moments of one file that are written on this page, in the order of time, with the words beside them. */
export function momentsOf(doc: PMNode, file: string): Moment[] {
  const all = new Map<number, string>();
  doc.descendants((n, _p, parent) => {
    const m = n.isText ? momentIn(linkOf(n) ?? '') : null;
    if (m?.file === file && m.at !== null && !all.has(m.at)) all.set(m.at, (parent?.textContent ?? '').replace(n.text!, '').trim().slice(0, 80));
  });
  return [...all].map(([at, words]) => ({ at, words })).sort((a, b) => a.at - b.at);
}

/** The moment a line starts with. */
function startsAt(item: PMNode, file: string): number | null {
  const first = item.firstChild?.firstChild, m = first?.isText ? momentIn(linkOf(first) ?? '') : null;
  return m?.file === file ? m.at : null;
}

/**
 * Write a moment down and leave the cursor behind it. On an empty line it goes there, so a list grows line by line
 * while the video plays. Otherwise it goes to its place in the list below the video.
 */
export function noteMoment(ed: RichEditor, block: number, file: string, at: number) {
  const { view, state } = ed.editor, s = state.schema, sel = state.selection, tr = state.tr;
  at = Math.floor(at * 10) / 10;
  const words = [s.text(clock(at), [s.marks.link.create({ href: momentLink(file, at) })]), s.text(' ')], long = clock(at).length + 1;
  const { parent } = sel.$from;
  if (view.hasFocus() && sel.empty && parent.type.name === 'paragraph' && !parent.content.size) {
    tr.insert(sel.from, words);
    tr.setSelection(TextSelection.create(tr.doc, sel.from + long));
  } else {
    const item = s.nodes.listItem.create(null, s.nodes.paragraph.create(null, words));
    const after = block + (state.doc.nodeAt(block)?.nodeSize ?? 0), next = state.doc.resolve(after).nodeAfter;
    if (next?.type.name === 'bulletList' && startsAt(next.firstChild!, file) !== null) {
      let pos = after + 1, to = pos + next.content.size;
      next.forEach((li, offset) => { const t = startsAt(li, file); if (t !== null && t > at) to = Math.min(to, pos + offset); });
      tr.insert(to, item);
      pos = to;
      tr.setSelection(TextSelection.create(tr.doc, pos + 2 + long));
    } else {
      tr.insert(after, s.nodes.bulletList.create(null, item));
      tr.setSelection(TextSelection.create(tr.doc, after + 3 + long));
    }
  }
  tr.setStoredMarks([]);
  view.dispatch(tr.scrollIntoView());
  view.focus();
}
