import { useState } from 'preact/hooks';
import type { App } from '../core/app';
import { command, commands, run, type Command } from '../core/commands';
import { count } from '../core/say';
import { levelName, OPACITY_MIN } from '../core/settings';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Keys } from './Keys';
import { best, Lit, Picker, score, type Hit, type HitGroup } from './Picker';
import { slots } from './slots';

/** What was picked here before, the last one first. */
const lately = (app: App) => ((app.settings.value.more.recent as string[] | undefined) ?? []).filter((x) => typeof x === 'string');

/** What is named so comes before what is only kept in a place of that name. */
const inTitle = (title: string, typed: string) => (typed.trim() ? score(title, typed) : 0);

export function Palette({ app }: { app: App }) {
  const pages = app.tree.value.flatMap((n) => n.sections.flatMap((s) => s.pages.map((p) => ({ p, side: `${n.title} / ${s.title}`, all: `${p.title} ${s.title} ${n.title}` }))));
  const actions = commands().filter((c) => !c.shown && c.id !== 'app.palette' && (c.when?.() ?? true));
  const hit = (c: Command): Hit => ({ key: c.id, icon: 'chevron', title: c.title, side: c.group, keys: c.keys?.[0], run: () => {
    app.note('recent', [c.id, ...lately(app).filter((x) => x !== c.id)].slice(0, 12));
    void c.run();
  } });
  const groups = (typed: string): HitGroup[] => {
    const recent = lately(app), rank = (c: Command) => (c.danger ? -100 : inTitle(c.title, typed) + (typed && recent.includes(c.id) ? 0.15 : 0)), first = typed ? [] : recent.flatMap((id) => actions.filter((c) => c.id === id && !c.danger)).slice(0, 4);
    return [
      { name: typed ? 'Pages' : 'Changed last', hits: best(pages, typed, (x) => x.all, typed ? 8 : 5, (x) => x.p.modified / 1e16 + inTitle(x.p.title, typed)).map(({ p, side }) => ({ key: p.ref, icon: p.kind === 'plain' ? 'plain' : 'page', title: p.title, side, run: (ctrl) => void app.openPage(p.ref, { newTab: ctrl }) })) },
      { name: 'Used lately', hits: first.map(hit) },
      { name: 'Actions', hits: best(actions.filter((c) => !first.includes(c)), typed, (c) => `${c.title} ${c.group}`, typed ? 10 : 100, rank).map(hit) },
      ...slots.palette.map((f) => f(app, typed)),
    ];
  };
  return <Picker title="Search pages and actions" placeholder="Find a page or an action" groups={groups} again={app.tree.value} onClose={() => { app.panel.value = null; }} foot={<><span><kbd>Enter</kbd> opens</span><span><kbd>Ctrl</kbd><kbd>Enter</kbd> opens a page in a new tab</span></>} />;
}

const PLACES: Partial<Record<Command['group'], string>> = { '3D': 'In the 3D studio', Drawing: 'While you draw' };

/** `ctrl shift o` and `Ctrl+Shift+O` find that one, not every name with an o in it. */
const hasKeys = (keys: string, typed: string) => {
  const has = keys.toLowerCase().split('+');
  return typed.toLowerCase().split(/[\s+]+/).filter(Boolean).every((t) => has.some((k) => k === t || (t.length > 1 && k.startsWith(t))));
};

export function Shortcuts({ app }: { app: App }) {
  const [typed, setTyped] = useState('');
  const groups = new Map<string, { title: string; keys: string[] }[]>();
  for (const c of commands()) {
    const name = (c.scope && PLACES[c.group]) || c.group, keys = c.keys ?? [];
    if (keys.length && (score(`${c.title} ${name}`, typed) || keys.some((k) => hasKeys(k, typed)))) groups.set(name, [...(groups.get(name) ?? []), { title: c.title, keys: c.shown ? keys : keys.slice(0, 1) }]);
  }
  return (
    <Dialog title="Keyboard shortcuts" onClose={() => { app.panel.value = null; }} wide focusInside class="is-shortcuts">
      <label class="seek"><Icon name="search" /><input type="text" autofocus placeholder="Find a shortcut, by name or by key" aria-label="Find a shortcut" autocomplete="off" spellcheck={false} value={typed} onInput={(e) => setTyped(e.currentTarget.value)} /></label>
      <div class="shortcuts" tabIndex={0} role="region" aria-label="Shortcuts">
        {[...groups].map(([name, list]) => (
          <section key={name}><h3>{name}</h3>
            <dl>{list.map((c) => <div key={c.title}><dt><Lit text={c.title} typed={typed} /></dt><dd>{c.keys.map((k) => <Keys key={k} of={k} />)}</dd></div>)}</dl>
          </section>
        ))}
        {!groups.size && <p class="hint is-flush">No shortcut matches “{typed}”.</p>}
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

/** Another folder for the notes. The app starts again with it, and nothing is moved or deleted. */
async function otherFolder(app: App, usual: boolean) {
  const bad = (e: unknown) => app.tell(app.words(e), { tone: 'bad' });
  try {
    const f = usual ? null : await app.host.pickFolder(), now = app.info.value.notesFolder;
    if (!usual && !f) return;
    const has = f ? (f.notebooks ? `It has ${count(f.notebooks, 'notebook')} with ${count(f.pages, 'page')}.` : 'It has no notebooks yet. To take yours along, copy them there in File Explorer first.') : '';
    app.panel.value = null;
    if (!(await app.ask({ title: f ? 'Use this folder for your notes?' : 'Go back to the usual notes folder?', text: `${f ? `${f.place}\n` : ''}${has} The app closes and opens again. The notes you have now stay where they are, in ${now}.`.trim(), yes: 'Use it' }))) return;
    if (await app.finish()) await app.host.useFolder(f);
  } catch (e) { bad(e); }
}

export function SettingsPanel({ app }: { app: App }) {
  const s = app.settings.value, info = app.info.value, main = !app.host.page;
  const go = (id: string) => { app.panel.value = null; void run(id); };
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
        <div class="setting is-folder"><span>Notes folder<small>{info.notesFolder}</small></span>
          <div>
            <button type="button" class="quiet" onClick={() => void app.host.reveal('').catch((e) => app.tell(app.words(e), { tone: 'bad' }))}>Show</button>
            {main && <button type="button" class="quiet" onClick={() => void otherFolder(app, false)}>Change…</button>}
            {main && !info.usualFolder && <button type="button" class="quiet" onClick={() => void otherFolder(app, true)}>Use the usual one</button>}
          </div></div>
        {command('app.backup') && <div class="setting is-folder"><span>Backup<small>All notebooks in one file</small></span><div><button type="button" class="quiet" onClick={() => go('app.backup')}>Open</button></div></div>}
        <p class="about">Sci-fi Notes {info.version}. Your notes are ordinary files on this PC, and the app never goes online by itself.{command('app.licences') && <> <button type="button" class="link" onClick={() => go('app.licences')}>Licences</button></>}</p>
      </div>
    </Dialog>
  );
}
