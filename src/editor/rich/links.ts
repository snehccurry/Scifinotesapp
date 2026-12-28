// Links to pages and websites, `[[Title]]`, and #tags. What happens on a click is decided by a feature (hooks.ts).
import { InputRule, Node } from '@tiptap/core';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { isPageLink } from '../../core/links';
import { cleanName } from '../../core/names';
import { tagsIn, unescapeUrl } from '../../core/words';
import type { PageContext } from '../types';

/** `[[Title]]` from another app, or typed for a page that does not exist yet. Kept as it is. */
export const Wiki = Node.create<{ page: PageContext | null }>({
  name: 'wiki',
  group: 'inline',
  inline: true,
  atom: true,
  addOptions: () => ({ page: null }),
  addAttributes: () => ({ source: { default: '', rendered: false } }),
  parseHTML: () => [{ tag: 'span[data-wiki]', getAttrs: (el) => (/^\[\[[^[\]\n]+\]\]$/.test(el.dataset.wiki ?? '') ? { source: el.dataset.wiki } : false) }],
  renderHTML: ({ node }) => ['span', { class: 'wiki', 'data-wiki': node.attrs.source }, String(node.attrs.source).slice(2, -2).split('|').pop()!],
  renderText: ({ node }) => node.attrs.source,
  addInputRules() {
    const { page } = this.options;
    return [new InputRule({
      find: /\[\[([^[\]\n]+)\]\]$/,
      handler: ({ state, range, match }) => {
        const to = page?.target(match[0]), title = match[1].split('|').pop()!.trim();
        if (!title) return null;
        const link = to && state.schema.marks.link.create({ href: page!.address(to) });
        state.tr.replaceWith(range.from, range.to, link ? state.schema.text(title, [link]) : state.schema.nodes.wiki.create({ source: match[0] }));
        if (link) state.tr.removeStoredMark(link); // what is typed next is not part of it
      },
    }), new InputRule({ // `[words](https://...)`, typed the Markdown way
      find: /(?<!!)\[([^[\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s()]+)\)$/,
      handler: ({ state, range, match }) => {
        const link = state.schema.marks.link.create({ href: match[2] });
        state.tr.replaceWith(range.from, range.to, state.schema.text(match[1], [link])).removeStoredMark(link);
      },
    })];
  },
});

export const linkPlugin = new PluginKey<DecorationSet>('links');

function marksOn(doc: PMNode, page: PageContext | null): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((n, pos) => {
    if (n.type.name === 'codeBlock') return false;
    if (n.type.name === 'wiki' && page && !page.target(n.attrs.source)) out.push(Decoration.node(pos, pos + 1, { class: 'is-missing' }));
    if (!n.isTextblock) return true;
    n.forEach((c, at) => {
      if (!c.isText) return;
      const link = c.marks.find((m) => m.type.name === 'link'), from = pos + 1 + at;
      if (link) {
        if (page && isPageLink(link.attrs.href) && !page.target(link.attrs.href)) out.push(Decoration.inline(from, from + c.nodeSize, { class: 'is-missing' }));
      } else if (c.text!.includes('#') && !c.marks.some((m) => m.type.name === 'code')) {
        // The letter before decides whether it is a tag, also when it is in another style.
        const before = n.textBetween(Math.max(0, at - 1), at, null, ' ');
        for (const t of tagsIn(before + c.text!)) if (t.from >= before.length) out.push(Decoration.inline(from + t.from - before.length, from + t.to - before.length, { class: 'tag-word' }));
      }
    });
    return true;
  });
  return DecorationSet.create(doc, out);
}

/** Tags get their colour, and links to pages that are gone look like it. Asked again with `setMeta(linkPlugin, true)`. */
export const linkMarks = (page: PageContext | null) => new Plugin({
  key: linkPlugin,
  state: {
    init: (_c, s: EditorState) => marksOn(s.doc, page),
    apply: (tr, now) => (tr.docChanged || tr.getMeta(linkPlugin) ? marksOn(tr.doc, page) : now),
  },
  props: { decorations: (s) => linkPlugin.getState(s) },
});

/**
 * Words of links that were simply the other page's title follow it to its new title. The old one is known from the
 * address, which is only written fresh on the next save. Gives the pieces to change, last first.
 */
export function renamed(doc: PMNode, page: PageContext): { from: number; to: number; text: string; marks: readonly Mark[] }[] {
  const out: { from: number; to: number; text: string; marks: readonly Mark[] }[] = [];
  doc.descendants((n, pos, parent, i) => {
    const link = n.isText && n.marks.find((m) => m.type.name === 'link');
    if (!link || !isPageLink(link.attrs.href) || !/#p=/.test(link.attrs.href)) return;
    const near = [parent!.maybeChild(i - 1), parent!.maybeChild(i + 1)];
    if (near.some((x) => x?.marks.some((m) => m.eq(link)))) return; // only when the title is one piece
    const to = page.target(link.attrs.href);
    const was = unescapeUrl(link.attrs.href.split('#')[0]).split('/').filter((x) => x && x.toLowerCase() !== 'page.md').at(-1)?.replace(/\.txt$/i, '');
    if (to && was && to.title !== n.text && cleanName(n.text!) === was) out.push({ from: pos, to: pos + n.nodeSize, text: to.title, marks: n.marks.map((m) => (m === link ? m.type.create({ ...m.attrs, href: page.address(to) }) : m)) });
  });
  return out.reverse();
}

/** Links to a page get its address as it is now, with the id it was just given. `was` is an address or a `[[Title]]`. */
export function readdress(view: EditorView, was: string, href: string, title: string) {
  const { state } = view, tr = state.tr;
  const all: { from: number; to: number; marks: readonly Mark[]; text: string }[] = [];
  state.doc.descendants((n, pos) => {
    if (n.type.name === 'wiki' && n.attrs.source === was) all.push({ from: pos, to: pos + 1, marks: n.marks, text: title });
    const link = n.isText && n.marks.find((m) => m.type.name === 'link' && m.attrs.href === was);
    if (link) all.push({ from: pos, to: pos + n.nodeSize, marks: link.removeFromSet(n.marks), text: n.text! });
  });
  for (const x of all.reverse()) tr.replaceWith(x.from, x.to, state.schema.text(x.text, state.schema.marks.link.create({ href }).addToSet(x.marks)));
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false));
}
