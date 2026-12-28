// Sizes, numbers and dates as a person reads them, the same everywhere.

/** 640 KB, 12.4 MB. */
export function bytes(n: number): string {
  if (n < 1e3) return `${n} B`;
  const [v, u] = n < 1e6 ? [n / 1e3, 'KB'] : n < 1e9 ? [n / 1e6, 'MB'] : [n / 1e9, 'GB'];
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u}`;
}
/** `1 page`, `12 pages`. */
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
/** `Physics`, `Physics and Maths`, `Physics, Maths and 3 more`. */
export function list(names: string[], most = 3): string {
  const shown = names.length > most ? [...names.slice(0, most), `${names.length - most} more`] : names;
  return shown.length < 2 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

const format = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat('en-GB', o); return (at: number) => f.format(at); };
export const day = format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const clock = format({ hour: '2-digit', minute: '2-digit' });
export const shortDate = format({ day: 'numeric', month: 'short', year: 'numeric' });
export const longDate = format({ day: 'numeric', month: 'long', year: 'numeric' });
/** Today, Yesterday, or the date. */
export function dayOf(at: number, now = Date.now()): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : day(at);
}
