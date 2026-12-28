// Pages as a document for other places: one web page, or paper. Built as elements in a document that is not live,
// so words can never turn into code, and no address from a page is loaded while it is being made.
import { getSchema } from '@tiptap/core';
import type { Mark, Node as PMNode, Schema } from '@tiptap/pm/model';
import { kindOf } from '../../core/kinds';
import { isWebLink } from '../../core/links';
import { languageOf, languageReady, paint } from '../../editor/rich/languages';
import { markdownRules, richExtensions } from '../../editor/rich/schema';
import { readEmbed, type Embed } from '../../format/embed';
import { makeCodec, splitFront } from '../../format/markdown';
import type { PageMeta, Ref } from '../../storage/types';
import { clock, cropOf, trimOf } from '../media/maths';
import { layersOf } from '../media/over';

export interface RenderOptions {
  /** The address for a picture. */
  picture(page: Ref, name: string): string;
  /** The address for a video, a sound or any other file. */
  file(page: Ref, name: string): string;
  /** The page a link leads to, when it is in the same document. */
  inside(from: Ref, href: string): Ref | null;
  /** Width by height of a picture, for the ones that are cropped. */
  sizes?: Map<string, number>;
}
const isPicture = (name: unknown): name is string => typeof name === 'string' && kindOf(name) === 'image';
let schema: Schema | undefined;
const pageSchema = () => (schema ??= getSchema(richExtensions(null)));
export const anchor = (r: Ref) => `page-${[...r].reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)!) >>> 0, 7).toString(36)}`;

