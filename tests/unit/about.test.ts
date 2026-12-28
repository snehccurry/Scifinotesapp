// @vitest-environment happy-dom
// The list of licences as the app reads it, and F6 through the parts of the window.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { goToPart } from '../../src/app/parts';
import type { App } from '../../src/core/app';
import { readLicences } from '../../src/features/about/list';

describe('licences', () => {
  const { about, parts } = readLicences(readFileSync('LICENCES.txt', 'utf8'));
  it('every part has a name, a version, a licence and its words', () => {
    expect(about).toContain('Thank you');
    expect(parts.length).toBeGreaterThan(100);
    for (const p of parts) {
      expect(p, p.key).toMatchObject({ name: expect.stringMatching(/\S/), version: expect.stringMatching(/\d/), licence: expect.stringMatching(/\S/), from: expect.stringMatching(/\S/) });
      expect(p.texts.every((t) => t.length > 100), p.key).toBe(true);
    }
    expect(new Set(parts.map((p) => p.key)).size).toBe(parts.length);
  });
  it('names what the app is built on, and nothing that would bind the whole app', () => {
    const names = parts.map((p) => p.name);
    for (const n of ['tauri', 'three', 'preact', '@tiptap/core', 'zip']) expect(names).toContain(n);
    for (const p of parts) expect(p.licence, p.key).not.toMatch(/(^|[^L])GPL|AGPL|SSPL|proprietary/i);
  });
  it('a part with two texts keeps both', () => {
    const l = '='.repeat(72), m = '-'.repeat(72);
    const got = readLicences(`Hello\n${l}\na 1.0 | MIT OR Apache-2.0 | npm | https://a.example\n${m}\nOne\n${l}\na 1.0 | MIT OR Apache-2.0 | npm | https://a.example\nB 2 | ISC | crates.io | \n${m}\nTwo\n${m}\nstill two\n`);
    expect(got.parts.map((p) => [p.name, p.version, p.texts])).toEqual([['a', '1.0', ['One', `Two\n${m}\nstill two`]], ['B', '2', [`Two\n${m}\nstill two`]]]);
  });
});

describe('F6 goes from part to part', () => {
  const app = { active: { value: null } } as unknown as App;
  const at = () => document.activeElement!.id;
  beforeEach(() => {
    document.body.innerHTML = `<header class="titlebar"><button disabled id="off"></button><button id="bar"></button></header>
      <nav class="notebooks"><button id="plus"></button><div class="rows"><div tabindex="-1"></div><div tabindex="0" id="here"></div></div></nav>
      <nav class="pages"><button id="add"></button><div class="rows"></div></nav>
      <div class="page" hidden><button id="hidden"></button></div><div class="empty"><button id="new"></button></div><div class="toasts"></div>`;
  });
  it('to where you were in a list, past what is empty, hidden or off, and round again', () => {
    const seen = Array.from({ length: 5 }, () => { goToPart(app, 1); return at(); });
    expect(seen).toEqual(['bar', 'here', 'add', 'new', 'bar']);
    goToPart(app, -1);
    expect(at()).toBe('new');
  });
  it('and stays out of what a panel covers', () => {
    document.querySelector('.notebooks')!.setAttribute('inert', '');
    goToPart(app, 1); goToPart(app, 1);
    expect(at()).toBe('add');
  });
});
