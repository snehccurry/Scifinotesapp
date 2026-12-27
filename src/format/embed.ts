// Pictures, video, sound, 3D drawings and ink inside a Markdown page. Each is one ordinary line that any
// Markdown reader shows as a picture or a link, with the extra facts in a comment that readers hide:
//
//   ![Pendulum](files/pendulum.png)<!--scifi {"width":60}-->
//   [Lecture 4](files/lecture-4.mp4)<!--scifi {"type":"video","start":12.5}-->
//   ![Spring](files/Spring.scene.png)<!--scifi {"type":"scene","file":"Spring.scene.json"}-->

export type EmbedType = 'image' | 'video' | 'audio' | 'scene' | 'ink';

export interface Embed {
  type: EmbedType | (string & {});
  /** Name in the page's `files/` folder of what other apps show: the picture, the video, or a drawing's preview. */
  src: string;
  /** Caption, and the words a screen reader says. */
  alt: string;
  /** Everything else the block remembers. `file` names the drawing itself for `scene` and `ink`. */
  data: Record<string, unknown>;
}

const LINE = /^(!?)\[((?:\\.|[^\\\]])*)\]\(files\/([^()\s]+)\)(?:<!--scifi (\{.*\})-->)?\s*$/;
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|ogv)$/i;
const AUDIO = /\.(mp3|m4a|aac|wav|ogg|opus|flac|weba)$/i;

export function readEmbed(line: string): Embed | null {
  const m = LINE.exec(line);
  if (!m) return null;
  let src: string, data: Record<string, unknown> = {};
  try {
    src = decodeURIComponent(m[3]);
    if (m[4]) data = JSON.parse(m[4]);
  } catch {
    return null;
  }
  // Only this page's own files, never a path.
  if (/[/\\:]/.test(src) || src.startsWith('.') || data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const { type: said, ...rest } = data;
  const type = typeof said === 'string' ? said : m[1] ? 'image' : VIDEO.test(src) ? 'video' : AUDIO.test(src) ? 'audio' : null;
  if (!type) return null;
  return { type, src, alt: m[2].replace(/\\([\\[\]])/g, '$1'), data: rest };
}

const escapeUrl = (s: string) => encodeURIComponent(s).replace(/[()'*!]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

export function writeEmbed(e: Embed): string {
  const linked = e.type === 'video' || e.type === 'audio';
  const facts: Record<string, unknown> = {};
  if (e.type !== 'image') facts.type = e.type;
  for (const [k, v] of Object.entries(e.data)) if (v !== undefined && v !== null && v !== '') facts[k] = v;
  // "--" and ">" are escaped so nothing in the facts can end the comment early.
  const json = JSON.stringify(facts).replace(/--/g, '-\\u002d').replace(/>/g, '\\u003e');
  const alt = e.alt.replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');
  return `${linked ? '' : '!'}[${alt}](files/${escapeUrl(e.src)})${Object.keys(facts).length ? `<!--scifi ${json}-->` : ''}`;
}
