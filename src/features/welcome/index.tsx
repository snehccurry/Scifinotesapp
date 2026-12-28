// The first minute: how see-through, on top or not, and off to the first page. People who come from the first app
// hear that their notes are here and unchanged.
import { effect } from '@preact/signals';
import { Dialog } from '../../app/Dialog';
import { Icon } from '../../app/Icon';
import { OpacityMeter } from '../../app/OpacityMeter';
import { addPanel } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { count } from '../../core/say';

/** The sample pages again, in a section of their own. */
export async function firstSteps(app: App) {
  const page = await app.change(async () => {
    const nb = app.tree.value[0]?.ref ?? (await app.storage.createNotebook('My notebook'));
    return app.host.firstPages(nb);
  });
  if (page) await app.openPage(page, { newTab: true });
}

function WelcomePanel({ app }: { app: App }) {
  const s = app.settings.value, tree = app.tree.value, close = () => { app.panel.value = null; }, old = app.info.value.first === 'upgrade';
  const pages = tree.reduce((n, nb) => n + nb.sections.reduce((m, x) => m + x.pages.length, 0), 0);
  return (
    <Dialog title={old ? 'Your notes are here' : 'Notes you can see through'} onClose={close} class="is-welcome">
      {old ? <>
        <p>{count(tree.length, 'notebook')} with {count(pages, 'page')}, just as you left them. Not one file was changed: old pages stay plain text files, and the first app can still open them.</p>
        <p>New pages can also hold pictures, videos, drawings and 3D. An old page can do that too once you turn it into one, and the app asks before it does.</p>
      </> : <p>Lay this window over a video, a slide or a book, and write while you watch. Try it here: the window behind this panel changes as you do.</p>}
      <div class="first-looks" role="radiogroup" aria-label="Look">
        {([['dark', 'Dark', 'Solid and calm', 'dark'], ['glass', 'Glass', 'See what is behind', 'glass']] as const).map(([v, title, about, icon]) => (
          <label key={v} class={`card${s.look === v ? ' is-on' : ''}`}><input type="radio" name="first-look" checked={s.look === v} onChange={() => { if (s.look !== v) app.toggleLook(); }} /><Icon name={icon} size={20} /><b>{title}</b><small>{about}</small></label>
        ))}
      </div>
      <div class="setting"><span>How solid<small>Your words never fade</small></span><OpacityMeter app={app} bars={app.narrow.value ? 12 : 20} /></div>
      <label class="setting"><span>Pin on top<small>Stays above the video</small></span><input type="checkbox" role="switch" checked={s.pinned} onChange={() => app.togglePin()} /></label>
      <div class="dialog-buttons">
        {old ? <button type="button" class="quiet" onClick={() => { close(); void firstSteps(app); }}>Show me the new things</button> : <button type="button" class="quiet" onClick={() => { app.panel.value = 'backup'; }}>I have a backup</button>}
        <button type="button" class="solid" onClick={close}>{old ? 'Go to my notes' : 'Start'}</button>
      </div>
    </Dialog>
  );
}

export function welcome(app: App) {
  if (app.host.page) return;
  addPanel('welcome', WelcomePanel);
  let asked = false;
  effect(() => {
    if (asked || !app.info.value.first) return;
    asked = true;
    app.panel.value = 'welcome';
  });
  registerCommands({ id: 'app.firstSteps', title: 'Add the first steps pages', group: 'App', run: () => firstSteps(app) });
}
