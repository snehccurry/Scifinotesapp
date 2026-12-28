// Tables as GitHub writes them: one heading row, one line of words in each cell, each column with its own side.
import { Node, type Editor, type Extensions } from '@tiptap/core';
import { DOMParser as PMParser, Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import * as pt from '@tiptap/pm/tables';
import type { MarkdownIt, Token } from 'markdown-it';
import { lined, words, type MarkdownRule } from '../../format/markdown';

const SIDES = ['left', 'center', 'right'];
const side = (v: unknown) => (SIDES.includes(String(v)) ? String(v) : null);

/** Everything in some blocks as one run of words, with line breaks where the blocks were. */
export function flat(content: Fragment, schema: Schema): PMNode[] {
  const out: PMNode[] = [];
  const add = (nodes: Fragment) => {
    if (out.length && nodes.size) out.push(schema.nodes.hardBreak.create());
    nodes.forEach((n) => { if (n.isText) out.push(...lined(n)); else if (n.type.isInline) out.push(n); });
  };
  content.forEach((n) => {
    if (n.isInline) { if (out.at(-1)?.isBlock) add(Fragment.from(n)); else out.push(n); } else if (n.isTextblock) add(n.content);
    else if (n.childCount) add(Fragment.from(flat(n.content, schema)));
  });
  return out;
}

/** TipTap asks every extension about every node, so each one may only answer for its own. */
const roleOf = (name: string, tableRole: string) => (n: { name: string }) => (n.name === name ? { tableRole } : {});

const cell = (name: string, tag: string, role: string) => Node.create({
  name,
  content: 'paragraph',
  isolating: true,
  extendNodeSchema: roleOf(name, role),
  addAttributes: () => ({
    // The table tools need these. Markdown has no joined cells, so they never change.
    colspan: { default: 1, rendered: false, parseHTML: () => 1 },
    rowspan: { default: 1, rendered: false, parseHTML: () => 1 },
    colwidth: { default: null, rendered: false, parseHTML: () => null },
    align: {
      default: null,
      parseHTML: (el: HTMLElement) => side(el.dataset.align ?? (el.style.textAlign || el.getAttribute('align'))),
      renderHTML: (a: Record<string, unknown>) => (a.align ? { 'data-align': a.align } : {}),
    },
  }),
  parseHTML: () => [{ tag, getContent: (dom, schema) => Fragment.from(schema.nodes.paragraph.create(null, flat(PMParser.fromSchema(schema).parseSlice(dom).content, schema))) }],
  renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
});

const Table = Node.create({
  name: 'table',
  group: 'block',
  content: 'tableRow+',
  isolating: true,
  extendNodeSchema: roleOf('table', 'table'),
  parseHTML: () => [{ tag: 'table' }],
  renderHTML: () => ['div', { class: 'table-wrap' }, ['table', ['tbody', 0]]],
  addKeyboardShortcuts() {
    const go = (by: 1 | -1) => () => {
      const { editor } = this;
      if (!pt.isInTable(editor.state)) return false;
      if (pt.goToNextCell(by)(editor.state, editor.view.dispatch)) return true;
      if (by > 0) {
        pt.addRowAfter(editor.state, editor.view.dispatch);
        pt.goToNextCell(1)(editor.state, editor.view.dispatch);
      }
      return true;
    };
    return { Tab: go(1), 'Shift-Tab': go(-1), Enter: () => down(this.editor), Backspace: () => clearCells(this.editor), Delete: () => clearCells(this.editor) };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          // Several lines pasted into a cell stay in that cell. The table tools, asked next, would put paragraphs of
          // another program into the cells beside it, in place of the words there.
          handlePaste(view, _e, slice) {
            const { state } = view;
            if (!pt.isInTable(state) || state.selection instanceof pt.CellSelection || hasTable(slice.content)) return false;
            view.dispatch(state.tr.replaceSelection(new Slice(Fragment.from(flat(slice.content, state.schema)), 0, 0)).scrollIntoView().setMeta('paste', true));
            return true;
          },
        },
      }),
      pt.tableEditing(),
      new Plugin({
        // The first row is the heading, whatever was added or taken away.
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null;
          const tr = state.tr, { tableHeader, tableCell } = state.schema.nodes;
          state.doc.descendants((n, pos) => {
            if (n.type.name !== 'table') return !n.isTextblock;
            let at = pos + 1;
            n.forEach((row, _o, r) => {
              let c = at + 1;
              row.forEach((x) => {
                const want = r === 0 ? tableHeader : tableCell;
                if (x.type !== want) tr.setNodeMarkup(c, want, x.attrs);
                c += x.nodeSize;
              });
              at += row.nodeSize;
            });
            return false;
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
/** Cells without a row are paragraphs: the editor's reader found no other place for them here. */
const hasTable = (f: Fragment) => { let yes = false; f.descendants((n) => { yes ||= /^table(?:Row)?$/.test(n.type.name); return !yes; }); return yes; };

/** Enter goes to the cell below, and makes a row when there is none. */
function down(editor: Editor): boolean {
  if (!pt.isInTable(editor.state) || editor.state.selection instanceof pt.CellSelection) return false;
  const rect = pt.selectedRect(editor.state);
  if (rect.bottom === rect.map.height) pt.addRowAfter(editor.state, editor.view.dispatch);
  toCell(editor, rect.bottom, rect.left);
  return true;
}
function toCell(editor: Editor, row: number, col: number) {
  const { state, view } = editor, { map, tableStart } = pt.selectedRect(state);
  const at = tableStart + map.map[Math.min(row, map.height - 1) * map.width + Math.min(col, map.width - 1)];
  view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(at + 1))).scrollIntoView());
}
/** Ctrl+Enter: go on below the table, on the empty line there or on a new one. */
export function leaveTable(editor: Editor): boolean {
  const { state, view } = editor, { $head } = state.selection;
  let d = $head.depth;
  while (d > 0 && $head.node(d).type.name !== 'table') d--;
  if (!d) return false;
  const after = $head.after(d), next = state.doc.nodeAt(after), tr = state.tr;
  if (!next || next.type.name !== 'paragraph' || next.content.size) tr.insert(after, state.schema.nodes.paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  return true;
}
/** Whole cells are selected: empty them. All of them: the table goes. */
function clearCells(editor: Editor): boolean {
  const { selection } = editor.state;
  if (!(selection instanceof pt.CellSelection)) return false;
  if (selection.isColSelection() && selection.isRowSelection()) return pt.deleteTable(editor.state, editor.view.dispatch);
  return pt.deleteCellSelection(editor.state, editor.view.dispatch);
}

export type TableAction = 'rowAbove' | 'rowBelow' | 'columnLeft' | 'columnRight' | 'deleteRow' | 'deleteColumn' | 'deleteTable' | 'left' | 'center' | 'right';
export const inTable = (editor: Editor) => pt.isInTable(editor.state);
/** The side the words of this column are on. */
export function columnSide(editor: Editor): string {
  const { table, map, left } = pt.selectedRect(editor.state);
  return (table.nodeAt(map.map[left])?.attrs.align as string | null) ?? 'left';
}
export function tableDo(editor: Editor, what: TableAction) {
  const { state } = editor, dispatch = editor.view.dispatch;
  if (!inTable(editor)) return;
  const { table, map, left, right, top, bottom, tableStart } = pt.selectedRect(state);
  if (SIDES.includes(what)) {
    const tr = state.tr;
    for (let r = 0; r < map.height; r++) for (let c = left; c < right; c++) {
      const at = map.map[r * map.width + c];
      tr.setNodeMarkup(tableStart + at, undefined, { ...table.nodeAt(at)!.attrs, align: what });
    }
    return dispatch(tr);
  }
  if (what === 'deleteTable' || (what === 'deleteRow' && bottom - top >= map.height) || (what === 'deleteColumn' && right - left >= map.width)) return void pt.deleteTable(state, dispatch);
  const run = { rowAbove: pt.addRowBefore, rowBelow: pt.addRowAfter, columnLeft: pt.addColumnBefore, columnRight: pt.addColumnAfter, deleteRow: pt.deleteRow, deleteColumn: pt.deleteColumn }[what as 'rowAbove']!;
  run(state, dispatch);
  if (what === 'rowAbove') toCell(editor, top, left);
  if (what === 'rowBelow') toCell(editor, bottom, left);
  if (what === 'columnLeft') toCell(editor, top, left);
  if (what === 'columnRight') toCell(editor, top, right);
  if (what.startsWith('column')) sameSides(editor);
}
/** A new column's cells all get the same side. */
function sameSides(editor: Editor) {
  const { table, map, tableStart } = pt.selectedRect(editor.state), tr = editor.state.tr;
  for (let c = 0; c < map.width; c++) for (let r = 1; r < map.height; r++) {
    const at = map.map[r * map.width + c], align = table.nodeAt(map.map[c])!.attrs.align;
    if (table.nodeAt(at)!.attrs.align !== align) tr.setNodeMarkup(tableStart + at, undefined, { ...table.nodeAt(at)!.attrs, align });
  }
  if (tr.docChanged) editor.view.dispatch(tr);
}

/** An empty table, ready to be put on a page. */
export function newTable(schema: Schema, rows = 3, columns = 3): PMNode {
  const { table, tableRow, tableHeader, tableCell, paragraph } = schema.nodes;
  return table.create(null, Array.from({ length: rows }, (_, r) => tableRow.create(null, Array.from({ length: columns }, () => (r ? tableCell : tableHeader).create(null, paragraph.create())))));
}

export const tableExtensions: Extensions = [
  Table,
  Node.create({ name: 'tableRow', content: '(tableCell | tableHeader)*', extendNodeSchema: roleOf('tableRow', 'row'), parseHTML: () => [{ tag: 'tr' }], renderHTML: () => ['tr', 0] }),
  cell('tableHeader', 'th', 'header_cell'),
  cell('tableCell', 'td', 'cell'),
];

type BlockState = Parameters<Parameters<MarkdownIt['block']['ruler']['push']>[1]>[0];
const width = (s: string) => [...s].length;

/** The cells of a line. Every bar begins a new one, but with `code` not a bar between two backticks. */
function cellsOf(line: string, code: boolean): string[] {
  const out = [''];
  for (const bit of line.match(code ? /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|\\\||[^]/g : /\\\||[^]/g) ?? []) if (bit === '|') out.push(''); else out[out.length - 1] += bit.replaceAll('\\|', '|');
  if (!out[0]) out.shift();
  return out.map((c) => c.trim());
}

/** The reader drops the cells past the last heading. Here the table gets wider instead, so no words are lost. */
function widen(state: BlockState, from: number) {
  const { src, bMarks, tShift, eMarks } = state, tokens = state.tokens.slice(from), columns = tokens.filter((t) => t.type === 'th_open').length;
  const rows = tokens.filter((t) => t.type === 'tr_open').slice(1).map((t) => {
    const line = src.slice(bMarks[t.map![0]] + tShift[t.map![0]], eMarks[t.map![0]]).trim();
    if (!cellsOf(line, false).slice(columns).some(Boolean)) return null;
    const cells = cellsOf(line, true);
    while (cells.length > columns && !cells.at(-1)) cells.pop();
    return cells;
  });
  if (rows.every((r) => !r)) return;
  const wide = Math.max(columns, ...rows.map((r) => r?.length ?? 0));
  state.tokens.length = from;
  if ((wide - columns) * rows.length > 1e5) { // nobody's table: keep it as it is written
    const map = tokens[0].map!;
    Object.assign(state.push('raw_block', '', 0), { content: state.getLines(...map, state.blkIndent, false), map });
    return;
  }
  let row = -1, col = 0;
  for (const t of tokens) {
    const mine = row > 0 ? rows[row - 1] : null;
    if (t.type === 'tr_open') { row++; col = 0; }
    if (t.type === 'inline') { if (mine) t.content = mine[col] ?? ''; col++; }
    if (t.type === 'tr_close') for (; col < wide; col++) {
      const tag = row ? 'td' : 'th', [open, words, close] = [new state.Token(`${tag}_open`, tag, 1), new state.Token('inline', '', 0), new state.Token(`${tag}_close`, tag, -1)];
      Object.assign(words, { content: mine?.[col] ?? '', children: [], level: t.level + 2 });
      state.tokens.push(open, words, close);
    }
    state.tokens.push(t);
  }
}

export const tableMarkdown: MarkdownRule = {
  setup(md) {
    const table = md.block.ruler.__rules__.find((r) => r.name === 'table')!.fn;
    md.block.ruler.at('table', (state, line, end, silent) => {
      const from = state.tokens.length, done = table(state, line, end, silent);
      if (done && !silent) widen(state, from);
      return done;
    }, { alt: ['paragraph', 'reference'] });
    md.core.ruler.push('scifi_table', (state) => {
      const out: typeof state.tokens = [], T = state.Token;
      let inside = false;
      for (const t of state.tokens) {
        if (t.type === 'table_open' || t.type === 'table_close') inside = t.nesting > 0;
        if (!inside || t.type !== 'inline') { out.push(t); continue; }
        // The editor has a paragraph in each cell, and `<br>` is the only line break a cell can have.
        t.children = (t.children ?? []).map((c) => (c.type === 'html_inline' && /^<br\s*\/?>$/i.test(c.content) ? new T('hardbreak', 'br', 0) : c));
        out.push(new T('paragraph_open', 'p', 1), t, new T('paragraph_close', 'p', -1));
      }
      state.tokens = out;
    });
  },
  read: (() => {
    const align = (t: Token) => {
      const a = /text-align:\s*(\w+)/.exec(String(t.attrGet('style') ?? ''))?.[1];
      return { align: side(a) };
    };
    return { table: { block: 'table' }, thead: { ignore: true }, tbody: { ignore: true }, tr: { block: 'tableRow' }, th: { block: 'tableHeader', getAttrs: align }, td: { block: 'tableCell', getAttrs: align } };
  })(),
  writeNodes: {
    table(s, table) {
      const w = s as typeof s & { out: string }, rows: string[][] = [], columns = Math.max(1, ...Array.from({ length: table.childCount }, (_, i) => table.child(i).childCount));
      s.write();
      table.forEach((row) => {
        const cells: string[] = [];
        row.forEach((c) => {
          const at = w.out.length;
          words(s, c.firstChild!, true);
          cells.push(w.out.slice(at).trim().replace(/\|/g, '\\|'));
          w.out = w.out.slice(0, at);
        });
        while (cells.length < columns) cells.push('');
        rows.push(cells);
      });
      const sides = Array.from({ length: columns }, (_, c) => (table.firstChild?.maybeChild(c)?.attrs.align as string | null) ?? null);
      // Lined up, so the file reads well too. Very long cells do not push the rest away.
      const wide = sides.map((_, c) => Math.min(32, Math.max(3, ...rows.map((r) => width(r[c])))));
      const line = (cells: string[]) => `| ${cells.map((t, c) => t + ' '.repeat(Math.max(0, wide[c] - width(t)))).join(' | ')} |`;
      const rule = line(sides.map((a, c) => (a === 'center' || a === 'left' ? ':' : '-') + '-'.repeat(wide[c] - 2) + (a === 'center' || a === 'right' ? ':' : '-')));
      [line(rows[0]), rule, ...rows.slice(1).map(line)].forEach((l, i) => {
        if (i) s.ensureNewLine();
        s.write(l);
      });
      s.closeBlock(table);
    },
    // Written by the table itself.
    tableRow() {}, tableHeader() {}, tableCell() {},
  },
};
