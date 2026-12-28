/** LICENCES.txt as data: one entry for each part, in the order of their names, with the texts that belong to it. */
export interface Part { key: string; name: string; version: string; licence: string; from: string; home: string; texts: string[] }

export function readLicences(file: string): { about: string; parts: Part[] } {
  const [about, ...blocks] = file.replaceAll('\r', '').split(/^={72}\n/m), parts = new Map<string, Part>();
  for (const b of blocks) {
    const [head, ...text] = b.split(/^-{72}\n/m), words = text.join('-'.repeat(72) + '\n').trim();
    for (const line of head.trim().split('\n')) {
      const [full, licence, from, home] = line.split(' | ');
      const p = parts.get(full) ?? { key: full, name: full.slice(0, full.indexOf(' ')), version: full.slice(full.indexOf(' ') + 1), licence, from, home, texts: [] };
      p.texts.push(words);
      parts.set(full, p);
    }
  }
  return { about: about.trim(), parts: [...parts.values()].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())) };
}
