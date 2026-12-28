// What pasted text becomes. Everything from outside is untrusted: HTML only ever goes through the editor's own
// parser into the nodes it knows, in a document that is not live, and text is only read as Markdown when it is some.
import { DOMParser as PMParser, type Node as PMNode, type ParseOptions, type Schema } from '@tiptap/pm/model';

/** Signs that code does not have. */
const SURE: RegExp[] = [
  /^(```|~~~)/m,
  /^\s*(?:[-*+]|\d+[.)]) \[[ xX]\] /m,
  /^\s*\|.*\|\s*\n\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/m,
  /^> \S/m,
  /^[-*+] \S.*\n\s*[-*+] \S/m,
  /^1[.)] \S.*\n\s*2[.)] \S/m,
];
/** Signs that also stand in code: a comment, `2 **x`, `run[i](x)`. */
const PERHAPS: RegExp[] = [
  /^#{2,6} \S/m,
  // One `#` is a comment, unless it stands by itself with an empty line or a sentence below it, as a heading does.
  /(?:^\s*|\n[ \t]*\n)# \S.*\n(?:[ \t]*\n|\p{Lu}[\p{Ll} '’](?=.* ).*\p{L}[.!?](?:\n|$))/u,
  /^\s*# \S.*\s*$/,
  /(?<![\w)\]])\[[^\]\n]+\]\([^)\s]+\)/,
  /(^|\s)\*\*\S[^*\n]*\*\*(?=\W|$)/m,
  /^\s*[-*+] \S.*\n\s*[-*+] \S/m,
  /^\s*1[.)] \S.*\n\s*2[.)] \S/m,
];
const LIST = /^\s*(?:[-*+]|\d+[.)])\s/;
const CODE_LINE = /^(?:#!.*|#include\b.*|import [\w.]+(?: as \w+)?(?:, [\w.]+)*|from [\w.]+ import .+|(?:async )?def \w+\(.*|class \w+(?:\(.*\))?:)$/;

/** Indented lines under a line that ends with a colon or an open bracket, or a line that only a program has. */
export function looksLikeCode(t: string): boolean {
  const lines = t.split('\n').filter((l) => l.trim()), deep = (l: string) => /^\s*/.exec(l)![0].length;
  return lines.some((l, i) => CODE_LINE.test(l.trimEnd()) || (/[:{([]\s*(?:#.*)?$/.test(l) && !LIST.test(l) && i + 1 < lines.length && deep(lines[i + 1]) > deep(l) && !LIST.test(lines[i + 1])));
}
export const looksLikeMarkdown = (t: string) => SURE.some((s) => s.test(t)) || (PERHAPS.some((s) => s.test(t)) && !looksLikeCode(t));

/** Whether the text that was pasted last is finished: its signs were read already, or are nothing but letters. */
export const pasted = { asItIs: false };

const HIGH: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '–': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const LOW: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋', '–': '₋', '=': '₌', '(': '₍', ')': '₎' };
const RAISED = 'sup, sub, [style*="vertical-align"]';
const INLINE = /^(?:span|font|a|b|strong|i|em|u|s)$/;
/**
 * A page has no small raised or lowered letters, and x² must not turn into x2. Numbers and signs become the letters made
 * for them, and everything else is written the way people type it: x^(a+b), v_max. Marks for notes, such as [1], stay.
 */
function powers(root: HTMLElement) {
  for (const el of [...root.querySelectorAll<HTMLElement>(RAISED)].reverse()) {
    let at: HTMLElement = el; // Google Docs has one more span around it
    while (!at.previousSibling && at.parentElement && INLINE.test(at.parentElement.localName)) at = at.parentElement;
    const t = (el.textContent ?? '').trim(), up = el.localName === 'sup' || el.style.verticalAlign === 'super', down = el.localName === 'sub' || el.style.verticalAlign === 'sub', before = at.previousSibling?.textContent ?? '';
    if (!t || (!up && !down) || el.querySelector(RAISED) || /^\[.*\]$|^(st|nd|rd|th|tm|sm|®|™|\*|†|‡)$/i.test(t) || el.querySelector('a') || el.closest('a')) continue;
    const map = up ? HIGH : LOW, all = [...t].map((c) => map[c]);
    if (all.every(Boolean)) el.textContent = all.join('');
    else if (/[\p{L}\p{N})\]]$/u.test(before)) el.textContent = `${up ? '^' : '_'}${(up ? t.length === 1 : /^[\p{L}\p{N}]+$/u.test(t)) ? t : `(${t})`}`;
  }
}

const says = (value: string, yes: RegExp) => (!value || /^(?:inherit|unset)$/.test(value) ? null : yes.test(value));
/** What letters can look like on a page: the tag for it, other tags that mean the same, and what a style says about it. */
const LOOKS: [tag: string, same: string, by: (s: CSSStyleDeclaration) => boolean | null][] = [
  ['strong', 'strong, b', (s) => says(s.fontWeight, /^(?:bold|[6-9]\d\d|1000)/)],
  ['em', 'em, i', (s) => says(s.fontStyle, /^(?:italic|oblique)/)],
  ['s', 's, strike, del', (s) => /line-through/.test(`${s.textDecoration} ${s.textDecorationLine}`) || null],
];
/** Other programs write bold, italic and crossed out as styles, and some have a `<b>` that is not bold. Here every run of letters gets the tags it needs. */
function looks(root: HTMLElement) {
  const doc = root.ownerDocument, walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  const has = (t: Text, [tag, same, by]: (typeof LOOKS)[number]): boolean => {
    for (let el = t.parentElement; el; el = el === root ? null : el.parentElement) {
      if (tag === 'strong' && /^(?:h[1-6]|th)$/.test(el.localName)) return false; // those are bold by themselves
      const it = by(el.style) ?? (el.matches(same) || null);
      if (it !== null) return it;
    }
    return false;
  };
  const want = texts.map((t) => LOOKS.filter((l) => has(t, l)).map(([tag]) => tag));
  for (const el of root.querySelectorAll<HTMLElement>(LOOKS.map(([, same]) => same).join())) {
    const span = doc.createElement('span');
    span.style.whiteSpace = el.style.whiteSpace;
    span.append(...el.childNodes);
    el.replaceWith(span);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[style]')) for (const name of ['font-weight', 'font-style', 'text-decoration', 'text-decoration-line']) el.style.removeProperty(name);
  texts.forEach((t, i) => {
    if (!/\S/.test(t.data) && !INLINE.test(t.parentElement!.localName)) return; // only the space between two blocks
    for (const tag of want[i]) {
      const el = doc.createElement(tag);
      t.replaceWith(el);
      el.append(t);
    }
  });
}

const MONO = /mono|consol|courier|menlo|monaco|code/i;
/** Not only lines of letters. */
const MORE = 'a[href], img, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre';
/** The lines of code that another editor, such as VS Code, copies as one `div` for each line, with every second space as one that does not break. */
function codeLines(el: Node): string {
  let out = '', next = false;
  const add = (n: Node) => {
    if (n.nodeType === 3) { if (next) out += '\n'; out += (n as Text).data; next = false; return; }
    const block = /^(?:div|p)$/i.test(n.nodeName), br = /^br$/i.test(n.nodeName);
    if (block && out && !out.endsWith('\n')) next = true;
    n.childNodes.forEach(add);
    if (br) { out += next ? '\n\n' : '\n'; next = false; } else if (block && !out.endsWith('\n')) next = true;
  };
  el.childNodes.forEach(add);
  return out.replace(/\n$/, '').replace(/\u00a0/g, ' ');
}

/**
 * The reader for pasted HTML. The policy of the window ignores every `style` in HTML that is made from text, until a
 * script sets it. So each one is set again here, in a document that is not live, before the editor's own parser looks.
 */
export const outside = {
  parseSlice(dom: HTMLElement, o: ParseOptions) {
    const styled = [...dom.querySelectorAll<HTMLElement>('[style]')].filter((el) => el.style);
    for (const el of styled) {
      el.style.cssText = el.getAttribute('style')!;
      if (!el.style.whiteSpace && /^(?:preserve|break)/.test(el.style.getPropertyValue('white-space-collapse'))) el.style.whiteSpace = 'pre-wrap';
    }
    // Code: one box with a line in each part, or a box for each line. One line, and anything that is more than letters, stays as it came.
    const box = (el: Element | null): el is HTMLElement => !!el && /^(?:div|p)$/.test(el.localName) && (el as HTMLElement).style?.whiteSpace === 'pre' && MONO.test((el as HTMLElement).style.fontFamily) && !el.querySelector(MORE);
    for (const el of styled) {
      if (!box(el) || !dom.contains(el) || el.closest('pre, table, li, blockquote')) continue;
      const all: HTMLElement[] = [el];
      for (let next = el.nextElementSibling; box(next); next = next.nextElementSibling) all.push(next);
      const code = all.map(codeLines).join('\n');
      if (!code.includes('\n')) { el.textContent = code; continue; }
      const as = dom.ownerDocument.createElement('pre');
      as.textContent = code;
      el.replaceWith(as);
      all.slice(1).forEach((x) => x.remove());
    }
    powers(dom);
    if (styled.length) looks(dom);
    return PMParser.fromSchema(o.context!.doc.type.schema).parseSlice(dom, o);
  },
} as unknown as PMParser;

/** Text as it stands: an empty line starts a new paragraph, every other line break stays one. */
export function paragraphs(text: string, schema: Schema): PMNode[] {
  return text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split(/\n{2,}/).map((p) => schema.nodes.paragraph.create(null, p.split('\n').flatMap((l, i) => [
    ...(i ? [schema.nodes.hardBreak.create()] : []),
    ...(l ? [schema.text(l)] : []),
  ])));
}