export function renderPage(page: PageMeta, text: string, o: RenderOptions, doc: Document): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids);
    return e;
  };
  const article = el('article', '', el('h1', '', page.title));
  article.id = anchor(page.ref);
  if (page.kind === 'plain') {
    article.append(el('pre', 'plain', text));
    return article;
  }

  const mark = (m: Mark, inner: Node): Node => {
    const tag = { bold: 'strong', italic: 'em', strike: 's', code: 'code' }[m.type.name] as 'strong' | undefined;
    if (tag) return el(tag, '', inner as HTMLElement);
    if (m.type.name !== 'link') return inner;
    const href = String(m.attrs.href), to = o.inside(page.ref, href), a = el('a', '', inner as HTMLElement);
    if (to) a.setAttribute('href', `#${anchor(to)}`);
    else if (isWebLink(href)) { a.setAttribute('href', href); a.rel = 'noreferrer'; } else return inner; // the page it leads to is not in here
    return a;
  };
  const embed = (e: Embed) => {
    const wide = Number(e.data.width), fig = el('figure'), width = wide > 0 && wide <= 100 ? `${wide}%` : '';
    if (['left', 'right', 'center'].includes(String(e.data.align))) fig.dataset.align = String(e.data.align);
    const picture = (name: string, alt: string, part = '') => { const i = el('img'); i.setAttribute('src', o.picture(page.ref, name) + part); i.alt = alt; return i; };
    if (isPicture(e.src)) {
      // Ink is written on clear paper: on white it gets darker colours. See svgOf in features/ink/draw.ts.
      const img = picture(e.src, e.alt, e.type === 'ink' ? '#print' : ''), crop = cropOf(e.data), shape = o.sizes?.get(sizeKey(page.ref, e.src)), over = layersOf(e).map((n) => { const i = picture(n, ''); i.className = 'over'; return i; });
      if (crop && shape) {
        // A window over the picture, in a way that every browser and printer knows.
        const [x, y, w, h] = crop, box = el('div', 'crop', img, ...over), ratio = (shape * w) / h;
        box.style.width = width || '100%';
        if (!width) box.style.maxWidth = `${Math.round(26 * ratio)}rem`;
        box.style.aspectRatio = String(Math.round(ratio * 1000) / 1000);
        for (const i of [img, ...over]) Object.assign(i.style, { width: `${1e4 / w}%`, height: over.length ? `${1e4 / h}%` : '', left: `${(-100 * x) / w}%`, top: `${(-100 * y) / h}%` });
        fig.append(box);
      } else {
        const box = over.length ? el('div', 'inked', img, ...over) : img;
        if (width) box.style.width = width;
        fig.append(box);
      }
    } else if (e.type === 'video' || e.type === 'audio') {
      const v = el(e.type as 'video');
      v.controls = true;
      v.preload = 'metadata';
      const { from, to, cut } = trimOf(e.data, Infinity), part = !cut ? '' : Number.isFinite(to) ? `, from ${clock(from)} to ${clock(to)}` : `, from ${clock(from)}`;
      v.setAttribute('src', o.file(page.ref, e.src) + (cut ? `#t=${from}${Number.isFinite(to) ? `,${to}` : ''}` : ''));
      if (width && e.type === 'video') v.style.width = width;
      if (e.type === 'video' && isPicture(e.data.poster)) {
        v.setAttribute('poster', o.picture(page.ref, e.data.poster));
        const cover = picture(e.data.poster, '');
        cover.className = 'on-paper';
        fig.append(cover);
      }
      fig.append(v, el('p', 'on-paper', `${e.type === 'video' ? 'Video' : 'Sound'}: ${e.src}${part}`));
    } else {
      const a = el('a', '', e.src);
      a.setAttribute('href', o.file(page.ref, e.src));
      fig.append(a);
    }
    if (e.alt) fig.append(el('figcaption', '', e.alt));
    return fig;
  };
  const kids = (n: PMNode, into: HTMLElement) => { n.forEach((c) => into.append(draw(c))); return into; };
  const draw = (n: PMNode): Node => {
    switch (n.type.name) {
      case 'text': return n.marks.reduceRight((inner, m) => mark(m, inner), doc.createTextNode(n.text!) as Node);
      case 'paragraph': return n.childCount ? kids(n, el('p')) : el('p', '', el('br'));
      case 'heading': return kids(n, el(`h${Math.min(6, Number(n.attrs.level) + 1)}` as 'h2'));
      case 'bulletList': return kids(n, el('ul'));
      case 'orderedList': { const l = el('ol'); if (n.attrs.start !== 1) l.start = n.attrs.start; return kids(n, l); }
      case 'listItem': {
        if (n.attrs.checked === null) return kids(n, el('li'));
        const box = el('span', 'box', n.attrs.checked ? '☑' : '☐'), words = kids(n, el('div'));
        box.setAttribute('role', 'img');
        box.setAttribute('aria-label', n.attrs.checked ? 'Done' : 'Not done');
        return el('li', n.attrs.checked ? 'task is-done' : 'task', box, words);
      }
      case 'blockquote': return kids(n, el('blockquote'));
      case 'horizontalRule': return el('hr');
      case 'hardBreak': return el('br');
      case 'codeBlock': {
        const code = el('code'), lang = languageOf(n.attrs.language), t = n.textContent;
        let at = 0;
        for (const p of lang ? paint(lang, t) : []) {
          if (p.from < at) continue;
          code.append(t.slice(at, p.from), el('span', p.class, t.slice(p.from, p.to)));
          at = p.to;
        }
        code.append(t.slice(at));
        return el('pre', '', code);
      }
      case 'table': return el('div', 'table', kids(n, el('table')));
      case 'tableRow': return kids(n, el('tr'));
      case 'tableHeader': case 'tableCell': {
        const c = el(n.type.name === 'tableHeader' ? 'th' : 'td');
        if (n.attrs.align) c.dataset.align = n.attrs.align;
        n.forEach((p) => p.forEach((x) => c.append(draw(x))));
        return c;
      }
      case 'embed': return embed(n.attrs as Embed);
      case 'wiki': {
        const words = String(n.attrs.source).slice(2, -2).split('|').pop()!, to = o.inside(page.ref, n.attrs.source);
        if (!to) return doc.createTextNode(words);
        const a = el('a', '', words);
        a.setAttribute('href', `#${anchor(to)}`);
        return a;
      }
      case 'rawBlock': return el('pre', 'raw', n.attrs.source);
      case 'rawInline': return /^<!--/.test(n.attrs.source) ? doc.createTextNode('') : el('code', '', n.attrs.source);
      default: return n.isTextblock || n.childCount ? kids(n, el('div')) : doc.createTextNode(n.textContent);
    }
  };
  makeCodec(pageSchema(), markdownRules()).parse(splitFront(text)[1]).forEach((n) => article.append(draw(n)));
  return article;
}

const sizeKey = (page: Ref, name: string) => `${page}/${name}`;
/** Cropped pictures need their shape before the page is drawn. */
export async function loadSizes(page: Ref, text: string, url: (page: Ref, name: string) => string): Promise<Map<string, number>> {
  const all = new Map<string, number>(), names = new Set(text.split('\n').map((l) => readEmbed(l.trim())).filter((e) => e && isPicture(e.src) && cropOf(e.data)).map((e) => e!.src));
  await Promise.all([...names].map(async (n) => {
    const i = new Image();
    i.src = url(page, n);
    await i.decode().catch(() => {});
    if (i.naturalWidth && i.naturalHeight) all.set(sizeKey(page, n), i.naturalWidth / i.naturalHeight);
  }));
  return all;
}

