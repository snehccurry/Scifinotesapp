import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Dialog } from '../../app/Dialog';
import { Icon } from '../../app/Icon';
import type { App } from '../../core/app';
import { depthOf, parentOf } from '../../core/names';
import type { Ref } from '../../storage/types';
import { exportTo, pagesIn, type Kind } from './export';
import { importPlan, picked, type ImportResult } from './import';
import { planImport, type Incoming, type Plan } from './plan';

const pages = (n: number) => (n === 1 ? '1 page' : `${n} pages`);

function Progress({ done, of, name }: { done: number; of: number; name: string }) {
  return (
    <div class="progress">
      <progress value={done} max={Math.max(1, of)} aria-label={name} style={{ '--fill': `${(done / Math.max(1, of)) * 100}%` }} />
      <p><span>{name}</span><small>{done} of {of}</small></p>
    </div>
  );
}

// ---------------------------------------------------------------- import ---

const incoming = signal<Plan | null>(null);
/** Show what the files would become, or, for a few single files, simply bring them in. */
export async function bringIn(app: App, files: Incoming[]) {
  if (!files.length) return;
  const plan = planImport(files);
  if (!plan.pages) return app.tell('Nothing to bring in. Pages can be made from .txt and .md files.', { tone: 'bad' });
  if (!files.some((f) => f.path.includes('/')) && plan.pages <= 20) { // a few files: no questions
    app.panel.value = null;
    const r = await app.change(() => importPlan(app, plan, app.section.value));
    if (!r) return;
    if (r.first) await app.openPage(r.first, { newTab: true });
    const lost = [...r.bad, ...r.left];
    return app.tell(`${r.pages ? `Brought in ${pages(r.pages)}.` : 'Nothing was brought in.'}${lost.length ? ` Left out: ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ` and ${lost.length - 3} more` : ''}` : ''}`, lost.length ? { tone: 'bad' } : {});
  }
  incoming.value = plan;
  app.panel.value = 'import';
}

