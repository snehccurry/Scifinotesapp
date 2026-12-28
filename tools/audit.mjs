// Looks at one screen as somebody who cannot see it well, or not at all: names of controls, contrast, size of targets.
// Runs inside the page, see `npm run shots -- --audit`.

/** @param {number[]} under the colour of what is behind the window */
export function audit(under) {
  const out = [], seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert], [aria-hidden=true]');
  const top = document.querySelector('dialog[open]:last-of-type') ?? document.body; // a panel makes all behind it inert
  const where = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
  const text = (el) => (el.innerText ?? el.textContent ?? '').trim();
  const name = (el) => (el.getAttribute('aria-labelledby') ? text(document.getElementById(el.getAttribute('aria-labelledby')) ?? el) : '') || el.getAttribute('aria-label') || (el.labels?.length ? text(el.labels[0]) : '') || el.getAttribute('alt') || text(el) || el.title || el.placeholder || '';

  const CONTROLS = 'button, a[href], input, textarea, select, summary, [role=button], [role=slider], [role=tab], [role=option], [role=menuitem], [role=menuitemcheckbox], [role=checkbox], [role=radio], [role=switch], [role=textbox], [role=combobox], [role=listbox], [role=dialog], [tabindex="0"], img, video';
  const targets = [];
  for (const el of top.querySelectorAll(CONTROLS)) {
    if (!seen(el) || el.type === 'file') continue;
    if (!name(el) && !(el.tagName === 'IMG' && el.hasAttribute('alt'))) out.push(`no name: ${where(el)}`);
    if (el.matches('button, [role=button], input, [role=slider], [role=tab]') && !el.closest('.page-body') && !!el.closest('.menu') === !!top.querySelector('.menu')) targets.push(el);
  }
  // At least 24 by 24, or with that much room around its middle.
  const boxes = targets.map((el) => (el.closest('label') ?? el).getBoundingClientRect()), middle = (r) => [r.x + r.width / 2, r.y + r.height / 2];
  boxes.forEach((r, i) => {
    if (r.width >= 24 && r.height >= 24) return;
    const [x, y] = middle(r), near = boxes.find((q, k) => k !== i && Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)) < 12 - 0.5 && !(q.left <= r.left && q.right >= r.right && q.top <= r.top && q.bottom >= r.bottom));
    if (near) out.push(`small: ${where(targets[i])} ${Math.round(r.width)}x${Math.round(r.height)} “${name(targets[i]).slice(0, 30)}”`);
  });
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  for (const i of new Set(ids.filter((x, n) => ids.indexOf(x) !== n))) out.push(`id used twice: ${i}`);
  for (const el of top.querySelectorAll('[aria-controls], [aria-activedescendant], [aria-labelledby], [aria-describedby]')) for (const a of ['aria-controls', 'aria-activedescendant', 'aria-labelledby', 'aria-describedby']) {
    const v = el.getAttribute(a);
    if (v && seen(el)) for (const id of v.split(' ')) if (!document.getElementById(id)) out.push(`${a} points nowhere: ${where(el)} ${id}`);
  }

  // Any CSS colour, as numbers.
  const g = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }), known = new Map();
  const rgba = (c) => {
    if (!known.has(c)) { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data; known.set(c, [r, gr, b, a / 255]); }
    return known.get(c);
  };
  const over = ([r, gr, b, a], [R, G, B]) => [r * a + R * (1 - a), gr * a + G * (1 - a), b * a + B * (1 - a)];
  const light = (c) => { const [r, gr, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const found = new Set(), walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.nodeValue.trim() || !seen(el) || el.closest(':disabled, .for-readers, [aria-disabled=true], .off')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    const up = [];
    let fade = 1, picture = false;
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none' || s.backdropFilter !== 'none' && s.backdropFilter) picture ||= s.backgroundImage !== 'none';
      up.push(rgba(s.backgroundColor));
      fade *= Number(s.opacity);
      if (p === document.querySelector('dialog[open]:last-of-type')) break; // the top layer: what is behind is the dimmed window
    }
    if (picture) continue;
    const s = getComputedStyle(el), back = up.reverse().reduce((b, c) => over(c, b), under), fore = over([...rgba(s.color).slice(0, 3), rgba(s.color)[3] * fade], back);
    const size = parseFloat(s.fontSize), big = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700), v = ratio(fore, back);
    if (v < (big ? 3 : 4.5)) found.add(`contrast ${v.toFixed(1)}: ${where(el)} “${walk.currentNode.nodeValue.trim().slice(0, 24)}”`);
  }
  return [...new Set(out), ...found];
}
