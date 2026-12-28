// Writes LICENCES.txt: every part from other people that is inside the app, with its licence. Reads only what is
// installed already. `--check` changes nothing and fails when the list is old, so a package cannot come in unseen.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(repo, 'LICENCES.txt');
const LINE = '='.repeat(72), THIN = '-'.repeat(72);
/** Licences that fit a free app anybody may use and change. A part under any other one stops this script. */
const FINE = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'Zlib', '0BSD', 'Unlicense', 'CC0-1.0', 'Unicode-3.0', 'BSL-1.0', 'MPL-2.0', 'MIT-0', 'Python-2.0', 'PSF-2.0', 'Apache-2.0 WITH LLVM-exception']);
/** Asked for in this order when a part offers several. */
const LIKED = ['MIT', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', 'Zlib', 'Apache-2.0', 'Unicode-3.0', 'MPL-2.0'];

/** `(MIT OR Apache-2.0) AND Unicode-3.0` to the licences we take: one of each OR, all of each AND. */
function taken(spdx) {
  const t = spdx.replaceAll('/', ' OR ').match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const one = () => {
    if (t[i] === '(') { i++; const r = any(); i++; return r; }
    let n = t[i++];
    if (t[i] === 'WITH') { n += ` WITH ${t[i + 1]}`; i += 2; }
    return [n];
  };
  const all = () => { let r = one(); while (t[i] === 'AND') { i++; r = [...r, ...one()]; } return r; };
  const any = () => {
    const c = [all()];
    while (t[i] === 'OR') { i++; c.push(all()); }
    const rank = (l) => (l.every((x) => FINE.has(x)) ? Math.max(...l.map((x) => (LIKED.includes(x) ? LIKED.indexOf(x) : 50))) : 1000);
    return c.sort((a, b) => rank(a) - rank(b))[0];
  };
  return [...new Set(any())];
}

const MARK = { MIT: /permission is hereby granted, free of charge/i, 'Apache-2.0': /apache license/i, 'BSD-3-Clause': /neither the name|names? of .* may not? be used/is, 'BSD-2-Clause': /redistributions in binary form/i, ISC: /permission to use, copy, modify, and\/?(or)? distribute/i, Zlib: /altered source versions/i, 'MPL-2.0': /mozilla public license/i, 'Unicode-3.0': /unicode/i, 'CC0-1.0': /creative commons|cc0/i };
/** The words of the licences taken, out of the files that came with the part. */
function texts(dir, want, declared, spdx) {
  const files = [declared, ...fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|unlicense|notice)/i.test(f)).sort()].filter(Boolean)
    .map((f) => path.join(dir, f)).filter((f, i, l) => l.indexOf(f) === i && fs.existsSync(f))
    .flatMap((f) => (fs.statSync(f).isDirectory() ? fs.readdirSync(f).map((x) => path.join(f, x)) : [f]));
  const all = files.map((f) => fs.readFileSync(f, 'utf8').replaceAll('\r', '').replace(/[ \t]+$/gm, '').trim()).filter(Boolean);
  const hit = want.map((w) => all.find((t) => MARK[w]?.test(t)));
  if (hit.every(Boolean)) return [...new Set(hit)];
  // Only the words of another of its licences came along, or of one without a mark.
  const other = want.length === 1 && all.find((t) => !MARK[want[0]] || Object.entries(MARK).some(([n, m]) => spdx.includes(n) && m.test(t)));
  return other ? [other] : null;
}

const parts = [];
const add = (from, name, version, spdx, home, dir, declared, by = []) => {
  if (!spdx) throw new Error(`${name} ${version} names no licence.`);
  const want = taken(spdx), bad = want.filter((w) => !FINE.has(w));
  if (bad.length) throw new Error(`${name} ${version} is under ${spdx}. That does not fit this app.`);
  parts.push({ from, name, version, spdx, want, home, by, text: texts(dir, want, declared, spdx) });
};

