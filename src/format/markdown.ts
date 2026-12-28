// Page text (Markdown on disk) to editor document and back. The rule for anything the editor has no node for,
// such as HTML or another app's extras: keep the exact source in a `rawBlock` or `rawInline`, show it as
// text, never run it, and write it back untouched.
import { Fragment, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import markdownIt, { type MarkdownIt, type Token } from 'markdown-it';
import { MarkdownParser, MarkdownSerializer, type ParseSpec } from 'prosemirror-markdown';
import { readEmbed, writeEmbed, type Embed } from './embed';
import { asWritten, STILL_WORDS, writeInline, type InlineOptions } from './inline';
import { readKept } from './kept';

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
const written = (t: Token) => ({ source: (t.meta as { source?: string } | null)?.source ?? null });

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
      if (!/^<br>[ \t]*$/.test(state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]))) return false;
      if (silent) return true;
      state.push('paragraph_open', 'p', 1).map = [line, line + 1];
      const inline = state.push('inline', '', 0);
      inline.content = '';
      inline.children = [];
      state.push('paragraph_close', 'p', -1);
      state.line = line + 1;
      return true;
    }, { alt: ['paragraph'] });
    // `[1]: https://example.org` is used while reading and would then be gone. Keep the line itself as well.
    const reference = md.block.ruler.__rules__.find((r) => r.name === 'reference')!.fn;
    md.block.ruler.at('reference', (state, line, end, silent) => {
      const done = !state.src.startsWith('[^', state.bMarks[line] + state.tShift[line]) && reference(state, line, end, silent);
      if (done && !silent) {
        const t = state.push('raw_block', '', 0);
        t.content = state.getLines(line, state.line, state.blkIndent, false).replace(/\n+$/, '');
        t.map = [line, state.line];
      }
      return done;
    });
    // A footnote that goes on after an empty line, with an indent that would make it code. Shorter ones are just words.
    md.block.ruler.before('reference', 'scifi_note', (state, line, end, silent) => {
      if (silent || state.sCount[line] - state.blkIndent >= 4 || !/^\[\^[^\s[\]]+\]:/.test(state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]))) return false;
      let first = line + 1, next = line + 1;
      while (first < end && !state.isEmpty(first)) first++;
      for (let n = first; n < end; n++) if (!state.isEmpty(n)) { if (state.sCount[n] - state.blkIndent < 4) break; next = n + 1; }
      if (next <= first) return false;
      const t = state.push('raw_block', '', 0);
      t.content = state.getLines(line, next, state.blkIndent, false);
      t.map = [line, next];
      state.line = next;
      return true;
    });
    readKept(md);
    // How a line break was written is remembered, and the spaces after it stay: Markdown has no use for them, people do.
    for (const name of ['newline', 'escape']) {
      const old = md.inline.ruler.__rules__.find((r) => r.name === name)!.fn;
      md.inline.ruler.at(name, (state, silent) => {
        const from = state.pos, words = state.pending, done = old(state, silent), sign = /^\\?\n/.exec(state.src.slice(from, state.pos))?.[0];
        if (!done || silent || !sign) return done;
        const indent = state.src.slice(from + sign.length, state.pos), source = (sign === '\n' ? / *$/.exec(words)![0] : '') + sign + indent;
        if (source !== '\\\n') state.tokens.at(-1)!.meta = { source };
        state.pending = indent;
        return done;
      });
    }
    // `[[Title]]`, as other note apps write a link to a page.
    md.inline.ruler.before('link', 'scifi_wiki', (state, silent) => {
      const m = /^\[\[[^[\]\n]+\]\]/.exec(state.src.slice(state.pos, state.pos + 300));
      if (!m) return false;
      if (!silent) state.push('wiki', '', 0).content = m[0];
      state.pos += silent ? 1 : m[0].length; // in the words of a link: see kept.ts
      return true;
    });
    // A picture inside a line stays the way it was written.
    const image = md.inline.ruler.__rules__.find((r) => r.name === 'image')!.fn;
    md.inline.ruler.at('image', (state, silent) => {
      const from = state.pos, done = image(state, silent);
      if (done && !silent) state.tokens.at(-1)!.meta = { source: state.src.slice(from, state.pos) };
      return done;
    });
    // A link without words, `[](address)`, would be gone.
    const link = md.inline.ruler.__rules__.find((r) => r.name === 'link')!.fn;
    md.inline.ruler.at('link', (state, silent) => {
      const from = state.pos, done = link(state, silent);
      if (!done || silent || state.tokens.at(-2)!.type !== 'link_open') return done;
      state.tokens.splice(-2);
      state.tokens_meta.splice(-2);
      state.push('raw_inline', '', 0).content = state.src.slice(from, state.pos);
      return done;
    });
    // Bold inside bold is only bold. Otherwise the end of the inner one would end both.
    md.core.ruler.after('inline', 'scifi_twice', ({ tokens }) => {
      for (const t of tokens) {
        const deep: Record<string, number> = {};
        t.children = t.children?.filter(({ tag, nesting: by }) => {
          if (!by || !/^(strong|em|s)$/.test(tag)) return true;
          const was = deep[tag] ?? 0;
          return Math.min(was, (deep[tag] = was + by)) === 0;
        }) ?? null;
      }
    });
    // An indent: see escapeText in inline.ts. Before letters that are written as numbers become letters.
    md.core.ruler.before('text_join', 'scifi_indent', ({ tokens }) => {
      tokens.forEach((t, i) => {
        if (t.type !== 'inline' || tokens[i - 1]?.type !== 'paragraph_open') return;
        let fresh = true; // nothing of the line was there yet, but perhaps the start of a link
        t.children?.forEach((c, k) => {
          if (c.type === 'softbreak' || c.type === 'hardbreak') fresh = true;
          else if (c.type === 'text_special' && c.markup === STILL_WORDS && t.children![k + 1]?.type === 'html_inline') c.content = '';
          else if (!c.nesting && (c.type !== 'text' || c.content)) {
            const box = !k && tokens[i - 2]?.type === 'list_item_open' ? /^\[[ xX]\][ \t]+/.exec(c.content)?.[0].length ?? 0 : 0, lead = fresh && c.type === 'text' ? /^\u00a0*/.exec(c.content.slice(box))![0].length : 0;
            if (lead) c.content = c.content.slice(0, box) + ' '.repeat(lead) + c.content.slice(box + lead);
            fresh &&= box > 0 && c.content.length === box;
          }
        });
      });
    });
    // `- [ ] something to do`
    md.core.ruler.push('scifi_tasks', ({ tokens }) => {
      for (let i = 2; i < tokens.length; i++) {
        const item = tokens[i - 2], first = tokens[i].children?.[0];
        if (tokens[i].type !== 'inline' || tokens[i - 1].type !== 'paragraph_open' || item.type !== 'list_item_open') continue;
        // Only spaces that are spaces in the file: `&#32;` belongs to the words.
        const box = first?.type === 'text' ? /^\[([ xX])\](?:[ \t]+|$)/.exec(tokens[i].content.split('\n')[0]) : null;
        if (!box) continue;
        first!.content = first!.content.slice(box[0].length);
        item.meta = { checked: box[1] !== ' ' };
      }
    });
  },
  read: {
    paragraph: { block: 'paragraph' },
    blockquote: { block: 'blockquote' },
    bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: (t) => ({ start: Number(t.attrGet('start') ?? 1) }) },
    list_item: { block: 'listItem', getAttrs: (t) => ({ checked: (t.meta as { checked?: boolean } | null)?.checked ?? null }) },
    heading: { block: 'heading', getAttrs: (t) => ({ level: Number(t.tag.slice(1)) }) },
    code_block: { block: 'codeBlock', noCloseToken: true },
    fence: { block: 'codeBlock', getAttrs: (t) => ({ language: t.info.trim() || null }), noCloseToken: true },
    hr: { node: 'horizontalRule' },
    hardbreak: { node: 'hardBreak', getAttrs: written },
    softbreak: { node: 'hardBreak', getAttrs: written }, // a line break someone typed stays a line break
    embed: { node: 'embed', getAttrs: (t) => t.meta as unknown as Record<string, unknown> },
    wiki: { node: 'wiki', getAttrs: (t) => ({ source: t.content }) },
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
      const item = i === 0 && parent.type.name === 'listItem' ? parent : null, boxed = item !== null && item.attrs.checked !== null;
      if (bare(n)) {
        // An item can begin with a picture or a list, `- - x`, instead of words.
        if (item && !boxed && starts(item.maybeChild(1))) return s.write();
        // Blank lines at the very end are dropped, and an item with a box needs no other sign of life.
        if (more(parent, i) && !boxed) s.write(EMPTY);
      } else words(s, n, false, boxed, item !== null && !boxed);
      s.closeBlock(n);
    },
    text: (s, n) => s.text(n.text ?? '', true),
    blockquote: (s, n) => s.wrapBlock('> ', null, n, () => s.renderContent(n)),
    bulletList(s, n, parent, i) {
      const sign = apart(s, n, parent, i) ? '* ' : '- ';
      s.renderList(n, '  ', () => sign);
    },
    orderedList(s, n, parent, i) {
      const start = (n.attrs.start as number) ?? 1, wide = String(start + n.childCount - 1).length, sign = apart(s, n, parent, i) ? ') ' : '. ';
      s.renderList(n, ' '.repeat(wide + 2), (k) => `${start + k}${sign}`.padEnd(wide + 2));
    },
    listItem(s, n) {
      if (n.attrs.checked !== null) s.write(n.attrs.checked ? '[x] ' : '[ ] ');
      s.renderContent(n);
    },
    heading(s, n) {
      s.write('#'.repeat(n.attrs.level) + ' ');
      words(s, n);
      s.closeBlock(n);
    },
    codeBlock(s, n) {
      // What stands behind the first ``` cannot have a ` in it.
      const sign = String(n.attrs.language ?? '').includes('`') ? '~' : '`', ticks = sign.repeat(Math.max(2, ...[...n.textContent.matchAll(/`{3,}|~{3,}/g)].map((m) => (m[0][0] === sign ? m[0].length : 0))) + 1);
      s.write(ticks + (n.attrs.language ?? '') + '\n');
      s.text(n.textContent, false);
      s.write('\n'); // by itself, so in a list or a quote the last line gets its marks too
      s.write(ticks);
      s.closeBlock(n);
    },
    horizontalRule(s, n) {
      s.write('---');
      s.closeBlock(n);
    },
    hardBreak(s, n, parent, i) {
      if ((s as Inside).cell) return s.write(EMPTY);
      for (let k = i + 1; k < parent.childCount; k++) if (parent.child(k).type !== n.type) return void s.write(asWritten(parent, i) ?? '\\\n');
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
    wiki: (s, n) => s.text(n.attrs.source, false),
  },
};

type Writer = Parameters<NodeWriter>[0];
/** `cell` is set where everything has to stay on one line. */
type Inside = Writer & { cell?: boolean; inlineContext: { text: string; markup: never[]; start: boolean } | null; options: CodecOptions & Pick<InlineOptions, 'html'>; flushClose(lines: number): void };

/** Nothing to read in it. */
function bare(p: PMNode) {
  let nothing = true;
  p.forEach((n) => { nothing &&= n.type.name === 'hardBreak'; });
  return nothing;
}

/** It can stand right behind the sign of a list. `---` would be a line across, and so would three empty items. */
function starts(n: PMNode | null): boolean {
  const item = n?.firstChild?.type.name === 'listItem' ? n.firstChild : null;
  return !!n && !['paragraph', 'horizontalRule'].includes(n.type.name) && (!item || !bare(item.firstChild!) || item.attrs.checked !== null || starts(item.maybeChild(1)));
}

const more = (parent: PMNode, i: number) => {
  for (let k = i + 1; k < parent.childCount; k++) if (parent.child(k).type.name !== 'paragraph' || !bare(parent.child(k))) return true;
  return false;
};

/**
 * Right under a line of words, a list that starts with an empty item or not with 1 would be read as more words. Right
 * under a list of the same kind it would be read as more of that list: every second one gets the other sign. And HTML goes
 * on until an empty line.
 */
function apart(s: Writer, list: PMNode, parent: PMNode, i: number): boolean {
  const first = list.firstChild!, nothing = bare(first.firstChild!) && !more(first, 0) && first.attrs.checked === null;
  let before = 0;
  while (before < i && parent.child(i - before - 1).type === list.type) before++;
  if (nothing || before || (list.attrs.start ?? 1) !== 1 || (i && parent.child(i - 1).type.name === 'rawBlock')) (s as Inside).flushClose(2);
  return before % 2 > 0;
}

/** Code that became words has its line breaks inside the text. In words each of them is a break of its own, or the file reads as something else. */
export function lined(text: PMNode): PMNode[] {
  const { schema } = text.type;
  return text.text!.split(/\r\n?|\n/).flatMap((l, i) => [...(i ? [schema.nodes.hardBreak.create(null, null, text.marks)] : []), ...(l ? [schema.text(l, text.marks)] : [])]);
}

/** The words of a paragraph, a heading or a cell. */
export function words(s: Writer, given: PMNode, oneLine = given.type.name === 'heading', boxed = false, item = false) {
  const w = s as Inside, n = /[\r\n]/.test(given.textContent) ? given.copy(Fragment.from(given.content.content.flatMap((c) => (c.isText ? lined(c) : [c])))) : given;
  s.write();
  const captured = (run: () => void) => {
    const old = w.inlineContext, cell = w.cell;
    w.inlineContext = { text: '', markup: [], start: false };
    w.cell = oneLine;
    run();
    const { text } = w.inlineContext;
    w.inlineContext = old;
    w.cell = cell;
    return text;
  };
  const text = writeInline(n, {
    oneLine,
    boxed,
    item,
    html: w.options.html,
    heading: n.type.name === 'heading',
    node: (x, parent, i) => captured(() => s.render(x, parent, i)),
    mark: (m, open, parent, i) => s.markString(m, open, parent, i),
    link: (m) => `](${w.options.href?.(m.attrs.href) ?? m.attrs.href}`.replace(/(?<=^..[\s\S]*)[()\s"<>\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`) + (m.attrs.title ? ` "${String(m.attrs.title).replace(/["\\]/g, '\\$&').replace(/\s+/g, ' ')}"` : '') + ')',
  });
  if (text) s.text(text, false);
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

export interface CodecOptions {
  /** The address to write for a link: links between pages get their path written fresh. */
  href?(href: string): string;
}

/** Lists and quotes inside each other: a list takes two of these for each level. */
const DEEPEST = 400;
export function makeCodec(schema: Schema, extra: MarkdownRule[] = [], o: CodecOptions = {}): MarkdownCodec {
  const rules = [base, ...extra];
  const md = markdownIt('default', { html: true, linkify: false, typographer: false, maxNesting: DEEPEST });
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
        if (t.type === 'inline') t.children = inline(state.Token, t.children ?? [], state.tokens[i - 1]?.type === 'heading_open');
        out.push(t);
        continue;
      }
      let end = i;
      if (t.nesting === 1) for (let depth = 0; end < state.tokens.length; end++) if ((depth += state.tokens[end].nesting) === 0) break;
      // Inside a quote or a list the lines in the file have marks before them that do not belong to it.
      const own = t.type === 'html_block' ? t.content.replace(/\n+$/, '') : t.map ? lines(state.src, t.map) : t.content;
      out.push(token(state.Token, 'raw_block', own));
      i = end;
    }
    // The reader leaves out whatever is deeper than its limit. Such a page is kept and shown as it is written.
    state.tokens = out.some((t) => t.level >= DEEPEST - 4) ? [token(state.Token, 'raw_block', state.src.replace(/\n+$/, ''))] : out;
  });
  function inline(T: typeof Token, list: Token[], oneLine: boolean): Token[] {
    return list.map((t) => {
      if (known(t.type)) return t;
      // The only way to write a line break in a heading.
      if (oneLine && t.type === 'html_inline' && /^<br\s*\/?>$/i.test(t.content)) return new T('hardbreak', 'br', 0);
      if (t.type === 'image') return token(T, 'raw_inline', (t.meta as { source: string }).source);
      return token(T, 'raw_inline', t.content);
    });
  }

  const html = (line: string, first: boolean) => {
    const [t, words] = first ? md.parse(line, {}) : md.parse(`x\n${line}`, {}).slice(3);
    return first ? t.type !== 'paragraph_open' || !words.content : !!t;
  };
  const parser = new MarkdownParser(schema, md, read);
  const writer = new MarkdownSerializer(Object.assign({}, ...rules.map((r) => r.writeNodes)), Object.assign({}, ...rules.map((r) => r.writeMarks)), { hardBreakNodeName: 'hardBreak', strict: true });
  return {
    parse(text) {
      const doc = parser.parse(text);
      return doc.childCount ? doc : schema.topNodeType.createAndFill()!;
    },
    serialize(doc) {
      const out = writer.serialize(doc, { tightLists: true, href: o.href, html } as never).replace(/\n+$/, '') + '\n';
      // A line across the very top would make the first part look like another app's front matter.
      return out === '\n' ? '' : splitFront(out)[0] ? out.replace(/^---/, '***') : out;
    },
  };
}

/** A plain page's text as Markdown that looks the same: line breaks and indents stay. */
export function plainToMarkdown(text: string): string {
  if (!text.trim()) return '';
  // Indents carry meaning in a plain page and Markdown has no way to keep them outside code.
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length));
  if (/^[ \t]+\S/m.test(text)) return `${'`'.repeat(longest + 1)}\n${text.replace(/\n+$/, '')}\n${'`'.repeat(longest + 1)}\n`;
  const esc = (l: string) => l.replace(/([\\`*_[\]<>~|$])/g, '\\$1').replace(/^(#{1,6}\s|[-+]\s|=+$|-+$)/, '\\$1').replace(/^(\d+)([.)])(\s)/, '$1\\$2$3').replace(/^• /, '- ');
  return text.trim().split(/\n{2,}/).map((p) => p.split('\n').map(esc).reduce((a, l) => (a && !(l.startsWith('- ') || a.split('\n').pop()!.startsWith('- ')) ? `${a}\\\n${l}` : a ? `${a}\n${l}` : l), '')).join('\n\n') + '\n';
}
