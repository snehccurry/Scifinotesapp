// What pasted text becomes. Everything from outside is untrusted: HTML only ever goes through the editor's own
// parser into the nodes it knows, in a document that is not live, and text is only read as Markdown when it is some.
import type { Node as PMNode, Schema } from '@tiptap/pm/model';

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
  /^#{1,6} \S/m,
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
/**
 * A page has no small raised or lowered letters, and x² must not turn into x2. Numbers and signs become the letters made
 * for them, and everything else is written the way people type it: x^(a+b), v_max. Marks for notes, such as [1], stay.
 */
export function powers(html: string): string {
  if (!/<su[pb][\s>]|vertical-align:\s*su/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html'); // not live: nothing in it runs or loads
  for (const el of [...doc.querySelectorAll<HTMLElement>(RAISED)].reverse()) {
    const t = (el.textContent ?? '').trim(), up = el.localName === 'sup' || el.style.verticalAlign === 'super', down = el.localName === 'sub' || el.style.verticalAlign === 'sub', before = el.previousSibling?.textContent ?? '';
    if (!t || (!up && !down) || el.querySelector(RAISED) || /^\[.*\]$|^(st|nd|rd|th|tm|sm|®|™|\*|†|‡)$/i.test(t) || el.querySelector('a') || el.closest('a')) continue;
    const map = up ? HIGH : LOW, all = [...t].map((c) => map[c]);
    if (all.every(Boolean)) el.textContent = all.join('');
    else if (/[\p{L}\p{N})\]]$/u.test(before)) el.textContent = `${up ? '^' : '_'}${(up ? t.length === 1 : /^[\p{L}\p{N}]+$/u.test(t)) ? t : `(${t})`}`;
  }
  return doc.body.innerHTML;
}

/** Text as it stands: an empty line starts a new paragraph, every other line break stays one. */
export function paragraphs(text: string, schema: Schema): PMNode[] {
  return text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split(/\n{2,}/).map((p) => schema.nodes.paragraph.create(null, p.split('\n').flatMap((l, i) => [
    ...(i ? [schema.nodes.hardBreak.create()] : []),
    ...(l ? [schema.text(l)] : []),
  ])));
}
