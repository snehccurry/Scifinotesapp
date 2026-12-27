import { useMemo, useRef, useState } from 'preact/hooks';
import type { App } from '../core/app';
import { commands } from '../core/commands';
import { levelName, OPACITY_MIN } from '../core/settings';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';

/** How well `text` answers what was typed: every word must be there; starts of words count for more. */
export function score(text: string, typed: string): number {
  const t = text.toLowerCase();
  let total = 1;
  for (const w of typed.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) return 0;
    total += i === 0 ? 4 : /[\s/\-(]/.test(t[i - 1]) ? 2 : 1;
  }
  return total / Math.sqrt(t.length + 8);
}

interface Hit { key: string; icon: IconName; title: string; side: string; keys?: string; run(): void }

export function Palette({ app }: { app: App }) {
  const [typed, setTyped] = useState(''), [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const close = () => { app.panel.value = null; };
  const hits = useMemo(() => {
    const pages: [number, Hit][] = [], actions: [number, Hit][] = [];
    for (const n of app.tree.value) for (const s of n.sections) for (const p of s.pages) {
      const v = score(`${p.title} ${s.title} ${n.title}`, typed);
      if (v) pages.push([v + p.modified / 1e16, { key: p.ref, icon: p.kind === 'plain' ? 'plain' : 'page', title: p.title, side: `${n.title} / ${s.title}`, run: () => void app.openPage(p.ref) }]);
    }
    for (const c of commands()) {
      if (c.shown || c.id === 'app.palette' || !(c.when?.() ?? true)) continue;
      const v = score(`${c.title} ${c.group}`, typed);
      if (v) actions.push([v, { key: c.id, icon: 'chevron', title: c.title, side: c.group, keys: c.keys?.[0], run: () => void c.run() }]);
    }
    const best = (l: [number, Hit][], n: number) => l.sort((a, b) => b[0] - a[0]).slice(0, n).map((x) => x[1]);
    return [{ name: 'Pages', hits: best(pages, typed ? 8 : 5) }, { name: 'Actions', hits: best(actions, typed ? 10 : 40) }].filter((g) => g.hits.length);
  }, [typed, app.tree.value]);
  const flat = hits.flatMap((g) => g.hits);
  const go = (h: Hit | undefined) => { if (h) { close(); h.run(); } };
  const step = (by: number) => {
    const i = (at + by + flat.length) % flat.length;
    setAt(i);
    requestAnimationFrame(() => list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }));
  };
  return (
    <Dialog title="Search pages and actions" onClose={close} bare>
      <div class="palette">
        <label class="palette-field"><Icon name="search" />
          <input autofocus type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={flat[at] ? `hit-${at}` : undefined} aria-label="Search pages and actions" placeholder="Find a page or an action" autocomplete="off" spellcheck={false} value={typed}
            onInput={(e) => { setTyped(e.currentTarget.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.isComposing || !flat.length) return;
              if (e.key === 'ArrowDown') step(1);
              else if (e.key === 'ArrowUp') step(-1);
              else if (e.key === 'Enter') go(flat[at]);
              else return;
              e.preventDefault();
            }} />
        </label>
        <div class="palette-list" id="palette-list" role="listbox" aria-label="Results" ref={list}>
          {hits.map((g) => (
            <div key={g.name} role="group" aria-label={g.name}>
              <h3>{g.name}</h3>
              {g.hits.map((h) => {
                const i = flat.indexOf(h);
                return (
                  <div key={h.key} id={`hit-${i}`} class="hit" role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={() => go(h)}>
                    <Icon name={h.icon} /><span>{h.title}</span><small>{h.side}</small>{h.keys && <kbd>{h.keys}</kbd>}
                  </div>
                );
              })}
            </div>
          ))}
          {!flat.length && <p class="hint">Nothing matches “{typed}”.</p>}
        </div>
      </div>
    </Dialog>
  );
}

export function Shortcuts({ app }: { app: App }) {
  const groups = new Map<string, { title: string; keys: string[] }[]>();
  for (const c of commands()) if (c.keys?.length) groups.set(c.group, [...(groups.get(c.group) ?? []), { title: c.title, keys: c.shown ? c.keys : c.keys.slice(0, 1) }]);
  return (
    <Dialog title="Keyboard shortcuts" onClose={() => { app.panel.value = null; }} wide>
      <div class="shortcuts">
        {[...groups].map(([name, list]) => (
          <section key={name}><h3>{name}</h3>
            <dl>{list.map((c) => <div key={c.title}><dt>{c.title}</dt><dd>{c.keys.map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick(v: T): void }) {
  return (
    <fieldset class="choice"><legend>{label}</legend>
      <div>{options.map(([v, text]) => <label key={v}><input type="radio" name={label} checked={v === value} onChange={() => onPick(v)} /><span>{text}</span></label>)}</div>
    </fieldset>
  );
}

/** How far a slider is lit. */
const fill = (v: number, min: number, max: number) => ({ '--fill': `${Math.min(100, ((v - min) / (max - min)) * 100)}%` });

export function SettingsPanel({ app }: { app: App }) {
  const s = app.settings.value, info = app.info.value;
  return (
    <Dialog title="Settings" onClose={() => { app.panel.value = null; }}>
      <div class="settings">
        <Choice label="Look" value={s.look} options={[['dark', 'Dark'], ['glass', 'Glass']]} onPick={(v) => { if (v !== s.look) app.toggleLook(); }} />
        <label class="setting"><span>Opacity<small>{levelName(s.opacity)}, {s.opacity}%</small></span>
          <input type="range" min={OPACITY_MIN} max={100} value={s.opacity} style={fill(s.opacity, OPACITY_MIN, 100)} onInput={(e) => app.setOpacity(Number(e.currentTarget.value))} /></label>
        <label class="setting"><span>Text size<small>{s.textSize} px</small></span>
          <input type="range" min={11} max={32} value={s.textSize} style={fill(s.textSize, 11, 32)} onInput={(e) => app.set({ textSize: Number(e.currentTarget.value) })} /></label>
        <Choice label="New pages start as" value={s.newPage} options={[['rich', 'Page'], ['plain', 'Plain text']]} onPick={(v) => app.set({ newPage: v })} />
        <Choice label="Movement" value={s.motion} options={[['system', 'Same as Windows'], ['less', 'Less'], ['full', 'Full']]} onPick={(v) => app.set({ motion: v })} />
        <label class="setting"><span>Pin on top<small>Stays above your video or slides</small></span><input type="checkbox" role="switch" checked={s.pinned} onChange={() => app.togglePin()} /></label>
        <label class="setting"><span>Single click opens a new tab</span><input type="checkbox" role="switch" checked={s.clickNewTab} onChange={() => app.set({ clickNewTab: !s.clickNewTab })} /></label>
        <div class="setting is-folder"><span>Notes folder<small>{info.notesFolder}</small></span></div>
        <p class="about">Sci-fi Notes {info.version}. Your notes are ordinary files on this PC, and the app never goes online.</p>
      </div>
    </Dialog>
  );
}
