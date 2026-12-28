// The panel that loads the ink studio.
import { useLayoutEffect, useState } from 'preact/hooks';
import { editorOf } from '../../app/PageView';
import { Sorry } from '../../app/Sorry';
import type { App } from '../../core/app';
import { shown } from '../media/block';
import { opening } from './open';

/** Bring the drawing on the page into view, once its picture has its size. */
function find(src: string) {
  const block = [...document.querySelectorAll('.page:not([hidden]) :is(.media.is-ink, .media.is-image)')].find((n) => shown.get(n)?.embed.value.src === src), img = block?.querySelector('img');
  if (!block || !img) return;
  const go = () => block.scrollIntoView({ block: 'nearest' });
  if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
}
export function InkPanel({ app }: { app: App }) {
  const [View, setView] = useState<typeof import('./studio').InkView | null>(null), [bad, setBad] = useState(false), [source] = useState(opening.value);
  const close = (src?: string | null) => { opening.value = null; app.panel.value = null; requestAnimationFrame(() => { editorOf(app.active.value)?.focus(); if (src) find(src); }); };
  useLayoutEffect(() => {
    if (!source) { app.panel.value = null; return; }
    (document.activeElement as HTMLElement | null)?.blur?.(); // keys typed while it loads are not for the page behind
    void import('./studio').then((m) => setView(() => m.InkView), () => setBad(true));
  }, []);
  if (bad) return <Sorry label="Ink drawing" title="The ink studio did not open" onBack={() => close()}>Close the app and start it again. Your page is safe.</Sorry>;
  return View && source ? <View app={app} source={source} onClose={close} /> : <section class="studio" aria-busy="true" aria-label="Ink drawing" />;
}
