import type { App } from '../core/app';
import { commands } from '../core/commands';
import { levelName, OPACITY_MIN } from '../core/settings';
import { Dialog } from './Dialog';
import { best, Picker, type HitGroup } from './Picker';
import { slots } from './slots';

export function Palette({ app }: { app: App }) {
  const groups = (typed: string): HitGroup[] => {
    const pages = app.tree.value.flatMap((n) => n.sections.flatMap((s) => s.pages.map((p) => ({ p, side: `${n.title} / ${s.title}`, all: `${p.title} ${s.title} ${n.title}` }))));
    const actions = commands().filter((c) => !c.shown && c.id !== 'app.palette' && (c.when?.() ?? true));
    return [
      { name: 'Pages', hits: best(pages, typed, (x) => x.all, typed ? 8 : 5, (x) => x.p.modified / 1e16).map(({ p, side }) => ({ key: p.ref, icon: p.kind === 'plain' ? 'plain' : 'page', title: p.title, side, run: () => void app.openPage(p.ref) })) },
      { name: 'Actions', hits: best(actions, typed, (c) => `${c.title} ${c.group}`, typed ? 10 : 40, (c) => (c.danger ? -100 : 0)).map((c) => ({ key: c.id, icon: 'chevron', title: c.title, side: c.group, keys: c.keys?.[0], run: () => void c.run() })) },
      ...slots.palette.map((f) => f(app, typed)),
    ];
  };
  return <Picker title="Search pages and actions" placeholder="Find a page or an action" groups={groups} again={app.tree.value} onClose={() => { app.panel.value = null; }} />;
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
