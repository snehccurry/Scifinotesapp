// Page text (Markdown on disk) to editor document and back. The rule for anything the editor has no node for,
// such as HTML or another app's extras: keep the exact source in a `rawBlock` or `rawInline`, show it as
// text, never run it, and write it back untouched.
import type { Node as PMNode, Schema } from '@tiptap/pm/model';
import markdownIt, { type MarkdownIt, type Token } from 'markdown-it';
import { MarkdownParser, MarkdownSerializer, type ParseSpec } from 'prosemirror-markdown';
import { readEmbed, writeEmbed, type Embed } from './embed';

type NodeWriter = ConstructorParameters<typeof MarkdownSerializer>[0][string];
type MarkWriter = ConstructorParameters<typeof MarkdownSerializer>[1][string];

/** A feature that adds a node or mark to the editor adds its Markdown here too (docs/DESIGN.md, "Adding a block"). */
export interface MarkdownRule {
  /** Teach the reader new syntax. */
  setup?: (md: MarkdownIt) => void;
  /** markdown-it token name to editor node or mark. */
  read?: Record<string, ParseSpec>;
  writeNodes?: Record<string, NodeWriter>;
  writeMarks?: Record<string, MarkWriter>;
}

const EMPTY = '<br>';

const base: MarkdownRule = {
  setup(md) {
    // A line that is one of our embeds, by itself.
    md.block.ruler.before('html_block', 'scifi_embed', (state, line, _end, silent) => {
      if (state.sCount[line] - state.blkIndent >= 4) return false;
      const text = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
      const e = readEmbed(text);
      if (!e) return false;
      if (silent) return true;
      const t = state.push('embed', '', 0);
      t.meta = { ...e };
      t.map = [line, line + 1];
      state.line = line + 1;
      return true;
    }, { alt: ['paragraph'] });
    // `<br>` by itself is an empty line someone made on purpose.
    md.block.ruler.before('html_block', 'scifi_empty', (state, line, _end, silent) => {
      if (state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trim() !== EMPTY) return false;
      if (silent) return true;
      state.push('paragraph_open', 'p', 1).map = [line, line + 1];
      const inline = state.push('inline', '', 0);
      inline.content = '';
      inline.children = [];
      state.push('paragraph_close', 'p', -1);
      state.line = line + 1;
      return true;
    }, { alt: ['paragraph'] });
  },
  read: {
    paragraph: { block: 'paragraph' },
    blockquote: { block: 'blockquote' },
    bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: (t) => ({ start: Number(t.attrGet('start') ?? 1) }) },
    list_item: { block: 'listItem' },
    heading: { block: 'heading', getAttrs: (t) => ({ level: Number(t.tag.slice(1)) }) },
    code_block: { block: 'codeBlock', noCloseToken: true },
    fence: { block: 'codeBlock', getAttrs: (t) => ({ language: t.info.trim() || null }), noCloseToken: true },
    hr: { node: 'horizontalRule' },
    hardbreak: { node: 'hardBreak' },
    softbreak: { node: 'hardBreak' }, // a line break someone typed stays a line break
    embed: { node: 'embed', getAttrs: (t) => t.meta as unknown as Record<string, unknown> },
    raw_block: { node: 'rawBlock', getAttrs: (t) => ({ source: t.content }) },
    raw_inline: { node: 'rawInline', getAttrs: (t) => ({ source: t.content }) },
    em: { mark: 'italic' },
    strong: { mark: 'bold' },
    s: { mark: 'strike' },
    code_inline: { mark: 'code', noCloseToken: true },
    link: { mark: 'link', getAttrs: (t) => ({ href: t.attrGet('href'), title: t.attrGet('title') || null }) },
  },
  writeNodes: {
    paragraph(s, n, parent, i) {
      if (n.childCount === 0 && parent.type.name !== 'listItem') {
        if (i < parent.childCount - 1) s.write(EMPTY); // blank lines at the very end are dropped
      } else s.renderInline(n);
      s.closeBlock(n);
    },
    text: (s, n) => s.text(n.text ?? '', true),
    blockquote: (s, n) => s.wrapBlock('> ', null, n, () => s.renderContent(n)),
    bulletList: (s, n) => s.renderList(n, '  ', () => '- '),
    orderedList(s, n) {
      const start = (n.attrs.start as number) ?? 1, wide = String(start + n.childCount - 1).length;
      s.renderList(n, ' '.repeat(wide + 2), (i) => `${start + i}. `.padEnd(wide + 2));
    },
    listItem: (s, n) => s.renderContent(n),
    heading(s, n) {
      s.write('#'.repeat(n.attrs.level) + ' ');
      s.renderInline(n, false);
      s.closeBlock(n);
    },
    codeBlock(s, n) {
      const ticks = '`'.repeat(Math.max(2, ...[...n.textContent.matchAll(/`{3,}/g)].map((m) => m[0].length)) + 1);
      s.write(ticks + (n.attrs.language ?? '') + '\n');
      s.text(n.textContent, false);
      s.write('\n' + ticks);
      s.closeBlock(n);
    },
    horizontalRule(s, n) {
      s.write('---');
      s.closeBlock(n);
    },
    hardBreak(s, n, parent, i) {
      for (let k = i + 1; k < parent.childCount; k++) if (parent.child(k).type !== n.type) return void s.write('\\\n');
    },
    embed(s, n) {
      s.write(writeEmbed(n.attrs as Embed));
      s.closeBlock(n);
    },
    rawBlock(s, n) {
      s.text(n.attrs.source, false);
      s.closeBlock(n);
    },
    rawInline: (s, n) => s.text(n.attrs.source, false),
  },
  writeMarks: {
    italic: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
    bold: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    code: {
      open: (_s, m, p, i) => tickFor(p.child(i), m, -1),
      close: (_s, m, p, i) => tickFor(p.child(i - 1), m, 1),
      escape: false,
    },
    link: {
      open: '[',
      close: (_s, m) => `](${String(m.attrs.href).replace(/[()\s"<>]/g, encodeURIComponent).replace(/\(/g, '%28').replace(/\)/g, '%29')}${m.attrs.title ? ` "${String(m.attrs.title).replace(/"/g, '\\"')}"` : ''})`,
      mixable: true,
    },
  },
};

function tickFor(node: PMNode, _m: unknown, side: number) {
  let len = 0;
  for (const m of (node.text ?? '').matchAll(/`+/g)) len = Math.max(len, m[0].length);
  const ticks = '`'.repeat(len + 1), pad = len > 0 ? ' ' : '';
  return side > 0 ? pad + ticks : ticks + pad;
}

export interface MarkdownCodec {
  parse(text: string): PMNode;
  serialize(doc: PMNode): string;
}

/** Text at the top of a file between `---` lines, as other note apps write it. Kept exactly as it is. */
const FRONT = /^---\n[\s\S]*?\n---(?:\n+|$)/;
export function splitFront(text: string): [string, string] {
  const m = FRONT.exec(text);
  return m && /^[\w-]+\s*:/m.test(m[0]) ? [m[0], text.slice(m[0].length)] : ['', text];
}

export function makeCodec(schema: Schema, extra: MarkdownRule[] = []): MarkdownCodec {
  const rules = [base, ...extra];
  const md = markdownIt('default', { html: true, linkify: false, typographer: false });
  rules.forEach((r) => r.setup?.(md));
  const read: Record<string, ParseSpec> = Object.assign({}, ...rules.map((r) => r.read));

  const known = (type: string) => type === 'text' || type === 'inline' || read[type.replace(/_(open|close)$/, '')] !== undefined;
  const lines = (src: string, map: [number, number]) => src.split('\n').slice(...map).join('\n').replace(/\n+$/, '');
  const token = (T: typeof Token, type: string, content: string) => Object.assign(new T(type, '', 0), { content });

  // Swap whatever the editor does not know for its own source.
  md.core.ruler.push('scifi_raw', (state) => {
    const out: Token[] = [];
    for (let i = 0; i < state.tokens.length; i++) {
      const t = state.tokens[i];
      if (known(t.type)) {
        if (t.type === 'inline') t.children = inline(state.Token, t.children ?? []);
        out.push(t);
        continue;
      }
      let end = i;
      if (t.nesting === 1) for (let depth = 0; end < state.tokens.length; end++) if ((depth += state.tokens[end].nesting) === 0) break;
      out.push(token(state.Token, 'raw_block', t.map ? lines(state.src, t.map) : t.content));
      i = end;
    }
    state.tokens = out;
  });
  function inline(T: typeof Token, list: Token[]): Token[] {
    return list.map((t) => {
      if (known(t.type)) return t;
      if (t.type === 'image') {
        const title = t.attrGet('title');
        return token(T, 'raw_inline', `![${t.content}](${t.attrGet('src')}${title ? ` "${title}"` : ''})`);
      }
      return token(T, 'raw_inline', t.content);
    });
  }

  const parser = new MarkdownParser(schema, md, read);
  const writer = new MarkdownSerializer(Object.assign({}, ...rules.map((r) => r.writeNodes)), Object.assign({}, ...rules.map((r) => r.writeMarks)), { hardBreakNodeName: 'hardBreak', strict: true });
  return {
    parse(text) {
      const doc = parser.parse(text);
      return doc.childCount ? doc : schema.topNodeType.createAndFill()!;
    },
    serialize(doc) {
      const out = writer.serialize(doc, { tightLists: true }).replace(/\n+$/, '');
      return out ? out + '\n' : '';
    },
  };
}

/** A plain page's text as Markdown that looks the same: line breaks and indents stay. */
export function plainToMarkdown(text: string): string {
  if (!text.trim()) return '';
  // Indents carry meaning in a plain page and Markdown has no way to keep them outside code.
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length));
  if (/^[ \t]+\S/m.test(text)) return `${'`'.repeat(longest + 1)}\n${text.replace(/\n+$/, '')}\n${'`'.repeat(longest + 1)}\n`;
  const esc = (l: string) => l.replace(/([\\`*_[\]<>~|])/g, '\\$1').replace(/^(#{1,6}\s|[-+]\s|=+$|-+$)/, '\\$1').replace(/^(\d+)([.)])(\s)/, '$1\\$2$3').replace(/^• /, '- ');
  return text.trim().split(/\n{2,}/).map((p) => p.split('\n').map(esc).reduce((a, l) => (a && !(l.startsWith('- ') || a.split('\n').pop()!.startsWith('- ')) ? `${a}\\\n${l}` : a ? `${a}\n${l}` : l), '')).join('\n\n') + '\n';
}
