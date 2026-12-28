// The files a page may hold. The same list is in src-tauri/store/src/kinds.rs, which has the last word;
// tests/unit/kinds.test.ts compares the two.
import type { FileKind } from '../storage/types';

const LIST: Record<string, [FileKind, string]> = {
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], jfif: ['image', 'image/jpeg'],
  gif: ['image', 'image/gif'], webp: ['image', 'image/webp'], avif: ['image', 'image/avif'], bmp: ['image', 'image/bmp'],
  svg: ['image', 'image/svg+xml'], heic: ['image', 'image/heic'], heif: ['image', 'image/heif'], tif: ['image', 'image/tiff'], tiff: ['image', 'image/tiff'],
  mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], mov: ['video', 'video/quicktime'], webm: ['video', 'video/webm'],
  mkv: ['video', 'video/x-matroska'], ogv: ['video', 'video/ogg'], avi: ['video', 'video/x-msvideo'], wmv: ['video', 'video/x-ms-wmv'],
  mpg: ['video', 'video/mpeg'], mpeg: ['video', 'video/mpeg'], '3gp': ['video', 'video/3gpp'], flv: ['video', 'video/x-flv'],
  mp3: ['audio', 'audio/mpeg'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], wav: ['audio', 'audio/wav'],
  ogg: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'], flac: ['audio', 'audio/flac'], weba: ['audio', 'audio/webm'],
  wma: ['audio', 'audio/x-ms-wma'], aif: ['audio', 'audio/aiff'], aiff: ['audio', 'audio/aiff'], amr: ['audio', 'audio/amr'],
  glb: ['model', 'model/gltf-binary'], obj: ['model', 'text/plain'], stl: ['model', 'model/stl'],
  json: ['drawing', 'application/json'], vtt: ['text', 'text/vtt'],
};
export const kinds = LIST;

const ext = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? '';
export const kindOf = (name: string): FileKind | null => (Object.hasOwn(LIST, ext(name)) ? LIST[ext(name)][0] : null);
export const mimeOf = (name: string): string | null => (Object.hasOwn(LIST, ext(name)) ? LIST[ext(name)][1] : null);

/** The name ending for something that came without a name, such as a pasted picture. */
export const extFor = (mime: string): string | null => {
  const m = mime.split(';')[0].toLowerCase();
  return Object.keys(LIST).find((k) => LIST[k][1] === m) ?? null;
};
/** What a file picker should offer. */
export const accept = (...want: FileKind[]) => Object.keys(LIST).filter((k) => want.includes(LIST[k][0])).map((k) => `.${k}`).join(',');

export const isMedia = (name: string) => ['image', 'video', 'audio'].includes(kindOf(name) ?? '');
