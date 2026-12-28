// What pasted text becomes. Everything from outside is untrusted: HTML only ever goes through the editor's own
// parser into the nodes it knows, in a document that is not live, and text is only read as Markdown when it is some.
import type { Node as PMNode, Schema } from '@tiptap/pm/model';

const SIGNS: RegExp[] = [
  /^#{1,6} \S/m,
  /^(```|~~~)/m,
  /^\s*(?:[-*+]|\d+[.)]) \[[ xX]\] /m,
  /^\s*\|.*\|\s*\n\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/m,
  /\[[^\]\n]+\]\([^)\s]+\)/,
  /(^|\s)\*\*\S[^*\n]*\*\*(?=\W|$)/m,
  /^> \S/m,
  /^\s*[-*+] \S.*\n\s*[-*+] \S/m,
  /^\s*1[.)] \S.*\n\s*2[.)] \S/m,
];
export const looksLikeMarkdown = (t: string) => SIGNS.some((s) => s.test(t));

/** Text as it stands: an empty line starts a new paragraph, every other line break stays one. */
export function paragraphs(text: string, schema: Schema): PMNode[] {
  return text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split(/\n{2,}/).map((p) => schema.nodes.paragraph.create(null, p.split('\n').flatMap((l, i) => [
    ...(i ? [schema.nodes.hardBreak.create()] : []),
    ...(l ? [schema.text(l)] : []),
  ])));
}
