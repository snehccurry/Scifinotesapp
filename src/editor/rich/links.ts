// Links to pages and websites, `[[Title]]`, and #tags. What happens on a click is decided by a feature (hooks.ts).
import { InputRule, Node, PasteRule, type AnyExtension, type Mark as MarkPart, type PasteRuleMatch } from '@tiptap/core';
import type { Mark, Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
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

/** Only these become links by themselves. `main.py`, `user.id` and `ASP.NET` are names, though websites could be called that. */
export const isAddress = (t: string) => /^(?:https?:\/\/|mailto:|www\.)|^[^\s@/]+@[^\s@/]+\.\w+$/i.test(t);

/** Words typed over words of a link are the link's new words, until the cursor goes somewhere else. */
function newWords() {
  type Now = { link: Mark; at: number } | null;
  const key = new PluginKey<Now>('newWords');
  return new Plugin<Now>({
    key,
    state: {
      init: () => null,
      apply: (tr, now, _old, s) => tr.getMeta(key) ?? (now && s.selection.empty && s.selection.from === now.at ? now : null),
    },
    props: {
      handleTextInput(view, from, to, text) {
        const { doc, tr, storedMarks } = view.state, now = key.getState(view.state), $from = doc.resolve(from), over: Mark[] = [];
        let link: Mark | undefined = now?.at === from && from === to ? now.link : undefined;
        if (from < to && $from.sameParent(doc.resolve(to))) {
          let all = true;
          doc.nodesBetween(from, to, (n) => { if (!n.isInline) return; const m = n.marks.find((x) => x.type.name === 'link'); if (m) over.push(m); else all = false; });
          if (all && over.every((m) => m.eq(over[0]))) link = over[0];
        }
        if (!link) return false;
        const marks = link.addToSet(storedMarks ?? (from < to ? $from.marksAcross(doc.resolve(to)) : $from.marks()) ?? []);
        tr.setMeta(key, { link, at: from + text.length });
        if (from < to) { tr.replaceWith(from, to, view.state.schema.text(text, marks)); view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + text.length)).scrollIntoView()); return true; }
        view.dispatch(tr.setStoredMarks(marks));
        return false;
      },
    },
  });
}

/**
 * The editor's own link, with two things changed. What is typed right behind a link is not part of it, and an address
 * only becomes a link when someone types or pastes it: not when a page is opened, changed from outside, undone or moved.
 */
export function typedLinks(e: AnyExtension): AnyExtension {
  /** What became a link here by itself. When more is typed behind it, the longer address becomes the link. */
  const made = new Set<string>();
  let find: (text: string) => PasteRuleMatch[] = () => [];
  /** The word that starts at `from` is finished. Brackets, quotes and a comma or full stop around an address are not part of it. */
  const finish = (tr: Transaction, from: number, word: string) => {
    const [hit, more] = find(word), { link, code } = tr.doc.type.schema.marks;
    if (!hit || more || !/^[(["'“‘]*$/.test(word.slice(0, hit.index)) || !/^[)\]"'”’.,;:!?…]*$/.test(word.slice(hit.index + hit.text.length))) return;
    const start = from + hit.index, end = start + hit.text.length, href = hit.data!.href as string;
    let taken = tr.doc.rangeHasMark(start, end, code);
    tr.doc.nodesBetween(start, end, (n) => { taken ||= n.marks.some((m) => m.type === link && !made.has(m.attrs.href)); });
    if (taken) return;
    made.add(href);
    tr.addMark(start, end, link.create({ href }));
  };
  return (e as MarkPart).extend({
    inclusive: false,
    addProseMirrorPlugins() { return [...(this.parent?.() ?? []), newWords()]; },
    addPasteRules() {
      return (this.parent?.() ?? []).map((r) => {
        find = (text) => (r.find as (text: string) => PasteRuleMatch[])(text);
        return new PasteRule({
          find: r.find,
          handler(p) {
            const { doc, schema: { marks } } = p.state, { from, to } = p.range;
            if (doc.rangeHasMark(from, to, marks.code) || doc.rangeHasMark(from, to, marks.link)) return; // it stays as it came
            made.add(p.match.data!.href);
            return r.handler(p);
          },
        });
      });
    },
    addInputRules() {
      return [new InputRule({ find: /(\S+)[^\S\n]$/, undoable: false, handler: ({ state, range, match }) => finish(state.tr, range.from, match[1]) })];
    },
    addKeyboardShortcuts() {
      const done = () => {
        const { state, view } = this.editor, { $from, empty } = state.selection, tr = state.tr;
        const word = empty && $from.parent.isTextblock && !$from.parent.type.spec.code ? $from.parent.textBetween(0, $from.parentOffset, null, ' ').split(/\s/).at(-1) : null;
        if (word) finish(tr, $from.pos - word.length, word);
        if (tr.docChanged) view.dispatch(tr);
        return false; // the key still does its own work
      };
      return { Enter: done, 'Shift-Enter': done };
    },
  });
}

/** The link the cursor is in or right behind. */
export const linkAt = ($p: ResolvedPos): Mark | undefined => ($p.nodeBefore ?? $p.nodeAfter)?.marks.find((m) => m.type.name === 'link');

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
  const link = state.schema.marks.link, titles: { at: number; marks: readonly Mark[] }[] = [];
  const fresh = (m: Mark) => (m.type === link && m.attrs.href === was ? link.create({ ...m.attrs, href }) : m);
  state.doc.descendants((n, pos) => {
    if (n.type.name === 'wiki' && n.attrs.source === was) titles.push({ at: pos, marks: n.marks });
    for (const m of n.isText ? n.marks : []) if (fresh(m) !== m) tr.addMark(pos, pos + n.nodeSize, fresh(m)); // the words, and the cursor in them, stay
  });
  for (const x of titles.reverse()) tr.replaceWith(x.at, x.at + 1, state.schema.text(title, link.create({ href }).addToSet(x.marks)));
  // The id comes a moment later: a style that was just turned on or off for the next letter stays so.
  if (tr.docChanged) view.dispatch(tr.setStoredMarks(state.storedMarks?.map(fresh) ?? null).setMeta('addToHistory', false));
}