/** Load the colours for the code on these pages first: drawing cannot wait. */
export async function loadColours(texts: string[]) {
  const names = new Set(texts.flatMap((t) => [...t.matchAll(/^[ \t>\d.*+-]*(?:```+|~~~+)([^\s`{]+)/gm)].map((m) => m[1])));
  await Promise.all([...names].map((n) => { const l = languageOf(n); return l && languageReady(l); }));
}

/** Looks the same on a screen, on paper and in someone else's browser: dark words on white. */
export const SHEET = `
:root{color-scheme:light}
.doc{font:16px/1.6 "Segoe UI",system-ui,-apple-system,sans-serif;color:#17212b;overflow-wrap:anywhere}
.doc article+article{margin-top:4em;padding-top:1.5em;border-top:1px solid #cfd9e0}
.doc h1,.doc h2,.doc h3,.doc h4,.doc h5,.doc h6{line-height:1.25;margin:1.5em 0 .5em;color:#0b2b38;font-weight:600}
.doc h1{font-size:1.9em;font-weight:300;margin-top:0;color:#08667a;border-bottom:1px solid #9fd3de;padding-bottom:.25em}
.doc h2{font-size:1.4em}.doc h3{font-size:1.18em}.doc h4,.doc h5,.doc h6{font-size:1em}
.doc p,.doc ul,.doc ol,.doc pre,.doc blockquote,.doc figure,.doc .table{margin:.8em 0}
.doc p{white-space:pre-wrap}.doc li>p,.doc li>div>p{margin:.2em 0}.doc ul,.doc ol{padding-left:1.6em}
.doc .task{list-style:none;display:flex;gap:.5em;margin-left:-1.4em}.doc .task>div{flex:1}.doc .is-done>div{color:#5b6b76}
.doc a{color:#08667a}.doc hr{border:0;border-top:1px solid #cfd9e0;margin:2em 0}
.doc blockquote{border-left:3px solid #9fd3de;padding-left:1em;color:#42525e;margin-left:0;margin-right:0}
.doc code,.doc pre{font-family:"Cascadia Mono",Consolas,ui-monospace,monospace;font-size:.92em}
.doc :not(pre)>code{background:#eef4f6;border-radius:3px;padding:.1em .3em}
.doc pre{background:#f4f8f9;border:1px solid #dbe6ea;border-radius:5px;padding:.8em 1em;white-space:pre-wrap;tab-size:4}
.doc pre.plain{background:none;border:0;padding:0}.doc pre.raw{border-style:dashed;color:#5b6b76}
.doc .table{overflow-x:auto}.doc table{border-collapse:collapse}
.doc th,.doc td{border:1px solid #c6d4db;padding:.35em .7em;text-align:left;vertical-align:top}.doc th{background:#eef4f6}
.doc [data-align=center]{text-align:center}.doc [data-align=right]{text-align:right}
.doc img,.doc video{max-width:100%;height:auto}.doc .crop{position:relative;overflow:hidden;max-width:100%;display:inline-block}.doc .crop img{position:absolute;max-width:none}.doc .inked{position:relative;display:inline-block;max-width:100%}.doc .inked img{display:block}.doc .inked[style*=width] img:first-child{width:100%}.doc .inked .over{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none}.doc figcaption{color:#5b6b76;font-size:.88em}
.doc nav ol{columns:2 260px}.doc nav h2{font-size:1em}
.doc .on-paper{display:none}
.doc .tok-keyword{color:#7a2fb0}.doc .tok-string,.doc .tok-string2{color:#0a6b3d}.doc .tok-comment{color:#64757f;font-style:italic}
.doc .tok-number,.doc .tok-bool,.doc .tok-atom,.doc .tok-literal{color:#9a4b00}.doc .tok-variableName2,.doc .tok-definition{color:#0a5a8a}.doc .tok-typeName,.doc .tok-className{color:#08667a}
@media print{
.doc{font-size:11pt}.doc article+article{break-before:page;border:0;margin:0;padding:0}
.doc h1,.doc h2,.doc h3{break-after:avoid}.doc figure,.doc tr,.doc blockquote{break-inside:avoid}
.doc img{max-height:230mm}.doc .crop img{max-height:none}.doc video,.doc audio{display:none}.doc img.on-paper{max-height:90mm}.doc .on-paper{display:block;color:#5b6b76}
.doc a{text-decoration:none}}
`.trim();
