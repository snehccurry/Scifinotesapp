// Everything in one .zip, and back again. The work goes on when the panel is closed.
import { signal } from '@preact/signals';
import { useLayoutEffect, useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import { Icon } from '../../app/Icon';
import { Progress } from '../../app/Progress';
import { addOverlay, addPanel, slots } from '../../app/slots';
import type { App } from '../../core/app';
import { registerCommands } from '../../core/commands';
import type { BackupMade, BroughtBack, NewBackup, OldBackup } from '../../core/host';
import { bytes, clock, count, list, longDate, shortDate } from '../../core/say';
import { StoreError } from '../../storage/types';

type Job = { name: string; file: NewBackup | OldBackup; done: number; all: number };
const job = signal<Job | null>(null);
/** What came out of the last one, until the panel is closed. */
const result = signal<{ made: BackupMade; file: NewBackup } | { back: BroughtBack } | null>(null);
const picked = signal<OldBackup | null>(null);
const problem = signal('');

interface Last { at: number; place: string }
const last = (app: App) => app.settings.value.more.backup as Last | undefined;
export const backupName = (now = new Date()) => `Sci-fi Notes ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
/** What goes behind the name of a notebook that is here already. */
export const markFor = (at: number) => `backup ${shortDate(at)}`;

/** Run one long job, and keep looking how far it is. */
async function run<T>(name: string, file: NewBackup | OldBackup, work: () => Promise<T>): Promise<T | null> {
  job.value = { name, file, done: 0, all: 0 };
  const look = setInterval(() => void file.progress().then(([done, all]) => { if (job.value) job.value = { ...job.value, done, all }; }, () => {}), 200);
  try {
    return await work();
  } finally {
    clearInterval(look);
    job.value = null;
  }
}
const failed = (app: App, e: unknown) => {
  if (e instanceof StoreError ? e.code === 'cancelled' : (e as { code?: string })?.code === 'cancelled') problem.value = 'Stopped. Nothing was changed.';
  else problem.value = app.words(e);
  if (app.panel.value === 'backup') return;
  app.tell(problem.value, { tone: 'bad' });
  problem.value = '';
};
const start = () => { problem.value = ''; result.value = null; };

export async function backUp(app: App) {
  if (job.value) return;
  start();
  try {
    await Promise.all(app.tabs.value.map((t) => t.session.settle())); // the last words too
    const file = await app.host.pickBackup(backupName());
    if (!file) return;
    const made = await run('Backing up your notes', file, () => file.make());
    if (!made) return;
    app.note('backup', { at: made.at, place: file.place } satisfies Last);
    if (app.panel.value === 'backup') result.value = { made, file };
    else app.tell(`Backed up to ${file.place}`, { action: { label: 'Show it', run: () => void file.reveal() } });
  } catch (e) { failed(app, e); }
}
export async function openBackup(app: App) {
  if (job.value) return;
  start();
  try { picked.value = await app.host.openBackup(); } catch (e) { failed(app, e); }
}
export async function bringBack(app: App, from: OldBackup, names: string[]) {
  start();
  try {
    const back = await run(`Bringing back ${list(names)}`, from, () => from.bring(names, markFor(from.inside.at)));
    if (!back) return;
    picked.value = null;
    if (app.panel.value === 'backup' || back.damaged.length) result.value = { back }; // what is missing must be seen
    if (app.panel.value !== 'backup') app.tell(`${count(back.notebooks.length, 'notebook')} came back.${back.damaged.length ? ` ${count(back.damaged.length, 'file')} in the backup ${back.damaged.length === 1 ? 'was' : 'were'} damaged.` : ''}`, back.damaged.length ? { tone: 'bad', action: { label: 'See which', run: () => { app.panel.value = 'backup'; } } } : {});
  } catch (e) { failed(app, e); }
  // Also after a stop: the notebooks that were complete by then are here.
  await app.reload();
  app.host.announce({ kind: 'changed' });
}

const how = (j: Job) => (j.all ? `${bytes(j.done)} of ${bytes(j.all)}` : 'Looking');

function Pick({ app, from }: { app: App; from: OldBackup }) {
  const all = from.inside.notebooks, [on, setOn] = useState(() => new Set(all.filter((n) => !n.there).map((n) => n.name)));
  const flip = (n: string) => setOn((s) => { const x = new Set(s); if (!x.delete(n)) x.add(n); return x; });
  return <>
    <p>Backup of {longDate(from.inside.at)}, {clock(from.inside.at)}. {all.every((n) => n.there) ? 'You have all of these. Pick one to bring it in beside yours.' : 'Pick what to bring back. Nothing that is here now is replaced.'}</p>
    <ul class="picks">
      {all.map((n) => (
        <li key={n.name}><label>
          <input type="checkbox" checked={on.has(n.name)} onChange={() => flip(n.name)} />
          <Icon name="notebook" />
          <span><b data-color={n.color ?? undefined}>{n.title}</b><small>{[count(n.pages, 'page'), n.files ? count(n.files, 'file') : '', bytes(n.size)].filter(Boolean).join(', ')}{n.there && <><br />Comes in as “{n.title} ({markFor(from.inside.at)})”</>}</small></span>
        </label></li>
      ))}
    </ul>
    <div class="dialog-buttons">
      <button type="button" class="quiet" onClick={() => { picked.value = null; }}>Go back</button>
      <button type="button" class="solid" disabled={!on.size} onClick={() => void bringBack(app, from, all.map((n) => n.name).filter((n) => on.has(n)))}>{on.size > 1 ? `Bring back ${on.size} notebooks` : 'Bring back'}</button>
    </div>
  </>;
}

function BackupPanel({ app }: { app: App }) {
  const j = job.value, r = result.value, from = picked.value, was = last(app);
  useLayoutEffect(() => () => { if (!job.value) { start(); picked.value = null; } }, []);
  const close = () => { app.panel.value = null; };
  return (
    <Dialog title={from && !j ? 'Bring notes back' : 'Backup'} onClose={close}>
      <div role="status">{problem.value && <p class="note is-bad"><Icon name="alert" /><span>{problem.value}</span></p>}</div>
      {j ? <>
        <Progress done={j.done} of={j.all} name={j.name} side={how(j)} />
        <p class="hint is-flush">You can close this and go on writing.</p>
        <div class="dialog-buttons"><button type="button" class="quiet" onClick={() => void j.file.stop()}>Stop</button><button type="button" class="solid" onClick={close}>Close</button></div>
      </> : from ? <Pick key={from.place} app={app} from={from} /> : r && 'made' in r ? <>
        <p class="note is-good"><Icon name="check" /><span>{count(r.made.pages, 'page')}{r.made.files ? ` and ${count(r.made.files, 'file')}` : ''} from {count(r.made.notebooks, 'notebook')} are in the backup, {bytes(r.made.size)} in all. It was read back and is complete.</span></p>
        <p class="place">{r.file.place}</p>
        <div class="dialog-buttons"><button type="button" class="quiet" onClick={() => void r.file.reveal().catch((e) => failed(app, e))}>Show it</button><button type="button" class="solid" onClick={close}>Done</button></div>
      </> : r ? <>
        <p class="note is-good"><Icon name="check" /><span>{list(r.back.notebooks.map((n) => `“${app.titleOf(n)}”`), 6)} {r.back.notebooks.length === 1 ? 'is' : 'are'} back.</span></p>
        {r.back.damaged.length > 0 && <><p>These files were damaged in the backup and stayed out. Another backup may still have them.</p><ul class="plain-list" tabIndex={0} aria-label="Damaged files">{r.back.damaged.slice(0, 200).map((d) => <li key={d}>{d.replaceAll('/', ' / ')}</li>)}</ul></>}
        <div class="dialog-buttons"><button type="button" class="solid" onClick={() => { close(); app.showSection(app.tree.value.find((n) => n.ref === r.back.notebooks[0])?.sections[0]?.ref ?? null); }}>Go to {r.back.notebooks.length === 1 ? 'it' : 'the first'}</button></div>
      </> : <>
        <p>One .zip file with all notebooks: pages, pictures, videos, drawings and earlier versions. Any program that opens .zip files can read it.</p>
        <p>Keep it on another drive. If this PC breaks, a backup on it is gone too.</p>
        <div class="choices">
          <button type="button" class="card" onClick={() => void backUp(app)}><Icon name="export" size={20} /><b>Back up now…</b><small>{was ? `Last time: ${longDate(was.at)}, ${clock(was.at)}` : 'No backup made yet'}</small></button>
          <button type="button" class="card" onClick={() => void openBackup(app)}><Icon name="history" size={20} /><b>Bring notes back…</b><small>From a backup made by this app</small></button>
        </div>
        <p class="hint is-flush">What is in the trash does not go into a backup.</p>
      </>}
    </Dialog>
  );
}

/** At the bottom of the window while the panel is closed. */
function Going({ app }: { app: App }) {
  const j = job.value;
  if (!j || app.panel.value === 'backup') return null;
  const part = j.all ? Math.floor((j.done / j.all) * 100) : 0;
  return (
    <div class="arriving-away"><div class="arriving">
      <Icon name="export" /><span>{j.name}</span><progress max={100} value={part} aria-label={j.name} style={{ '--fill': `${part}%` }} /><small>{part}%</small>
      <button type="button" onClick={() => void j.file.stop()}>Stop</button>
    </div></div>
  );
}

export function backup(app: App) {
  if (app.host.page) return;
  addPanel('backup', BackupPanel);
  addOverlay(Going);
  registerCommands({ id: 'app.backup', title: 'Back up, or bring notes back', group: 'App', keys: ['Ctrl+Shift+B'], run: () => { app.panel.value = 'backup'; } });
  slots.appMenu.push({ command: 'app.backup', order: 21 });
  app.beforeClose.push(async () => {
    const j = job.value;
    if (!j) return true;
    if (!(await app.ask({ title: `${j.name} is not finished`, text: 'Closing stops it. Nothing half-done stays behind.', yes: 'Stop and close', danger: true }))) return false;
    await job.value?.file.stop();
    for (let i = 0; job.value && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
    return true;
  });
}
