// Files on their way: in the page at the place where they will be, and at the bottom of the window when that page is
// not in front.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../../app/Icon';
import { editorOf } from '../../app/PageView';
import type { App } from '../../core/app';
import { again, cancel, drawWith, jobs, type Job } from './add';

/** Small pictures are there before anyone could read a word about them. */
function useLate(ms = 250) {
  const [late, set] = useState(false);
  useEffect(() => { const t = setTimeout(() => set(true), ms); return () => clearTimeout(t); }, []);
  return late;
}

/** A button beside the words. The cursor stays where someone is writing; from the keyboard it goes back there. */
function Do({ children, run }: { children: string; run(): void }) {
  return <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={(e) => { const own = e.currentTarget === document.activeElement; run(); if (own) editorOf(app.active.value)?.focus(); }}>{children}</button>;
}

function Copying({ job, brief }: { job: Job; brief?: boolean }) {
  const state = job.state.value, part = Math.round(job.part.value * 100), late = useLate();
  if (state === 'failed') {
    return (
      <div class="arriving is-bad" role="alert">
        <Icon name="alert" /><span><b>{job.title} was not added.</b> {job.message}</span>
        <Do run={() => again(job)}>Try again</Do><Do run={() => cancel(job)}>Close</Do>
      </div>
    );
  }
  if (!late) return null;
  return (
    <div class="arriving">
      <Icon name="import" /><span>{state === 'waiting' ? 'Waiting: ' : brief ? 'Adding ' : ''}{job.title}</span>
      <progress max={100} value={part} aria-label={`Adding ${job.title}`} style={{ '--fill': `${part}%` }} /><small>{part}%</small>
      <Do run={() => cancel(job)}>Cancel</Do>
    </div>
  );
}

let app: App;
export function arrivals(a: App) {
  app = a;
  drawWith((job) => {
    const dom = document.createElement('div');
    dom.contentEditable = 'false';
    render(<Copying job={job} />, dom);
    return { dom, destroy: () => render(null, dom) };
  });
}

export function Elsewhere() {
  const here = app.active.value?.session.ref, away = jobs.value.filter((j) => j.page !== here);
  return away.length ? <div class="arriving-away">{away.slice(0, 3).map((j) => <Copying key={j.id} job={j} brief />)}</div> : null;
}
