// The panel that loads the studio.
import { useLayoutEffect, useState } from 'preact/hooks';
import { editorOf } from '../../app/PageView';
import type { App } from '../../core/app';
import { shown } from '../media/block';
import { opening } from './open';

/** Bring the drawing on the page into view, once its picture has its size. */
function find(src: string) {
  const block = [...document.querySelectorAll('.page:not([hidden]) .media.is-scene')].find((n) => shown.get(n)?.embed.value.src === src), img = block?.querySelector('img');
  if (!block || !img) return;
  const go = () => block.scrollIntoView({ block: 'nearest' });
  if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
}

export function StudioPanel({ app }: { app: App }) {
  const [View, setView] = useState<typeof import('./studio').StudioView | null>(null), [bad, setBad] = useState(false), [source] = useState(opening.value);
  const close = (src?: string | null) => { opening.value = null; app.panel.value = null; requestAnimationFrame(() => { editorOf(app.active.value)?.focus(); if (src) find(src); }); };
  useLayoutEffect(() => {
    if (!source) { app.panel.value = null; return; }
    (document.activeElement as HTMLElement | null)?.blur?.(); // keys typed while it loads are not for the page behind
    void import('./studio').then((m) => setView(() => m.StudioView), () => setBad(true));
  }, []);
  if (bad) return <section class="studio" aria-label="3D drawing"><div class="studio-sorry"><p>The 3D studio could not be loaded. Close the app and start it again.</p><button type="button" class="solid" onClick={() => close()}>Back to the page</button></div></section>;
  return View && source ? <View app={app} source={source} onClose={close} /> : <section class="studio" aria-busy="true" aria-label="3D drawing" />;
}
