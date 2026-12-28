import type { Ref } from '../storage/types';

export const parentOf = (r: Ref) => (r.includes('/') ? r.slice(0, r.lastIndexOf('/')) : '');
export const lastOf = (r: Ref) => r.slice(r.lastIndexOf('/') + 1);
export const joinRef = (parent: Ref, name: string) => (parent ? `${parent}/${name}` : name);
export const depthOf = (r: Ref) => r.split('/').length;
export const isInside = (r: Ref, folder: Ref) => r === folder || r.startsWith(folder + '/');

/** Where `r` is after `from` became `to`. */
export const follow = (r: Ref, from: Ref, to: Ref) => (isInside(r, from) ? to + r.slice(from.length) : r);

export const isPlainName = (n: string) => /\.(txt|md)$/i.test(n);
/** A drawing's two files have an ending of two words, so that a copy gets `Rocket (2).scene.json`. */
const TWO = /.(\.(?:scene\.(?:json|png)|ink\.(?:json|svg)))$/i;
export const splitExt = (n: string): [string, string] => {
  const i = TWO.exec(n) ? TWO.exec(n)!.index + 1 : n.lastIndexOf('.');
  return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, ''];
};

// Same rules as `clean_name` in src-tauri/store/src/names.rs; tests/unit/names.test.ts holds the shared cases.
const BAD = /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const JOINS = /(?<=[\p{Alphabetic}\p{N}])[/\\|:](?=[\p{Alphabetic}\p{N}])/gu;
/** Letters in a name, without the ending. The same number as in names.rs. */
export const MOST_NAME = 80;
export function cleanName(name: string): string {
  const s = [...name.replace(JOINS, '-').replace(BAD, '').trim().replace(/^\.+|\.+$/g, '').trim()].slice(0, MOST_NAME).join('').replace(/[\s.]+$/u, '');
  if (!s) return 'Untitled';
  // The mark goes before the first dot: Windows still takes "nul.txt_" for the device "nul".
  const stem = s.split('.')[0].trimEnd();
  return RESERVED.test(stem) ? `${stem}_${s.includes('.') ? s.slice(s.indexOf('.')) : ''}` : s;
}
