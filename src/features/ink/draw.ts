// How ink looks: every stroke as one path, for the screen and for the picture that other apps show.
import { COLORS, hexOf, ON_WHITE } from '../../core/colors';
import { CELL, contents, pathsOf, reach, round, shownPart, strokesOf, type Ink, type Stroke } from './model';

/** A filled shape, or a line with a thickness. */
export interface Look { d: string; width: number | null }
/** Highlighter lets through what is below it. */
export const MARKER = 0.4;

/** More points on the way, on a soft curve through the ones that are there. */
function soften(at: readonly number[], r: readonly number[]): { x: number; y: number; r: number }[] {
  const n = at.length / 2, P = (i: number) => ({ x: at[i * 2], y: at[i * 2 + 1] }), out = [{ ...P(0), r: r[0] }];
  for (let i = 0; i + 1 < n; i++) {
    const p1 = P(i), p2 = P(i + 1), p0 = i ? P(i - 1) : p1, p3 = i + 2 < n ? P(i + 2) : p2, l = Math.hypot(p2.x - p1.x, p2.y - p1.y), steps = Math.max(1, Math.min(16, Math.round(l / 5)));
    // The curve leaves each point in the direction of its neighbours, but never faster than the distance there: a long
    // straight piece after a short one stays straight.
    const pull = (a: typeof p0, b: typeof p0, near: number) => { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = Math.min(near, d / 2) * 0.9; return { x: ((b.x - a.x) / d) * k, y: ((b.y - a.y) / d) * k }; };
    const m1 = pull(p0, p2, l), m2 = pull(p1, p3, l);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t, h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = 3 * t2 - 2 * t3, h4 = t3 - t2;
      out.push({ x: h1 * p1.x + h2 * m1.x + h3 * p2.x + h4 * m2.x, y: h1 * p1.y + h2 * m1.y + h3 * p2.y + h4 * m2.y, r: r[i] + (r[i + 1] - r[i]) * t });
    }
  }
  return out;
}
const n2 = (v: number) => String(round(v));

/** A pen line with its own thickness everywhere: down one side, round the end, back on the other. */
function ribbon(at: readonly number[], r: readonly number[]): string {
  const p = soften(at, r).filter((q, i, l) => !i || Math.hypot(q.x - l[i - 1].x, q.y - l[i - 1].y) > 0.01);
  if (p.length === 1) { const { x, y, r: q } = p[0]; return `M${n2(x - q)} ${n2(y)}a${n2(q)} ${n2(q)} 0 1 1 ${n2(2 * q)} 0a${n2(q)} ${n2(q)} 0 1 1 ${n2(-2 * q)} 0Z`; }
  const way = p.map((_, i) => { const j = Math.min(i, p.length - 2), a = p[j], b = p[j + 1], l = Math.hypot(b.x - a.x, b.y - a.y); return [(b.x - a.x) / l, (b.y - a.y) / l]; });
  // At a sharp corner one piece ends round and the next begins round; together they make the corner.
  const cuts = [0];
  for (let i = 1; i + 1 < p.length; i++) if (way[i - 1][0] * way[i][0] + way[i - 1][1] * way[i][1] < 0.35) cuts.push(i);
  cuts.push(p.length - 1);
  let d = '';
  for (let c = 0; c + 1 < cuts.length; c++) {
    const [from, to] = [cuts[c], cuts[c + 1]], left: string[] = [], right: string[] = [];
    for (let i = from; i <= to; i++) {
      const a = way[Math.max(from, i - 1)], b = way[Math.min(i, to - 1)], l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1, [nx, ny] = [-(a[1] + b[1]) / l, (a[0] + b[0]) / l], q = p[i];
      left.push(`${n2(q.x + nx * q.r)} ${n2(q.y + ny * q.r)}`);
      right.push(`${n2(q.x - nx * q.r)} ${n2(q.y - ny * q.r)}`);
    }
    const [r0, r1] = [n2(p[from].r), n2(p[to].r)];
    d += `M${left.join('L')}A${r1} ${r1} 0 0 0 ${right.at(-1)}L${right.reverse().slice(1).join('L')}A${r0} ${r0} 0 0 0 ${left[0]}Z`;
  }
  return d;
}
/** A line as thick everywhere, through soft corners. */
function smooth(at: readonly number[]): string {
  if (at.length === 2) return `M${n2(at[0])} ${n2(at[1])}h0.01`;
  let d = `M${n2(at[0])} ${n2(at[1])}`;
  for (let i = 2; i + 3 < at.length; i += 2) d += `Q${n2(at[i])} ${n2(at[i + 1])} ${n2((at[i] + at[i + 2]) / 2)} ${n2((at[i + 1] + at[i + 3]) / 2)}`;
  return `${d}L${n2(at.at(-2)!)} ${n2(at.at(-1)!)}`;
}
const looks = new WeakMap<Stroke, Look>();
export function lookOf(s: Stroke): Look {
  const known = looks.get(s);
  if (known) return known;
  const n = s.at.length / 2, [a, b, c, e] = s.at, rx = Math.abs(c - a) / 2, ry = Math.abs(e - b) / 2;
  const look: Look = s.tool === 'pen' ? { d: ribbon(s.at, Array.from({ length: n }, (_, i) => reach(s.size, s.press?.[i]))), width: null }
    : s.tool === 'marker' ? { d: smooth(s.at), width: s.size }
    : s.tool === 'oval' ? { d: `M${n2(Math.min(a, c))} ${n2((b + e) / 2)}a${n2(rx)} ${n2(ry)} 0 1 1 ${n2(2 * rx)} 0a${n2(rx)} ${n2(ry)} 0 1 1 ${n2(-2 * rx)} 0Z`, width: s.size }
    : { d: s.tool === 'box' ? `M${n2(a)} ${n2(b)}H${n2(c)}V${n2(e)}H${n2(a)}Z` : pathsOf(s).map((p) => `M${p.reduce((t, v, i) => t + (i ? (i % 2 ? ' ' : 'L') : '') + n2(v), '')}`).join(''), width: s.size };
  looks.set(s, look);
  return look;
}
/** Named colours are darker on white paper. Highlighter stays bright, words are read through it. */
export const inkHex = (s: Pick<Stroke, 'tool' | 'color'>, white: boolean) => hexOf(s.color, white && s.tool !== 'marker');
/** Highlighter first, so that words stay on top of it. */
export const inOrder = (l: readonly Stroke[]) => [...l.filter((s) => s.tool === 'marker'), ...l.filter((s) => s.tool !== 'marker')];

