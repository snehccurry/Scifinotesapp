// What other programs put on the clipboard, in the real window: its policy leaves every style in pasted HTML unread
// until the app sets it, and no unit test has that policy. And code that becomes words, with real keys.
import { expect, type Page } from '@playwright/test';
import { throwaway } from '../../tools/launch.mjs';
import { make, open, peek, put, SMALL, start, test, words } from './help';

const DIR = 'Physics/Waves', HERE = { ...SMALL, section: DIR };
const shelf = (more: Record<string, string> = {}) => put(throwaway('notes'), { [`${DIR}/Doppler.txt`]: 'pitch\n', ...more });
const file = (name: string) => `${DIR}/${name}/page.md`;
/** Paste as another program gives it, without touching the clipboard of this PC. */
const paste = (page: Page, html: string, text = 'x') => page.evaluate(([html, text]) => {
  const d = new DataTransfer();
  if (html) d.setData('text/html', html);
  d.setData('text/plain', text);
  document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
}, [html, text]);
/** Close the page and open it again: it looks the same. Empty lines at its end are not kept. */
async function again(page: Page, name: string) {
  const text = async () => (await words(page).innerText()).trimEnd(), was = await text();
  await page.keyboard.press('Control+w');
  await expect(page.locator('.tab', { hasText: name })).toHaveCount(0);
  await open(page, name);
  await expect.poll(text).toBe(was);
}

const line = (html: string) => `<div>${html}</div>`;
const VSCODE = `<html>\r\n<body>\r\n<!--StartFragment--><div style="color: #d4d4d4;background-color: #1e1e1e;font-family: Consolas, 'Courier New', monospace;font-weight: normal;font-size: 14px;line-height: 19px;white-space: pre;">${line('<span style="color: #569cd6;">def</span><span style="color: #d4d4d4;"> area(r):</span>')}${line('<span style="color: #d4d4d4;"> &#160; &#160;</span><span style="color: #6a9955;font-style: italic;"># bigger</span>')}<br>${line('<span style="color: #d4d4d4;"> &#160; &#160;return r</span>')}</div><!--EndFragment-->\r\n</body>\r\n</html>`;

test('code from VS Code keeps its indents, empty lines and looks', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await make(page, 'Code');
  await paste(page, VSCODE, 'def area(r):\n    # bigger\n\n    return r');
  await expect(words(page).locator('pre code')).toHaveText('def area(r):\n    # bigger\n\n    return r', { useInnerText: true });
  await expect.poll(() => peek(file('Code'))).toBe('```\ndef area(r):\n    # bigger\n\n    return r\n```\n');
  await again(page, 'Code');
  await make(page, 'Behind');
  await page.keyboard.type('Here: ');
  await paste(page, VSCODE);
  const four = '\u00a0'.repeat(4);
  await expect.poll(() => peek(file('Behind'))).toBe(`Here: def area(r):\\\n${four}# bigger\\\n\\\n${four}return r\n`);
  await again(page, 'Behind');
});

test('bold, italic, crossed out, raised and lowered letters come along, and nothing else', async () => {
  const { page } = await start({ home: shelf(), settings: HERE });
  await make(page, 'Docs');
  await paste(page, '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38;"><span style="font-size:11pt;font-weight:400;">Plain </span><span style="font-size:11pt;font-weight:700;">bold</span><span style="font-weight:400;font-style:italic;"> ital</span><span style="font-weight:400;"> x</span><span style="font-weight:400;"><span style="font-size:0.6em;vertical-align:super;">2</span></span><span style="font-weight:400;"> H</span><span style="font-weight:400;"><span style="font-size:0.6em;vertical-align:sub;">2</span></span><span style="font-weight:400;">O e</span><span style="font-weight:400;"><span style="font-size:0.6em;vertical-align:super;">ax</span></span><span style="text-decoration:line-through;"> gone</span></p></b>');
  await expect.poll(() => peek(file('Docs'))).toBe('Plain **bold** *ital* x² H₂O e^(ax) ~~gone~~\n');
  await again(page, 'Docs');
  await make(page, 'Web');
  await paste(page, '<h2 style="font-weight:600">Title</h2><p style="color:red"><span style="font-weight:bold">b</span> <strong>t <span style="font-weight:400">n</span></strong> <i style="font-style:normal">o</i> <span style="font-weight:500;font-size:30px">m</span></p><div style="white-space:pre-wrap">one\n  two</div>');
  await expect.poll(() => peek(file('Web'))).toBe('## Title\n\n**b** **t** n o m\n\none\\\n\u00a0\u00a0two\n');
  await expect(words(page).locator('[style*="color"], [style*="font"]')).toHaveCount(0);
  await again(page, 'Web');
  await make(page, 'Word');
  await paste(page, "<html><head><style>p.MsoNormal {font-weight:bold; font-style:italic}</style></head><body><p class=MsoNormal><b style='mso-bidi-font-weight:normal'>Bold<o:p></o:p></b> and <i>it</i>, <s>s</s> H<sub>2</sub>O</p></body></html>");
  await expect.poll(() => peek(file('Word'))).toBe('**Bold** and *it*, ~~s~~ H₂O\n');
});

test('code that becomes words keeps its lines, and comments are no headings', async () => {
  const { page } = await start({ home: shelf({ [file('Code')]: '```\nx = 1\n# add one\n- 5\n```\n', [file('Table')]: '| a | b |\n|---|---|\n| one | two |\n' }), settings: HERE });
  await open(page, 'Code');
  await words(page).locator('code').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await expect.poll(() => peek(file('Code'))).toBe('x = 1\\\n\\# add one\\\n\\- 5\n');
  await again(page, 'Code');
  await expect(words(page).locator('h1, ul, pre')).toHaveCount(0);
  await make(page, 'Shell');
  await paste(page, '', '# install\nnpm ci\n# start\nnpm start');
  await expect.poll(() => peek(file('Shell'))).toBe('\\# install\\\nnpm ci\\\n\\# start\\\nnpm start\n');
  await again(page, 'Shell');
  await open(page, 'Table');
  await words(page).getByText('one').click();
  await page.keyboard.press('End');
  await paste(page, '<p>x</p><p>y</p>');
  await expect.poll(() => peek(file('Table'))).toMatch(/\| onex<br>y \| two +\|/);
  await again(page, 'Table');
});
