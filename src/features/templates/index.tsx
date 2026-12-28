// Pages to start from: a few that come with the app, and every page in a notebook called "Templates".
import { useEffect, useMemo, useState } from 'preact/hooks';
import { addNewMenu, addNodeMenu, addPanel } from '../../app/slots';
import { Preview } from '../../app/Preview';
import { SplitDialog } from '../../app/SplitDialog';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { depthOf } from '../../core/names';
import type { PageMeta, Ref } from '../../storage/types';
import { BUILT_IN, fillIn } from './built-in';

const NOTEBOOK = 'Templates';
const shelf = (app: App) => app.tree.value.find((n) => n.title.toLowerCase() === NOTEBOOK.toLowerCase());

/** A copy of one of someone's own templates, with everything in it, in the section that is open. */
export async function fromPage(app: App, t: PageMeta) {
  const section = app.section.value;
  if (!section) return;
  const p = await app.change(async () => {
    const copy = await app.storage.copyPage(t.ref, section), doc = await app.storage.readPage(copy.ref), text = fillIn(doc.text);
    if (text !== doc.text) await app.storage.savePage(copy.ref, text, doc.rev);
    return copy;
  });
  const tab = p && (await app.openPage(p.ref, { newTab: true }));
  if (tab) app.wantTitle.value = tab.key;
}

export async function saveAsTemplate(app: App, page: Ref) {
  await app.tabs.value.find((t) => t.session.ref === page)?.session.settle();
  const made = await app.change(async () => {
    const nb = shelf(app)?.ref ?? (await app.storage.createNotebook(NOTEBOOK));
    const section = shelf(app)?.sections[0]?.ref ?? (await app.storage.createSection(nb, 'My templates'));
    return app.storage.copyPage(page, section);
  });
  if (made) app.tell(`“${made.title}” is a template now.`, { action: { label: 'Open it', run: () => void app.openPage(made.ref, { newTab: true }) } });
}

function TemplatesPanel({ app }: { app: App }) {
  const mine = useMemo(() => shelf(app)?.sections.flatMap((s) => s.pages) ?? [], [app.tree.value]);
  const [now, setNow] = useState(mine[0]?.ref ?? BUILT_IN[0].title), [text, setText] = useState<{ text: string; format: 'txt' | 'md'; from: Ref } | null>(null);
  const close = () => { app.panel.value = null; }, own = mine.find((p) => p.ref === now), ready = BUILT_IN.find((t) => t.title === now);
  useEffect(() => {
    if (ready) return setText({ text: fillIn(ready.text), format: 'md', from: 'Templates/Templates/None' });
    let on = true;
    app.storage.readPage(now).then((d) => { if (on) setText({ text: fillIn(d.text), format: d.format, from: now }); }, () => { if (on) setText(null); });
    return () => { on = false; };
  }, [now]);
  const make = () => {
    close();
    if (own) void fromPage(app, own);
    else if (ready) void app.newPage('rich', fillIn(ready.text), ready.title);
  };
  return (
    <SplitDialog title="New page from a template" onClose={close} now={now} onPick={setNow} onEnter={make} empty=""
      items={[...mine.map((p) => ({ key: p.ref, title: p.title, about: p.kind === 'plain' ? 'Plain page' : 'Page', group: 'Yours' })), ...BUILT_IN.map((t) => ({ key: t.title, title: t.title, about: t.about, group: 'Ready to use' }))]}
      foot={<><small>{mine.length ? 'Yours are the pages in the notebook “Templates”.' : 'To add your own, choose “Save as template” in a page’s menu.'}</small><span class="grow" /><button type="button" class="solid" onClick={make}>Make the page</button></>}>
      {text && <Preview app={app} {...text} label="What the page starts with" />}
    </SplitDialog>
  );
}

export function templates(app: App) {
  const main = () => !app.host.page;
  const open = () => { app.panel.value = 'templates'; };
  addPanel('templates', TemplatesPanel);
  addNewMenu(10, () => [{ label: 'Page from a template…', icon: 'template', run: open }]);
  addNodeMenu(35, (a, r) => (depthOf(r) === 3 && !a.host.page && !r.toLowerCase().startsWith('templates/') ? [{ label: 'Save as template', icon: 'template', run: () => void saveAsTemplate(a, r) }] : []));
  registerCommands(
    { id: 'page.fromTemplate', title: 'New page from a template', group: 'Pages', when: main, run: open },
    { id: 'page.saveTemplate', title: 'Save this page as a template', group: 'Pages', when: () => main() && app.active.value !== null, run: () => saveAsTemplate(app, app.active.value!.session.ref) },
  );
}
