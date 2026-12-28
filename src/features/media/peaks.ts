// How loud a sound is over its length. Read once per file, and only for sounds small enough that nobody waits.
const MOST_BYTES = 12e6, MOST_SECONDS = 20 * 60, COUNT = 240;
const known = new Map<string, Promise<number[] | null>>();

export function peaksIn(samples: Float32Array, count = COUNT): number[] {
  const each = samples.length / count, out: number[] = [];
  for (let i = 0; i < count; i++) {
    let top = 0;
    for (let j = Math.floor(i * each), end = Math.min(samples.length, Math.max(j + 1, Math.floor((i + 1) * each))); j < end; j++) top = Math.max(top, Math.abs(samples[j]));
    out.push(top);
  }
  const most = Math.max(...out);
  // Quiet recordings fill the height too; silence stays flat.
  return most < 0.004 ? out.map(() => 0) : out.map((v) => Math.sqrt(v / most));
}

export function peaksOf(url: string, size: number, seconds: number): Promise<number[] | null> {
  if (size > MOST_BYTES || !(seconds <= MOST_SECONDS)) return Promise.resolve(null);
  const key = `${url} ${size}`;
  if (!known.has(key)) {
    known.set(key, (async () => {
      const r = await fetch(url);
      if (!r.ok) return null;
      const sound = await new OfflineAudioContext(1, 8000, 8000).decodeAudioData(await r.arrayBuffer());
      return peaksIn(sound.getChannelData(0));
    })().catch(() => null));
  }
  return known.get(key)!;
}
