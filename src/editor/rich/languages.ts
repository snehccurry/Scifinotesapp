// Colours for code. Each language is a small file that is only loaded when a page has code in it.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import { classHighlighter, highlightTree } from '@lezer/highlight';

interface Language { name: string; label: string; also?: string[]; load(): Promise<StreamParser<unknown>> }
const of = (name: string, label: string, load: () => Promise<unknown>, also?: string[]): Language => ({ name, label, also, load: load as Language['load'] });
const clike = () => import('@codemirror/legacy-modes/mode/clike');
const js = () => import('@codemirror/legacy-modes/mode/javascript');

/** In the order people meet them in the menu. `name` is what is written after the three ticks. */
export const LANGUAGES: Language[] = [
  of('python', 'Python', () => import('@codemirror/legacy-modes/mode/python').then((m) => m.python), ['py', 'python3']),
  of('javascript', 'JavaScript', () => js().then((m) => m.javascript), ['js', 'jsx', 'node']),
  of('typescript', 'TypeScript', () => js().then((m) => m.typescript), ['ts', 'tsx']),
  of('json', 'JSON', () => js().then((m) => m.json), ['jsonc']),
  of('html', 'HTML', () => import('@codemirror/legacy-modes/mode/xml').then((m) => m.html)),
  of('css', 'CSS', () => import('@codemirror/legacy-modes/mode/css').then((m) => m.css), ['scss']),
  of('c', 'C', () => clike().then((m) => m.c), ['h']),
  of('cpp', 'C++', () => clike().then((m) => m.cpp), ['c++', 'cc', 'hpp', 'arduino', 'ino']),
  of('csharp', 'C#', () => clike().then((m) => m.csharp), ['c#', 'cs']),
  of('java', 'Java', () => clike().then((m) => m.java)),
  of('kotlin', 'Kotlin', () => clike().then((m) => m.kotlin), ['kt']),
  of('go', 'Go', () => import('@codemirror/legacy-modes/mode/go').then((m) => m.go), ['golang']),
  of('rust', 'Rust', () => import('@codemirror/legacy-modes/mode/rust').then((m) => m.rust), ['rs']),
  of('swift', 'Swift', () => import('@codemirror/legacy-modes/mode/swift').then((m) => m.swift)),
  of('ruby', 'Ruby', () => import('@codemirror/legacy-modes/mode/ruby').then((m) => m.ruby), ['rb']),
  of('r', 'R', () => import('@codemirror/legacy-modes/mode/r').then((m) => m.r)),
  of('julia', 'Julia', () => import('@codemirror/legacy-modes/mode/julia').then((m) => m.julia), ['jl']),
  of('matlab', 'MATLAB', () => import('@codemirror/legacy-modes/mode/octave').then((m) => m.octave), ['octave', 'm']),
  of('sql', 'SQL', () => import('@codemirror/legacy-modes/mode/sql').then((m) => m.standardSQL)),
  of('bash', 'Shell', () => import('@codemirror/legacy-modes/mode/shell').then((m) => m.shell), ['sh', 'shell', 'zsh']),
  of('powershell', 'PowerShell', () => import('@codemirror/legacy-modes/mode/powershell').then((m) => m.powerShell), ['ps1']),
  of('latex', 'LaTeX', () => import('@codemirror/legacy-modes/mode/stex').then((m) => m.stex), ['tex']),
  of('yaml', 'YAML', () => import('@codemirror/legacy-modes/mode/yaml').then((m) => m.yaml), ['yml']),
  of('toml', 'TOML', () => import('@codemirror/legacy-modes/mode/toml').then((m) => m.toml)),
  of('verilog', 'Verilog', () => import('@codemirror/legacy-modes/mode/verilog').then((m) => m.verilog), ['systemverilog', 'sv']),
  of('vhdl', 'VHDL', () => import('@codemirror/legacy-modes/mode/vhdl').then((m) => m.vhdl)),
  of('diff', 'Changes (diff)', () => import('@codemirror/legacy-modes/mode/diff').then((m) => m.diff), ['patch']),
];

export function languageOf(info: string | null | undefined): Language | null {
  const word = (info ?? '').trim().split(/[\s,{]/)[0].toLowerCase();
  return word ? (LANGUAGES.find((l) => l.name === word || l.also?.includes(word)) ?? null) : null;
}

const ready = new Map<string, StreamLanguage<unknown> | 'loading' | 'failed'>();
/** Load a language once. True when it can be used right now; `then` is called when it can later. */
export function loadLanguage(l: Language, then: () => void): boolean {
  const have = ready.get(l.name);
  if (have) {
    if (have === 'loading') waiting.push(then);
    return typeof have === 'object';
  }
  ready.set(l.name, 'loading');
  waiting.push(then);
  // Once more after a moment if it did not load: without its colours the code would stay plain until the app starts again.
  l.load().catch(() => new Promise((r) => setTimeout(r, 300)).then(l.load))
    .then((p) => ready.set(l.name, StreamLanguage.define(p)), () => ready.set(l.name, 'failed'))
    .then(() => { for (const f of waiting.splice(0)) try { f(); } catch (e) { console.error(e); } }); // one page that is gone keeps no colour from the others
  return false;
}
const waiting: (() => void)[] = [];

/** Wait until a language can be used, or turned out not to load. */
export const languageReady = (l: Language) => new Promise<void>((done) => {
  const look = () => { if (loadLanguage(l, look) || ready.get(l.name) === 'failed') done(); };
  look();
});

export type Paint = { from: number; to: number; class: string };
/** Longer code than this stays in one colour, so typing in it stays quick. */
export const PAINT_LIMIT = 60_000;
export function paint(l: Language, code: string): Paint[] {
  const lang = ready.get(l.name), out: Paint[] = [];
  if (typeof lang !== 'object' || code.length > PAINT_LIMIT) return out;
  highlightTree(lang.parser.parse(code), classHighlighter, (from, to, cls) => out.push({ from, to, class: cls }));
  return out;
}
