// Lists, and items with a box to tick: `- [ ] something to do`.
import { InputRule, type Editor } from '@tiptap/core';
import { ListItem } from '@tiptap/extension-list';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { ResolvedPos } from '@tiptap/pm/model';

const itemAt = ($p: ResolvedPos) => {
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'listItem') return { pos: $p.before(d), node: $p.node(d) };
  return null;
};

/** The list that the cursor is in, the innermost one, and whether its item has a box. */
export function listHere(editor: Editor): { numbers: boolean; box: boolean } | null {
  const { $from } = editor.state.selection, here = itemAt($from);
  return here && { numbers: editor.state.doc.resolve(here.pos).parent.type.name === 'orderedList', box: here.node.attrs.checked !== null };
}

/** Ctrl+Enter: tick or untick. A line without a box gets one. */
export function toggleTask(editor: Editor): boolean {
  const { state, view } = editor, { $from, from, to } = state.selection;
  const here = itemAt($from);
  if (!here) return editor.chain().toggleBulletList().updateAttributes('listItem', { checked: false }).run();
  const checked = here.node.attrs.checked === null ? false : !here.node.attrs.checked;
  const tr = state.tr.setNodeMarkup(here.pos, undefined, { ...here.node.attrs, checked });
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.type === here.node.type && pos >= here.pos) tr.setNodeMarkup(pos, undefined, { ...n.attrs, checked });
  });
  view.dispatch(tr);
  return true;
}

/** "To-do list" on or off for the lines that are selected. */
export function toggleTaskList(editor: Editor) {
  const here = itemAt(editor.state.selection.$from);
  if (here && here.node.attrs.checked !== null) return editor.chain().updateAttributes('listItem', { checked: null }).run();
  if (here) return editor.chain().updateAttributes('listItem', { checked: false }).run();
  return editor.chain().toggleBulletList().updateAttributes('listItem', { checked: false }).run();
}

/** "Bullet list" on or off. On a to-do item it takes the box away and leaves the bullet. */
export function toggleBullets(editor: Editor) {
  const here = listHere(editor);
  return here && !here.numbers && here.box ? editor.chain().updateAttributes('listItem', { checked: null }).run() : editor.chain().toggleBulletList().run();
}

export const Item = ListItem.extend({
  addAttributes: () => ({
    checked: {
      default: null,
      parseHTML: (el: HTMLElement) => {
        if (el.dataset.checked) return el.dataset.checked === 'true';
        const box = el.querySelector<HTMLInputElement>(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p:first-child > input[type=checkbox]');
        return box ? box.hasAttribute('checked') : null;
      },
      renderHTML: (a: Record<string, unknown>) => (a.checked === null ? {} : { 'data-checked': String(a.checked) }),
    },
  }),
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Enter: () => {
        const here = itemAt(this.editor.state.selection.$from);
        return this.editor.commands.splitListItem(this.name, here && here.node.attrs.checked !== null ? { checked: false } : {});
      },
    };
  },
  addInputRules() {
    return [new InputRule({
      find: /^ *\[([ xX]?)\]\s$/,
      handler: ({ state, range, match, chain }) => {
        const $p = state.doc.resolve(range.from), checked = /x/i.test(match[1]), inList = itemAt($p);
        if ($p.parent.type.name !== 'paragraph' || (inList && $p.index($p.depth - 1) !== 0)) return null;
        const c = chain().deleteRange(range);
        (inList ? c : c.toggleBulletList()).updateAttributes('listItem', { checked }).run();
      },
    })];
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('li');
      if (node.attrs.checked === null) return { dom, contentDOM: dom, update: (n: PMNode) => n.type === node.type && n.attrs.checked === null };
      const label = document.createElement('label'), box = document.createElement('input'), contentDOM = document.createElement('div');
      dom.className = 'task';
      label.contentEditable = 'false';
      box.type = 'checkbox';
      box.setAttribute('aria-label', 'Done');
      box.disabled = !editor.isEditable;
      const show = (n: PMNode) => { box.checked = n.attrs.checked === true; dom.dataset.checked = String(box.checked); };
      show(node);
      box.addEventListener('mousedown', (e) => e.preventDefault()); // the cursor stays where it is
      box.addEventListener('change', () => {
        const pos = getPos(), now = pos === undefined ? null : editor.state.doc.nodeAt(pos);
        if (now && pos !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, checked: box.checked }));
      });
      label.append(box);
      dom.append(label, contentDOM);
      return {
        dom,
        contentDOM,
        update(n: PMNode) {
          if (n.type !== node.type || n.attrs.checked === null) return false;
          show(n);
          return true;
        },
        stopEvent: (e: Event) => label.contains(e.target as Node),
        ignoreMutation: (m) => m.type !== 'selection' && !contentDOM.contains(m.target),
      };
    };
  },
});
