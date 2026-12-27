// A slide behind the window and a picture of that part of the screen. Only the area the slide covers is ever
// captured, so nothing else on the screen can end up in a picture.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screen.ps1');


/** @param {[number, number, number, number]} box  @param {'light' | 'dark' | 'red' | 'black'} kind */
export async function slide(box, kind = 'light') {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-File', script], { env: { ...process.env, SLIDE_BOX: box.join(','), SLIDE_KIND: kind }, stdio: ['pipe', 'pipe', 'pipe'] });
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  const lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  const hear = async () => {
    const r = await lines.next();
    if (r.done) throw new Error(`The slide window closed. ${err}`);
    return r.value;
  };
  const say = (s) => { p.stdin.write(`${s}\n`); return hear(); };
  await hear();
  return {
    kind: (k) => say(`kind ${k}`),
    /** Save a picture; gives the colour of one spot near the bottom, away from any words. */
    grab: async (file) => (await say(file)).split(',').map(Number),
    close: () => new Promise((done) => { p.once('exit', done); p.stdin.write('quit\n'); setTimeout(() => p.kill(), 3000).unref(); }),
  };
}
