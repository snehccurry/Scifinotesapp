// Makes the one file people download: package/SciFiNotes.exe, checked and started once before it counts as done.
//   npm run package
// It is not signed and nothing leaves this PC. Needs what the build needs (docs/DESIGN.md, "Commands").
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), target = process.env.CARGO_TARGET_DIR ?? path.join(repo, 'src-tauri/target');
const out = path.join(process.env.SCIFI_PACKAGE ?? path.join(repo, 'package')), exe = path.join(out, 'SciFiNotes.exe');
const { version } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
const step = (name, command, env = {}) => {
  console.log(`\n${name}`);
  const r = spawnSync(command, { cwd: repo, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (r.status) { console.error(`Stopped: ${name}`); process.exit(1); }
};
const must = (ok, what) => { if (!ok) { console.error(`Stopped: ${what}`); process.exit(1); } console.log(`  ${what}: yes`); };

console.log(`Sci-fi Notes ${version}`);
for (const [f, re] of [['src-tauri/Cargo.toml', /^version = "(.+)"/m], ['src-tauri/tauri.conf.json', /"version": "(.+?)"/], ['package-lock.json', /"version": "(.+?)"/]]) must(fs.readFileSync(path.join(repo, f), 'utf8').match(re)?.[1] === version, `${f} has the same version`);
step('The list of licences', 'node tools/licences.mjs --check');
step('The window', 'npm run build:web');
// Rust writes the path of each source file into the program, for its error messages. Nobody needs to read there where
// this PC keeps them.
const cargo = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo');
const flags = [[path.join(cargo, 'registry', 'src'), 'crates'], [path.join(repo, 'src-tauri'), 'scifi-notes'], [target, 'build'], [os.homedir(), '~']].reverse().map(([from, to]) => `--remap-path-prefix=${path.normalize(from)}=${to}`);
step('The program', 'cargo build --profile dist --locked --features custom-protocol --manifest-path src-tauri/Cargo.toml', { CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') });

/** The .dll files Windows must find before the program starts, out of the exe itself. */
export function imports(file) {
  const b = fs.readFileSync(file), pe = b.readUInt32LE(0x3c), opt = pe + 24, sections = b.readUInt16LE(pe + 6), table = opt + b.readUInt16LE(pe + 20);
  const at = (rva) => {
    for (let i = 0; i < sections; i++) { const s = table + 40 * i, v = b.readUInt32LE(s + 12), size = Math.max(b.readUInt32LE(s + 8), b.readUInt32LE(s + 16)); if (rva >= v && rva < v + size) return rva - v + b.readUInt32LE(s + 20); }
    throw new Error('not in the file');
  };
  const names = [];
  for (let d = at(b.readUInt32LE(opt + 120)); b.readUInt32LE(d + 12); d += 20) { const n = at(b.readUInt32LE(d + 12)); names.push(b.toString('latin1', n, b.indexOf(0, n)).toLowerCase()); }
  return names;
}
console.log('\nThe file');
const built = path.join(target, 'dist/scifi-notes.exe'), needs = imports(built);
const windows = (n) => /^(api-ms-win|ext-ms-win)-/.test(n) || fs.existsSync(path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', n));
must(needs.every(windows), `needs nothing that is not part of Windows (${needs.filter((n) => !windows(n)).join(', ') || `${needs.length} system libraries`})`);
const inside = fs.readFileSync(built).toString('latin1').toLowerCase(), who = os.userInfo().username.toLowerCase();
must(![`users\\${who}`, `users/${who}`, repo.toLowerCase()].some((t) => inside.includes(t)), 'says nothing about the PC it was made on');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(built, exe);

// Start it once the way a person would: alone in an empty folder, with notes and settings of its own.
process.env.SCIFINOTES_EXE = path.join(fs.mkdtempSync(path.join(process.env.SCIFI_SCRATCH ?? process.env.TEMP ?? '.', 'scifi-alone-')), 'SciFiNotes.exe');
fs.copyFileSync(exe, process.env.SCIFINOTES_EXE);
const { launch, sweep } = await import('./launch.mjs');
const run = await launch();
try {
  await run.page.getByRole('heading', { name: 'Notes you can see through' }).waitFor({ timeout: 15000 });
  must(true, 'starts from an empty folder and greets');
  must((await run.page.evaluate(() => window.__TAURI_INTERNALS__.invoke('app_info'))).version === version, `says it is ${version}`);
} finally {
  await run.close();
}
must(fs.readdirSync(path.dirname(process.env.SCIFINOTES_EXE)).length === 1, 'leaves nothing beside itself');
await sweep();
fs.rmSync(path.dirname(process.env.SCIFINOTES_EXE), { recursive: true, force: true });

const bytes = fs.readFileSync(exe), sum = createHash('sha256').update(bytes).digest('hex');
fs.writeFileSync(path.join(out, 'SciFiNotes.exe.sha256'), `${sum}  SciFiNotes.exe\n`);
let commit = '';
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo }).toString().trim(); } catch { /* not a git folder */ }
console.log(`\n${exe}\n${(bytes.length / 1e6).toFixed(1)} MB, version ${version}${commit ? `, on ${commit}` : ''}\nSHA-256 ${sum}`);
