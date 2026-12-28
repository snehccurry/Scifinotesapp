// Starts the built app on throwaway folders and connects to its window. Used by the tests and the screenshot tool.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const exe = process.env.SCIFINOTES_EXE ?? path.join(process.env.CARGO_TARGET_DIR ?? path.join(repo, 'src-tauri/target'), 'release/scifi-notes.exe');

const freePort = () => new Promise((done, fail) => {
  const s = net.createServer();
  s.once('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = /** @type {net.AddressInfo} */ (s.address());
    s.close(() => done(port));
  });
});

/** @type {string[]} */
const made = [];
/** A new empty folder that belongs to this run. */
export function throwaway(name) {
  const base = process.env.SCIFI_SCRATCH ?? os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  made.push(fs.mkdtempSync(path.join(base, `scifi-${name}-`)));
  return made[made.length - 1];
}
/** Take away the folders that were made here. WebView2 may hold on to its own for a moment. */
export async function sweep() {
  for (const dir of made.splice(0)) await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }).catch(() => {});
}

/**
 * @param {{ home?: string, config?: string, settings?: object, env?: Record<string, string>, browserArgs?: string }} [o]
 */
export async function launch(o = {}) {
  if (!fs.existsSync(exe)) throw new Error(`Build the app first (npm run build). Not found: ${exe}`);
  const home = o.home ?? throwaway('notes'), config = o.config ?? throwaway('settings');
  // The one mistake that must be impossible: running a test on somebody's real notes.
  const real = path.join(os.homedir(), 'Documents', 'SciFiNotes').toLowerCase();
  if (path.resolve(home).toLowerCase().startsWith(real)) throw new Error('Refusing to test on the real notes folder.');
  if (o.settings) fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify(o.settings));
  const port = await freePort();
  const app = spawn(exe, [], {
    stdio: 'ignore',
    env: { ...process.env, ...o.env, SCIFINOTES_HOME: home, SCIFINOTES_SETTINGS: config, SCIFINOTES_NO_FOCUS: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} ${o.browserArgs ?? ''}`.trim() },
  });
  let ended = false;
  const exit = new Promise((done) => app.once('exit', (code) => { ended = true; done(code); }));
  let browser;
  for (let i = 0; i < 80 && !browser && !ended; i++) {
    await new Promise((r) => setTimeout(r, 250));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
  }
  if (!browser) {
    app.kill();
    throw new Error(ended ? 'The app closed by itself while starting.' : 'The app did not open its debugging port.');
  }
  const context = browser.contexts()[0];
  /** The window showing the main app, or the one showing `ref`. */
  const window = async (ref) => {
    for (let i = 0; i < 60; i++) {
      const p = context.pages().find((x) => (ref ? new URL(x.url()).searchParams.get('page') === ref : /index\.html$|\/$/.test(x.url())));
      if (p) {
        await p.waitForSelector('.shell');
        return p;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`No window for ${ref ?? 'the app'}: ${context.pages().map((p) => p.url()).join(', ')}`);
  };
  const page = await window();
  return {
    app, browser, context, page, home, config, window, exit, port,
    /** Close it the way a person does, so saving on close is tested too. */
    async close() {
      if (!ended) await page.locator('.titlebar').getByRole('button', { name: 'Close', exact: true }).dispatchEvent('click', {}, { timeout: 5000 }).catch(() => {});
      await Promise.race([exit, new Promise((r) => setTimeout(r, 8000))]);
      await browser.close().catch(() => {});
      if (!ended) app.kill();
      await exit;
    },
    async kill() {
      app.kill();
      await exit;
      await browser.close().catch(() => {});
    },
  };
}
