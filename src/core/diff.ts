// What changed between two texts, line by line.

export interface DiffLine { kind: 'same' | 'gone' | 'new'; text: string }

/** Past this many steps the two texts have little in common, and a full comparison would only take time. */
const MOST = 2000;

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n'), b = after.split('\n');
  let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const same = (l: string[]): DiffLine[] => l.map((text) => ({ kind: 'same', text }));
  return [...same(a.slice(0, start)), ...middle(a.slice(start, a.length - end), b.slice(start, b.length - end)), ...same(a.slice(a.length - end))];
}

/** Myers' greedy algorithm: the shortest list of lines to take away and add. */
function middle(a: string[], b: string[]): DiffLine[] {
  const all = (kind: DiffLine['kind'], l: string[]) => l.map((text) => ({ kind, text }));
  if (!a.length || !b.length) return [...all('gone', a), ...all('new', b)];
  const max = Math.min(a.length + b.length, MOST), v = new Map<number, number>([[1, 0]]), trace: Map<number, number>[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      v.set(k, x);
      if (x >= a.length && x - k >= b.length) { found = d; break; }
    }
  }
  if (found < 0) return [...all('gone', a), ...all('new', b)];
  const out: DiffLine[] = [];
  let x = a.length, y = b.length;
  for (let d = found; d > 0; d--) {
    const w = trace[d], k = x - y;
    const prev = k === -d || (k !== d && (w.get(k - 1) ?? -1) < (w.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const px = w.get(prev) ?? 0, py = px - prev;
    while (x > px && y > py && x > 0 && y > 0 && a[x - 1] === b[y - 1]) { out.push({ kind: 'same', text: a[--x] }); y--; }
    if (prev === k + 1) out.push({ kind: 'new', text: b[--y] });
    else out.push({ kind: 'gone', text: a[--x] });
  }
  while (x > 0 && y > 0) { out.push({ kind: 'same', text: a[--x] }); y--; }
  return out.reverse();
}

/** Only the changes with a few lines around them. `null` stands for lines that were left out. */
export function around(lines: DiffLine[], near = 2): (DiffLine | null)[] {
  const keep = new Set<number>();
  lines.forEach((l, i) => { if (l.kind !== 'same') for (let k = i - near; k <= i + near; k++) keep.add(k); });
  const out: (DiffLine | null)[] = [];
  lines.forEach((l, i) => { if (keep.has(i)) out.push(l); else if (out.at(-1) !== null) out.push(null); });
  return out;
}