// The interface: everything package-lock.json does not call a tool.
const lock = JSON.parse(fs.readFileSync(path.join(repo, 'package-lock.json'), 'utf8'));
for (const [at, p] of Object.entries(lock.packages)) {
  if (!at || p.dev || p.optional && !fs.existsSync(path.join(repo, at))) continue;
  const dir = path.join(repo, at), j = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const home = (typeof j.repository === 'string' ? j.repository : j.repository?.url ?? j.homepage ?? '').replace(/^git\+|\.git$/g, '').replace(/^git:/, 'https:');
  add('npm', j.name, j.version, typeof j.license === 'string' ? j.license : j.license?.type, home, dir);
}
// The program: what the exe is linked from, on Windows. Not what only runs while building.
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--offline', '--locked', '--filter-platform', 'x86_64-pc-windows-gnu', '--manifest-path', path.join(repo, 'src-tauri/Cargo.toml')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }).toString());
const pack = new Map(meta.packages.map((p) => [p.id, p])), node = new Map(meta.resolve.nodes.map((n) => [n.id, n])), seen = new Set();
const walk = (id) => {
  const p = pack.get(id);
  if (seen.has(id) || p.targets.some((t) => t.kind.includes('proc-macro'))) return;
  seen.add(id);
  for (const d of node.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) walk(d.pkg);
};
walk(meta.packages.find((p) => p.name === 'scifi-notes').id);
for (const id of seen) {
  const p = pack.get(id);
  if (p.source) add('crates.io', p.name, p.version, p.license, p.repository ?? p.homepage ?? '', path.dirname(p.manifest_path), p.license_file, p.authors);
}
parts.push({
  from: 'Microsoft', name: 'WebView2Loader.dll', version: `of webview2-com-sys ${pack.get([...seen].find((id) => pack.get(id).name === 'webview2-com-sys')).version}`, spdx: 'BSD-3-Clause', want: ['BSD-3-Clause'], home: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
  text: [`Copyright (C) Microsoft Corporation. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * The name of Microsoft Corporation, or the names of its contributors
may not be used to endorse or promote products derived from this
software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`],
});

// A few parts forgot their copy. The same makers' other part has it, or it is a text that is the same for everybody.
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const owner = (p) => p.home.split('/').slice(0, 4).join('/');
for (const p of parts.filter((p) => !p.text)) {
  const [w] = p.want, twin = parts.find((q) => q.text && MARK[w]?.test(q.text[0]) && (w === 'MPL-2.0' || owner(q) === owner(p)));
  p.text = twin ? [twin.text.find((t) => MARK[w].test(t))] : w === 'MIT' ? [`Copyright (c) ${p.by.map((b) => b.replace(/ *<.*/, '')).join(', ') || `the makers of ${p.home}`}\n\n${MIT}`] : null;
}

// One block for each different text, with the parts that share it.
const same = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const groups = new Map();
for (const p of parts.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.version.localeCompare(b.version))) {
  const about = `${p.name} ${p.version} | ${p.spdx} | ${p.from} | ${p.home}`, words = p.text ?? [`This part came without a copy of its licence (${p.want.join(', ')}). It is at the address above.`];
  for (const t of words) {
    const k = same(t);
    if (!groups.has(k)) groups.set(k, { t, l: [] });
    groups.get(k).l.push(about);
  }
}
const file = `Sci-fi Notes is made with these parts from other people. Thank you.

Made by "npm run licences" from the exact versions in the lock files. Do not edit it by hand.
Parts under MPL-2.0 are used unchanged; their source is at the address beside them.
The program is also linked with the Rust standard library (MIT or Apache-2.0), the mingw-w64
runtime (ZPL-2.1) and libgcc, whose runtime exception lets it be part of any program.

${[...groups.values()].map((g) => `${LINE}\n${g.l.join('\n')}\n${THIN}\n${g.t}\n`).join('\n')}`;
if (process.argv.includes('--check')) {
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8').replaceAll('\r', '') !== file) { console.error('LICENCES.txt is old. Run "npm run licences".'); process.exit(1); }
  console.log('LICENCES.txt is right.');
} else {
  fs.writeFileSync(out, file);
  console.log(`${parts.length} parts, ${groups.size} texts, ${Math.round(file.length / 1024)} KB`);
  for (const p of parts) if (!p.text) console.log(`no text: ${p.name} ${p.version} ${p.spdx} ${p.home}`);
  console.log(Object.entries(Object.groupBy(parts, (p) => p.want.join(' + '))).map(([k, l]) => `${l.length} ${k}`).join(', '));
}
