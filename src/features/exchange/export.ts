import type { App } from '../../core/app';
import type { Export } from '../../core/host';
import { depthOf, isInside } from '../../core/names';
import type { PageMeta, Ref } from '../../storage/types';
import { anchor, loadColours, loadSizes, renderPage, SHEET } from './render';

export type Kind = 'folder' | 'html' | 'pdf';
export interface ExportOptions { onStep?(done: number, of: number, title: string): void; signal?: AbortSignal; paper?: 'a4' | 'letter' }

/** The pages in a notebook, section or page, in the order of the lists. */
export function pagesIn(app: App, node: Ref): PageMeta[] {
  return app.tree.value.flatMap((n) => n.sections.flatMap((s) => s.pages)).filter((p) => p.ref === node || (depthOf(node) < 3 && isInside(p.ref, node)));
}

const stopped = (o: ExportOptions) => { if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };

/** Everything as one document. `each` gets every page as it is ready, so a big notebook is never in memory whole. */
async function document_(app: App, node: Ref, o: ExportOptions, doc: Document, how: { picture(p: Ref, n: string): string; file(p: Ref, n: string): string }, each: (el: HTMLElement) => Promise<void>) {
  const pages = pagesIn(app, node), here = new Set(pages.map((p) => p.ref));
  const inside = (from: Ref, href: string) => { const to = app.follow(from, href)?.ref; return to && here.has(to) ? to : null; };
  if (pages.length > 1) {
    const nav = doc.createElement('nav'), list = doc.createElement('ol'), head = doc.createElement('h1');
    head.textContent = app.titleOf(node);
    for (const p of pages) {
      const li = doc.createElement('li'), a = doc.createElement('a');
      a.setAttribute('href', `#${anchor(p.ref)}`);
      a.textContent = p.title;
      li.append(a);
      list.append(li);
    }
    nav.append(head, list);
    const first = doc.createElement('article');
    first.append(nav);
    await each(first);
  }
  for (const [i, p] of pages.entries()) {
    stopped(o);
    o.onStep?.(i, pages.length, p.title);
    const d = await app.storage.readPage(p.ref);
    const [sizes] = await Promise.all([loadSizes(p.ref, d.text, (r, n) => app.storage.fileUrl(r, n)), loadColours([d.text])]);
    await each(renderPage(p, d.text, { ...how, inside, sizes }, doc));
  }
  return pages.length;
}

async function toHtml(app: App, node: Ref, x: Export, o: ExportOptions) {
  const doc = document.implementation.createHTMLDocument(''), title = doc.createElement('title');
  title.textContent = app.titleOf(node);
  // Pictures are written by the storage, straight from the file. A name nobody can guess marks their places.
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const marks: { page: Ref; name: string; picture: boolean }[] = [];
  const place = (page: Ref, name: string, picture: boolean) => `${token}-${marks.push({ page, name, picture }) - 1}-`;
  await x.text(`<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src 'self' file:; style-src 'unsafe-inline'">\n${title.outerHTML}\n<style>\nbody{margin:0;background:#fff}.doc{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 5rem}\n${SHEET}\n</style>\n</head>\n<body>\n<main class="doc">\n`);
  await document_(app, node, o, doc, { picture: (p, n) => place(p, n, true), file: (p, n) => place(p, n, false) }, async (el) => {
    for (const [i, part] of el.outerHTML.split(new RegExp(`(?:${token}-)(\\d+)-`)).entries()) {
      if (i % 2 === 0) { if (part) await x.text(part); continue; }
      stopped(o);
      const m = marks[Number(part)];
      try {
        if (m.picture) await x.picture(m.page, m.name);
        else await x.text((await x.attach(m.page, m.name)).split('/').map(encodeURIComponent).join('/'));
      } catch { /* the file is missing: the caption still says what it was */ }
    }
    await x.text('\n');
  });
  await x.text('</main>\n</body>\n</html>\n');
  await x.finish();
}

async function toPdf(app: App, node: Ref, x: Export, o: ExportOptions) {
  document.getElementById('print')?.remove();
  const box = document.createElement('div'), sheet = new CSSStyleSheet(), old = document.adoptedStyleSheets, name = document.title;
  box.id = 'print';
  box.className = 'doc';
  sheet.replaceSync(SHEET.replace(':root{color-scheme:light}', ''));
  document.adoptedStyleSheets = [...old, sheet];
  document.body.append(box);
  document.title = app.titleOf(node); // it is the title of the PDF
  try {
    const url = (p: Ref, n: string) => app.storage.fileUrl(p, n);
    await document_(app, node, o, document, { picture: url, file: url }, async (el) => {
      el.querySelectorAll('video, audio').forEach((v) => v.remove());
      box.append(el);
      await Promise.all([...el.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    });
    stopped(o);
    await x.pdf(o.paper ?? 'a4');
  } finally {
    box.remove();
    document.adoptedStyleSheets = old;
    document.title = name;
  }
}

/** Ask for the place, then write. Null when nobody picked one. */
export async function exportTo(app: App, node: Ref, kind: Kind, o: ExportOptions = {}): Promise<Export | null> {
  await Promise.all(app.tabs.value.map((t) => t.session.settle()));
  const x = await app.host.pickExport(kind, app.titleOf(node));
  if (!x) return null;
  try {
    if (kind === 'folder') await x.copy(node);
    else if (kind === 'html') await toHtml(app, node, x, o);
    else await toPdf(app, node, x, o);
    return x;
  } catch (e) {
    await x.cancel().catch(() => {});
    throw e;
  }
}