export function ImportPanel({ app }: { app: App }) {
  const plan = incoming.value, [step, setStep] = useState<{ done: number; name: string } | null>(null), [result, setResult] = useState<ImportResult | null>(null);
  const stop = useRef(new AbortController()), into = app.section.value;
  const files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null);
  const close = () => {
    if (step && !result) return stop.current.abort();
    app.panel.value = null;
    incoming.value = null;
  };
  const take = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement, list = picked(input.files ?? []);
    input.value = '';
    if (list.length) void bringIn(app, list);
  };
  const run = async () => {
    if (!plan) return;
    setStep({ done: 0, name: '' });
    const r = await app.change(() => importPlan(app, plan, into, { onStep: (done, name) => setStep({ done, name }), signal: stop.current.signal }));
    if (!r) return close();
    if (r.first) await app.openPage(r.first, { newTab: true });
    if (!r.bad.length && !r.stopped && !r.left.length) {
      app.panel.value = null;
      incoming.value = null;
      app.tell(`Brought in ${pages(r.pages)}.`);
    } else setResult(r);
  };
  const left = [...(result?.bad ?? []), ...(result ? result.left.map((f) => `${f}: not used by any page`) : [])];
  return (
    <Dialog title="Import" onClose={close}>
      {!plan ? <>
        <p>Bring in notes from other apps: .txt and .md files, or a folder with folders in it. Pictures that a page shows come with it. Nothing is changed at the place they come from.</p>
        <div class="choices">
          <button type="button" class="card" onClick={() => files.current!.click()}><Icon name="page" size={20} /><b>Files</b><small>{into ? `Into ${app.titleOf(into)}` : 'Into a new section'}</small></button>
          <button type="button" class="card" onClick={() => folder.current!.click()}><Icon name="folder" size={20} /><b>A folder</b><small>Becomes a notebook or a section</small></button>
        </div>
        <p class="hint is-flush">You can also drop files and folders on your notebooks.</p>
        <input ref={files} type="file" multiple hidden accept=".txt,.md,.markdown" aria-label="Files to import" onChange={take} />
        <input ref={folder} type="file" hidden {...{ webkitdirectory: true }} aria-label="Folder to import" onChange={take} />
      </> : result ? <>
        <p>{result.stopped ? 'Stopped. ' : ''}{result.pages ? `Brought in ${pages(result.pages)}${result.files ? ` with ${result.files === 1 ? '1 file' : `${result.files} files`}` : ''}.` : 'Nothing was brought in.'}</p>
        {left.length > 0 && <><h3 class="small-head">Left out</h3><ul class="plain-list" tabIndex={0}>{left.slice(0, 200).map((b) => <li key={b}>{b}</li>)}{left.length > 200 && <li>and {left.length - 200} more</li>}</ul></>}
        <div class="dialog-buttons"><button type="button" class="solid" onClick={() => { app.panel.value = null; incoming.value = null; }}>Done</button></div>
      </> : step ? <>
        <Progress done={step.done} of={plan.pages} name={step.name} />
        <div class="dialog-buttons"><button type="button" class="quiet" onClick={() => stop.current.abort()}>Stop</button></div>
      </> : <>
        <p>This makes {pages(plan.pages)}:</p>
        <ul class="plan">
          {plan.sections.slice(0, 40).map((s) => (
            <li key={`${s.notebook}/${s.section}`}><Icon name={s.notebook ? 'notebook' : 'folder'} />
              <span>{s.notebook && <>{s.notebook} / </>}{s.section ?? (into ? app.titleOf(into) : 'Notes')}</span><small>{pages(s.pages.length)}</small></li>
          ))}
          {plan.sections.length > 40 && <li><span>and {plan.sections.length - 40} more sections</span></li>}
        </ul>
        <div class="dialog-buttons"><button type="button" class="quiet" onClick={close}>Cancel</button><button type="button" class="solid" onClick={() => void run()}>Bring them in</button></div>
      </>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- export ---

const what = signal<Ref | null>(null);
export function openExport(app: App, node: Ref) {
  what.value = node;
  app.panel.value = 'export';
}

const KINDS: { kind: Kind; title: string; about: string; icon: 'folder' | 'outside' | 'page' }[] = [
  { kind: 'folder', title: 'Files', about: 'Markdown and text files with their pictures and videos. Any app can open them, and this one can bring them back.', icon: 'folder' },
  { kind: 'html', title: 'Web page', about: 'One file with the pictures inside. Opens in any browser, also on a phone.', icon: 'outside' },
  { kind: 'pdf', title: 'PDF', about: 'To print or hand in. Pictures yes, videos and sound no.', icon: 'page' },
];
const last = signal<{ kind: Kind; paper: 'a4' | 'letter' }>({ kind: 'folder', paper: 'a4' });

export function ExportPanel({ app }: { app: App }) {
  const start = what.value!, [node, setNode] = useState(start), { kind, paper } = last.value;
  const [step, setStep] = useState<{ done: number; of: number; name: string } | null>(null), stop = useRef(new AbortController());
  const close = () => { if (step) stop.current.abort(); else app.panel.value = null; };
  useEffect(() => () => stop.current.abort(), []);
  const scopes: Ref[] = depthOf(start) === 3 ? [start, parentOf(start), parentOf(parentOf(start))] : depthOf(start) === 2 ? [start, parentOf(start)] : [start];
  const go = async () => {
    setStep({ done: 0, of: pagesIn(app, node).length, name: 'Waiting for a place' });
    try {
      const x = await exportTo(app, node, kind, { paper, signal: stop.current.signal, onStep: (done, of, name) => setStep({ done, of, name }) });
      if (x) {
        app.panel.value = null;
        return app.tell(`Exported to ${x.place}`, { action: { label: 'Show it', run: () => void x.reveal().catch((e) => app.tell(app.words(e), { tone: 'bad' })) } });
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) app.tell(app.words(e), { tone: 'bad' });
      else app.panel.value = null;
    }
    stop.current = new AbortController();
    setStep(null);
  };
  return (
    <Dialog title="Export" onClose={close}>
      {step ? <>
        <Progress done={step.done} of={step.of} name={step.name} />
        <div class="dialog-buttons"><button type="button" class="quiet" onClick={() => stop.current.abort()}>Stop</button></div>
      </> : <>
        {scopes.length > 1 && (
          <div class="radio-list" role="radiogroup" aria-label="What to export">
            {scopes.map((r) => (
              <label key={r}><input type="radio" name="scope" checked={node === r} onChange={() => setNode(r)} /><span>{['Notebook', 'Section', 'Page'][depthOf(r) - 1]} <b>{app.titleOf(r)}</b></span>{depthOf(r) < 3 && <small>{pages(pagesIn(app, r).length)}</small>}</label>
            ))}
          </div>
        )}
        <div class="choices is-tall" role="radiogroup" aria-label="As">
          {KINDS.map((k) => (
            <label key={k.kind} class={`card${kind === k.kind ? ' is-on' : ''}`}><input type="radio" name="kind" checked={kind === k.kind} onChange={() => { last.value = { ...last.value, kind: k.kind }; }} /><Icon name={k.icon} size={20} /><b>{k.title}</b><small>{k.about}</small></label>
          ))}
        </div>
        {kind === 'pdf' && (
          <fieldset class="choice"><legend>Paper</legend><div>{([['a4', 'A4'], ['letter', 'Letter']] as const).map(([v, t]) => <label key={v}><input type="radio" name="paper" checked={paper === v} onChange={() => { last.value = { ...last.value, paper: v }; }} /><span>{t}</span></label>)}</div></fieldset>
        )}
        <div class="dialog-buttons"><button type="button" class="quiet" onClick={close}>Cancel</button><button type="button" class="solid" disabled={!pagesIn(app, node).length} onClick={() => void go()}>Export…</button></div>
      </>}
    </Dialog>
  );
}
