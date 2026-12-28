// Putting pages and sections somewhere else, and turning plain pages into pages.
import { signal } from '@preact/signals';
import { ensureRich } from '../../app/insert';
import { Picker, best, type HitGroup } from '../../app/Picker';
import { addNodeMenu, addPanel } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { depthOf, isPlainName, parentOf } from '../../core/names';
import type { Ref } from '../../storage/types';

const moving = signal<Ref | null>(null);
function openMove(app: App, r: Ref) {
  moving.value = r;
  app.panel.value = 'move';
}

function MovePanel({ app }: { app: App }) {
  const r = moving.value!, page = depthOf(r) === 3, from = parentOf(r);
  const go = async (to: Ref) => {
    const was = app.titleOf(r), done = await app.move(r, to);
    if (done) app.tell(`“${was}” is in ${app.titleOf(to)} now.`, { action: { label: 'Undo', run: () => void app.move(done.to, from) } });
  };
  const groups = (typed: string): HitGroup[] => {
    const places = page
      ? app.tree.value.flatMap((n) => n.sections.map((s) => ({ ref: s.ref, title: s.title, side: n.title })))
      : app.tree.value.map((n) => ({ ref: n.ref, title: n.title, side: '' }));
    return [{ name: page ? 'Sections' : 'Notebooks', hits: best(places.filter((p) => p.ref !== from), typed, (p) => `${p.title} ${p.side}`, 60).map((p) => ({ key: p.ref, icon: page ? 'folder' : 'notebook', title: p.title, side: p.side, run: () => void go(p.ref) })) }];
  };
  return <Picker title={`Move “${app.titleOf(r)}” to`} placeholder={`Move “${app.titleOf(r)}” to`} icon="move" groups={groups} again={app.tree.value} onClose={() => { app.panel.value = null; }} />;
}

export function organize(app: App) {
  const here = () => app.active.value!.session.ref, main = () => !app.host.page && app.active.value !== null;
  const rich = async (r: Ref) => {
    const tab = await app.openPage(r);
    if (tab) await ensureRich(tab);
  };
  addPanel('move', MovePanel);
  addNodeMenu(10, (a, r) => (depthOf(r) > 1 && !a.host.page ? [{ label: 'Move to…', icon: 'move', run: () => openMove(a, r) }] : []));
  addNodeMenu(40, (_a, r) => (depthOf(r) === 3 && isPlainName(r) ? [{ label: 'Turn into a page', icon: 'page', run: () => void rich(r) }] : []));
  registerCommands(
    { id: 'page.move', title: 'Move this page to another section', group: 'Pages', when: main, run: () => openMove(app, here()) },
    { id: 'page.makeRich', title: 'Turn this plain page into a page', group: 'Pages', when: () => app.active.value?.session.kind === 'plain', run: () => rich(here()) },
  );
}
