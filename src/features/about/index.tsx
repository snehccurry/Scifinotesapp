import { useLayoutEffect, useState } from 'preact/hooks';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import { addPanel } from '../../app/slots';
import { SplitDialog } from '../../app/SplitDialog';
import { readLicences, type Part } from './list';

const FROM: Record<string, string> = { npm: 'The window', 'crates.io': 'The program', Microsoft: 'The program' };

/** Everything from other people that is inside the app, each with its own words. Works offline like the rest. */
function Licences({ app }: { app: App }) {
  const [parts, setParts] = useState<Part[] | null>(null);
  const [now, setNow] = useState<string | null>(null);
  useLayoutEffect(() => {
    let here = true;
    void import('../../../LICENCES.txt?raw').then((m) => {
      if (!here) return;
      const l = readLicences(m.default).parts.sort((a, b) => FROM[b.from].localeCompare(FROM[a.from]));
      setParts(l);
      setNow(l[0]?.key ?? null);
    });
    return () => { here = false; };
  }, []);
  if (!parts) return null;
  const p = parts.find((x) => x.key === now), close = () => { app.panel.value = null; };
  return (
    <SplitDialog title="Licences" onClose={close} now={now} onPick={setNow} onEnter={() => {}} empty=""
      items={parts.map((x) => ({ key: x.key, title: x.name, about: x.licence, group: FROM[x.from] }))}
      foot={<>
        <p class="hint">Made with the work of {parts.length} other projects. Thank you.</p>
        <span class="grow" />
        {p?.home && <button type="button" class="quiet" onClick={() => void app.host.openLink(p.home).catch((e) => app.tell(app.words(e), { tone: 'bad' }))}>Open its web page</button>}
        <button type="button" class="solid" onClick={close}>Done</button>
      </>}>
      {p && <div class="licence" tabIndex={0} role="region" aria-label={`Licence of ${p.name}`} key={p.key}><p>{p.name} {p.version}</p>{p.texts.map((t, i) => <pre key={i}>{t}</pre>)}</div>}
    </SplitDialog>
  );
}

export function about(app: App) {
  addPanel('licences', Licences);
  registerCommands({ id: 'app.licences', title: 'Licences', group: 'App', run: () => { app.panel.value = 'licences'; } });
}
