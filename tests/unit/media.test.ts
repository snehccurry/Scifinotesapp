// @vitest-environment happy-dom
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accept, extFor, isMedia, kindOf, kinds } from '../../src/core/kinds';
import { momentIn, momentLink } from '../../src/core/links';
import { sort, stamped } from '../../src/features/media/clip';
import { bytes } from '../../src/core/say';
import { alignOf, clock, cropOf, dragCrop, FIT, keepIn, snapWidth, spoken, stepWidth, tidyCrop, trimOf, trimTo, WHOLE, widthOf, zoomAt, type Crop } from '../../src/features/media/maths';
import { peaksIn } from '../../src/features/media/peaks';
import { leaveRoom, lengthOf } from '../../src/features/media/webm';
import { filesOf, readEmbed, withFiles, writeEmbed, type Embed } from '../../src/format/embed';

describe('kinds of files', () => {
  it('are the same here and in the storage', () => {
    const rust = fs.readFileSync('src-tauri/store/src/kinds.rs', 'utf8');
    const list = [...rust.matchAll(/^\s*\("(\w+)", "(\w+)", "([^"]+)"\)/gm)].map((m) => [m[1], [m[2], m[3]]]);
    expect(list.length).toBeGreaterThan(30);
    expect(Object.fromEntries(list)).toEqual(kinds);
  });
  it('go by the end of the name', () => {
    expect([kindOf('A.B.MP4'), kindOf('x.png'), kindOf('png'), kindOf('x.exe'), kindOf('x.constructor'), isMedia('x.glb')]).toEqual(['video', 'image', null, null, null, false]);
    expect([extFor('image/png'), extFor('audio/webm;codecs=opus'), extFor('text/html')]).toEqual(['png', 'weba', null]);
    expect(accept('audio')).toContain('.mp3');
    expect(accept('audio')).not.toContain('.png');
  });
});

describe('facts about a picture or video in the page', () => {
  it('survive being written and read', () => {
    const all: Embed[] = [
      { type: 'image', src: 'a b (1).png', alt: 'A [b] \\ c', data: { width: 45, align: 'center', crop: [10, 12.5, 50, 40.1], ink: 'a b.ink.json' } },
      { type: 'video', src: 'Lecture 4.mp4', alt: 'Lecture 4', data: { start: 12.5, end: 90, speed: 1.5, poster: 'Lecture 4 cover.jpg', width: 60 } },
      { type: 'audio', src: 'Voice note.webm', alt: 'Voice note', data: {} },
    ];
    for (const e of all) expect(readEmbed(writeEmbed(e))).toEqual(e);
    expect(writeEmbed(all[2])).toBe('[Voice note](files/Voice%20note.webm)<!--scifi {"type":"audio"}-->');
  });
  it('name every file a block needs, and follow when those get other names', () => {
    const e: Embed = { type: 'video', src: 'a.mp4', alt: 'a.mp4', data: { poster: 'a cover.jpg', start: 3 } };
    expect(filesOf(e)).toEqual(['a.mp4', 'a cover.jpg']);
    expect(withFiles(e, new Map([['a.mp4', 'a (2).mp4'], ['a cover.jpg', 'c.jpg']]))).toEqual({ type: 'video', src: 'a (2).mp4', alt: 'a.mp4', data: { poster: 'c.jpg', start: 3 } });
  });
  it('that make no sense are ignored', () => {
    expect([widthOf({ width: 45 }), widthOf({ width: 4 }), widthOf({ width: 900 }), widthOf({ width: 'x' }), widthOf({})]).toEqual([45, 10, 100, null, null]);
    expect([alignOf({ align: 'right' }), alignOf({ align: 'url(x)' })]).toEqual(['right', 'left']);
    for (const crop of [undefined, 'x', [1, 2, 3], [0, 0, 100, 100], [-5, 0, 50, 50], [60, 0, 60, 50], [0, 0, 0, 50], [0, 0, NaN, 50], ['0', 0, 50, 50]]) expect(cropOf({ crop }), String(crop)).toBeNull();
  });
});

describe('crop', () => {
  const c: Crop = [20, 20, 40, 40];
  it('follows its handles and stays inside the picture', () => {
    expect(dragCrop(c, 'se', 10, 5)).toEqual([20, 20, 50, 45]);
    expect(dragCrop(c, 'nw', -50, -50)).toEqual([0, 0, 60, 60]);
    expect(dragCrop(c, 'e', 500, 9)).toEqual([20, 20, 80, 40]);
    expect(dragCrop(c, 'n', 9, 500)).toEqual([20, 56, 40, 4]);
    expect(dragCrop(c, 'move', 500, -500)).toEqual([60, 0, 40, 40]);
  });
  it('writes tenths, and nothing for the whole picture', () => {
    expect(tidyCrop([10.04, 0, 33.333, 99.99])).toEqual([10, 0, 33.3, 100]);
    expect(tidyCrop(WHOLE)).toBeUndefined();
  });
});

it('width snaps to halves, thirds and quarters, and steps in tens', () => {
  expect([49.2, 33, 24.4, 66, 99.3, 41.6, 3].map(snapWidth)).toEqual([50, 33, 25, 67, 100, 42, 10]);
  expect([stepWidth(45, 1), stepWidth(50, 1), stepWidth(45, -1), stepWidth(50, -1), stepWidth(100, 1), stepWidth(10, -1)]).toEqual([50, 60, 40, 40, 100, 10]);
});

it('the full view zooms around the pointer and never loses the picture', () => {
  const size = { w: 800, h: 400 }, box = { w: 1000, h: 500 };
  const v = zoomAt(FIT, 2, 100, 0, size, box);
  expect(v).toEqual({ zoom: 2, x: -100, y: 0 });
  expect(zoomAt(v, 0.1, 0, 0, size, box)).toEqual(FIT);
  expect(zoomAt(FIT, 1000, 0, 0, size, box).zoom).toBe(12);
  expect(keepIn({ zoom: 2, x: 9999, y: -9999 }, size, box)).toEqual({ zoom: 2, x: 300, y: -150 });
});

describe('time', () => {
  it('reads like a clock', () => {
    expect([0, 42.9, 65, 3723, NaN, -4].map(clock)).toEqual(['0:00', '0:42', '1:05', '1:02:03', '0:00', '0:00']);
    expect([0, 1, 65, 3720].map(spoken)).toEqual(['0 seconds', '1 second', '1 minute 5 seconds', '1 hour 2 minutes']);
  });
  it('trims without crossing, and without writing down the ends of the file', () => {
    expect(trimOf({ start: 5, end: 20 }, 60)).toEqual({ from: 5, to: 20, cut: true });
    for (const bad of [{}, { start: 70 }, { start: 20, end: 5 }, { start: -1 }, { start: 'x', end: null }]) expect(trimOf(bad, 60)).toEqual({ from: 0, to: 60, cut: false });
    expect(trimOf({ start: 5 }, Infinity)).toEqual({ from: 5, to: Infinity, cut: true });
    expect(trimTo({ start: 5, end: 20 }, 60, 'start', 40)).toEqual({ start: 19.5, end: 20 });
    expect(trimTo({ start: 5 }, 60, 'end', 2)).toEqual({ start: 5, end: 5.5 });
    expect(trimTo({ start: 5, end: 20 }, 60, 'start', -3)).toEqual({ start: undefined, end: 20 });
    expect(trimTo({ start: 5, end: 20 }, 60, 'end', 99)).toEqual({ start: 5, end: undefined });
  });
  it('sizes', () => expect([12, 640_000, 12_400_000, 2_400_000, 3_000_000_000].map(bytes)).toEqual(['12 B', '640 KB', '12 MB', '2.4 MB', '3.0 GB']));
});

it('links to moments name a video or sound of the same page and nothing else', () => {
  expect(momentIn('files/Lecture%204.mp4#t=42.5')).toEqual({ file: 'Lecture 4.mp4', at: 42.5 });
  expect(momentIn('files/a.mp3')).toEqual({ file: 'a.mp3', at: null });
  expect(momentIn(momentLink('a (1) #2.webm', 7.04))).toEqual({ file: 'a (1) #2.webm', at: 7 });
  for (const no of ['files/a.png#t=4', 'files/../page.md#t=1', 'files/..%2Fa.mp4#t=1', 'https://x.org/files/a.mp4#t=1', 'files/a.mp4#t=x', '../files/a.mp4']) expect(momentIn(no), no).toBeNull();
});

it('loudness fills the height, and silence stays flat', () => {
  const p = peaksIn(Float32Array.from({ length: 1000 }, (_, i) => (i < 500 ? 0.01 : 0.04)), 4);
  expect(p.map((v) => Math.round(v * 100))).toEqual([50, 50, 100, 100]);
  expect(peaksIn(new Float32Array(100), 4)).toEqual([0, 0, 0, 0]);
});

describe('the length of a recording', () => {
  const info = [0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]; // milliseconds
  const head = [0x1a, 0x45, 0xdf, 0xa3, 0x84, 1, 2, 3, 4], segment = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], rest = [0x16, 0x54, 0xae, 0x6b, 0x81, 7];
  it('gets room in the first piece, and everything else stays as it was', () => {
    const { bytes: b, at } = leaveRoom(Uint8Array.from([...head, ...segment, ...info, ...rest]));
    expect([...b]).toEqual([...head, ...segment, 0x15, 0x49, 0xa9, 0x66, 0x87 + 11, ...info.slice(5), 0xec, 0x89, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...rest]);
    expect(at).toBe(head.length + segment.length + info.length);
    b.set(lengthOf(4250), at!);
    expect([...b.slice(at!, at! + 3)]).toEqual([0x44, 0x89, 0x88]);
    expect(new DataView(b.buffer).getFloat64(at! + 3)).toBe(4250);
  });
  it('writes a longer size when the short one has no room', () => {
    const long = [0x15, 0x49, 0xa9, 0x66, 0x80 | 120, ...new Array(120).fill(0)], { bytes: b, at } = leaveRoom(Uint8Array.from([...segment, ...long]));
    expect([...b.slice(segment.length + 4, segment.length + 12)]).toEqual([1, 0, 0, 0, 0, 0, 0, 131]);
    expect(at).toBe(b.length - 11);
  });
  it('leaves anything unexpected alone', () => {
    for (const odd of [[], [0], [1, 2, 3], head, [...head, 0x18, 0x53, 0x80, 0x67, 0x90, ...info], [...segment, ...info.slice(0, 7)]]) {
      const b = Uint8Array.from(odd);
      expect(leaveRoom(b)).toEqual({ bytes: b, at: null });
    }
  });
});

