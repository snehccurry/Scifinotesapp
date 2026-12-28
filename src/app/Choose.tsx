// Small controls to choose one of a few, used by the 3D studio and the ink studio.
import { Icon, type IconName } from './Icon';
import { COLORS, type Color } from '../core/colors';

export function Pick<T extends string>({ label, now, options, set, wide }: { label: string; now: T; options: [T, string, IconName?][]; set(v: T): void; wide?: boolean }) {
  return <div class={`seg${wide ? ' is-wide' : ''}`} role="radiogroup" aria-label={label}>{options.map(([v, name, icon]) => <button key={v} type="button" role="radio" aria-checked={v === now} title={name} aria-label={name} onClick={() => set(v)}>{icon ? <Icon name={icon} /> : name}</button>)}</div>;
}
export const custom = (c: string | undefined) => (c?.startsWith('#') ? { '--tag': c } : undefined);
const say = (c: string) => c[0].toUpperCase() + c.slice(1);
/** The nine colours, and any other one. */
export function Hues({ now, set, label = 'Colour', auto }: { now: Color | undefined | null; set(c: Color, key?: string): void; label?: string; /** Lets the drawing choose the next colour. */ auto?(): void }) {
  const own = !!now?.startsWith('#');
  return (
    <div class="hues" role="radiogroup" aria-label={label}>
      {auto && <button type="button" class="hue is-auto" role="radio" aria-checked={!now} aria-label="A new colour each time" title="A new colour each time" onClick={auto} />}
      {COLORS.map((c) => <button key={c} type="button" class="hue" role="radio" aria-checked={now === c} aria-label={say(c)} title={say(c)} data-color={c} onClick={() => set(c)} />)}
      <label class={`hue is-own${own ? ' is-on' : ''}`} title="Another colour" style={custom(now ?? undefined)}><input type="color" aria-label="Another colour" value={own ? now! : '#ff7a3d'} onInput={(e) => set(e.currentTarget.value, 'colour')} />{!own && <Icon name="plus" size={11} />}</label>
    </div>
  );
}
