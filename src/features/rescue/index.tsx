// Words from another time that never reached their page, because the disk was full or the app was stopped.
import { effect } from '@preact/signals';
import { useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import { addPanel } from '../../app/slots';
import type { App } from '../../core/app';
import type { Rescued } from '../../core/host';
import { parentOf } from '../../core/names';

/** Leave out what is on its page after all. */
export async function stillMissing(app: App, list: Rescued[]): Promise<Rescued[]> {
  const out: Rescued[] = [];
  for (const r of list) {
    const doc = await app.storage.readPage(r.page).catch(() => null);
    const same = (a: string) => a.replace(/\r\n?/g, '\n').trimEnd();
    if (!r.text.trim() || (doc && same(doc.text) === same(r.text))) await app.host.rescue.drop(r.key).catch(() => {});
    else out.push(r);
  }
  return out;
}

/** A page of their own, beside the page they were for. The copy goes only when that page is on the disk. */
export async function keep(app: App, r: Rescued) {
  const p = await app.change(async () => {
    const there = app.tree.value.flatMap((n) => n.sections).find((s) => s.ref === parentOf(r.page));
    const section = there?.ref ?? app.section.value ?? (await app.storage.createSection(app.tree.value[0]?.ref ?? (await app.storage.createNotebook('My notebook')), 'Notes'));
    return app.storage.createPage(section, `${r.title} (not saved before)`, r.format === 'md' ? 'rich' : 'plain', r.text);
  });
  if (!p) return false;
  await app.host.rescue.drop(r.key).catch(() => {});
  await app.openPage(p.ref, { newTab: true });
  return true;
}

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function RescuePanel({ app }: { app: App }) {
  const list = app.rescued.value, [sure, setSure] = useState<string | null>(null);
  const done = (r: Rescued) => {
    app.rescued.value = app.rescued.value.filter((x) => x.key !== r.key);
    if (!app.rescued.value.length) app.panel.value = null;
  };
  return (
    <Dialog title={list.length === 1 ? 'Some words were not saved' : 'Some pages were not saved'} onClose={() => { app.panel.value = null; }}>
      <p>The last time, the app could not save {list.length === 1 ? 'this' : 'these'}. A copy was kept for you.</p>
      <ul class="rescued">
        {list.map((r) => (
          <li key={r.key}>
            <h3>{r.title}</h3><small>{parentOf(r.page).replace('/', ' / ')}, {when.format(r.at)}</small>
            <pre tabIndex={0} aria-label={`Words of ${r.title}`}>{r.text.slice(0, 1200)}{r.text.length > 1200 ? '\n…' : ''}</pre>
            <div class="dialog-buttons">
              <button type="button" class="quiet is-danger" onClick={() => { if (sure !== r.key) return setSure(r.key); void app.host.rescue.drop(r.key).catch(() => {}); done(r); }}>{sure === r.key ? 'Really throw away' : 'Throw away'}</button>
              <button type="button" class="solid" onClick={() => void keep(app, r).then((ok) => ok && done(r))}>Keep as a page</button>
            </div>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function rescue(app: App) {
  addPanel('rescue', RescuePanel);
  if (app.host.page) return; // the main window asks
  let asked = false;
  effect(() => {
    const list = app.rescued.value;
    if (asked || !list.length) return;
    asked = true;
    void stillMissing(app, list).then((left) => {
      app.rescued.value = left;
      if (left.length) app.panel.value = 'rescue';
    });
  });
}