describe('what was pasted or dropped', () => {
  const dt = (files: File[], data: Record<string, string> = {}) => ({ files, items: [], getData: (t: string) => data[t] ?? '' }) as unknown as DataTransfer;
  const png = () => new File(['x'], 'image.png', { type: 'image/png' });
  it('a picture by itself gets a name with the date', () => {
    const c = sort(dt([png()]), true);
    expect(c.media[0].name).toMatch(/^Picture \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.png$/);
    expect(sort(dt([png()], { 'text/html': '<html><body><!--StartFragment--><img src="https://x.org/a.png"><!--EndFragment--></body></html>' }), true)).toMatchObject({ media: [{}], lost: 0 });
    expect(stamped('Voice note', new Date(2026, 11, 28, 9, 5, 7))).toBe('Voice note 2026-12-28 09-05-07');
  });
  it('words win over the picture that Word and Excel put beside them', () => {
    expect(sort(dt([png()], { 'text/html': '<table><tr><td>7</td><td>8</td></tr></table>', 'text/plain': '7\t8' }), true).media).toEqual([]);
  });
  it('says how many pictures of a web page stay behind', () => {
    expect(sort(dt([], { 'text/html': '<p>Words <img src="https://x.org/a.png"><img src="data:image/png;base64,AA=="><img></p>', 'text/plain': 'Words' }), true).lost).toBe(2);
  });
  it('dropped files keep their names, and what a page cannot show is told apart', () => {
    const c = sort(dt([new File(['x'], 'image.png'), new File(['x'], 'Lecture.MP4'), new File(['x'], 'run.exe')]), false);
    expect([c.media.map((m) => m.name), c.other]).toEqual([['image.png', 'Lecture.MP4'], ['run.exe']]);
  });
  it('blocks of a page say which page', () => {
    const c = sort(dt([], { 'text/html': '<div data-scifi-embed="{}" data-scifi-page="N/S/A">x</div>' }), true);
    expect(c).toMatchObject({ page: 'N/S/A', media: [] });
  });
});