export const DARK_PAPER = '#0e1a24', WHITE_PAPER = '#ffffff';
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * The picture of a drawing for the page and for other apps. Clear paper is dark in other apps, because light ink would
 * not be seen on a white page. This app asks for the address with `#clear` and gets no paper; what goes on real paper is
 * asked for with `#print` and gets darker colours instead.
 */
export function svgOf(d: Ink, name = 'Ink drawing'): string {
  const v = shownPart(d), clear = d.paper === 'clear', white = d.paper === 'white', strokes = inOrder(strokesOf(d));
  const style = clear ? `<style>#clear:target~.sheet,#print:target~.sheet{display:none}#print:target~.rule{color:#5f8ea0}${COLORS.filter((c) => strokes.some((s) => s.color === c && s.tool !== 'marker')).map((c) => `#print:target~.${c}{color:${ON_WHITE[c]}}`).join('')}</style><g id="clear"/><g id="print"/>` : '';
  const box = `x="${n2(v.x)}" y="${n2(v.y)}" width="${n2(v.w)}" height="${n2(v.h)}"`;
  const sheet = d.paper === 'none' ? '' : `<rect class="sheet" ${box}${clear ? ' rx="6"' : ''} fill="${white ? WHITE_PAPER : DARK_PAPER}"/>`;
  const cell = { plain: '', lines: `<path d="M0 ${CELL - 0.5}H${CELL}" stroke="currentColor"/>`, squares: `<path d="M0 ${CELL - 0.5}H${CELL}M${CELL - 0.5} 0V${CELL}" stroke="currentColor"/>`, dots: `<circle cx="${CELL / 2}" cy="${CELL / 2}" r="1.6" fill="currentColor"/>` }[d.lines];
  const rule = cell && d.paper !== 'none' ? `<g class="rule" color="${white ? '#5f8ea0' : '#7fb2c4'}" opacity="${white ? 0.4 : 0.3}"><pattern id="rule" width="${CELL}" height="${CELL}" patternUnits="userSpaceOnUse">${cell}</pattern><rect ${box} fill="url(#rule)"/></g>` : '';
  const line = (s: Stroke) => {
    const { d: path, width } = lookOf(s), cls = !clear || s.tool === 'marker' || s.color.startsWith('#') ? '' : ` class="${s.color}"`;
    return `<path${cls} color="${inkHex(s, white)}" d="${path}"${width === null ? ' fill="currentColor"' : ` fill="none" stroke="currentColor" stroke-width="${n2(width)}" stroke-linecap="round" stroke-linejoin="round"`}${s.tool === 'marker' ? ` opacity="${MARKER}"` : ''}/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(v.w)}" height="${n2(v.h)}" viewBox="${n2(v.x)} ${n2(v.y)} ${n2(v.w)} ${n2(v.h)}"${d.paper === 'none' ? ' preserveAspectRatio="none"' : ''} role="img">\n<title>${escape(name)}, ${contents(d)}</title>\n${style}${sheet}${rule}\n${strokes.map(line).join('\n')}\n</svg>\n`;
}
/** The same picture in dots, twice as fine as on the screen. */
export async function pngOf(svg: string, fine = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const i = new Image(), c = document.createElement('canvas');
    i.src = url;
    await i.decode();
    const k = Math.min(fine, 8000 / Math.max(i.naturalWidth, i.naturalHeight, 1));
    [c.width, c.height] = [Math.max(1, Math.round(i.naturalWidth * k)), Math.max(1, Math.round(i.naturalHeight * k))];
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This drawing is too big for a picture.'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
