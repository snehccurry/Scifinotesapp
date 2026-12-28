// Voice notes. The sound goes to the disk every two seconds while it is recorded, so not even a power cut loses more
// than that. The microphone is on only while the red light is.
import { signal, type Signal } from '@preact/signals';
import { ensureRich } from '../../app/insert';
import { Icon } from '../../app/Icon';
import type { App, Tab } from '../../core/app';
import { follow } from '../../core/names';
import { StoreError, type Ref } from '../../storage/types';
import { putOn } from './add';
import { refresh } from './block';
import { stamped } from './clip';
import { clamp, clock } from './maths';
import { leaveRoom, lengthOf } from './webm';

export interface Recording {
  /** The file it goes to. Empty until the first piece is on the disk. */
  name: string;
  page(): Ref;
  time: Signal<number>;
  level: Signal<number>;
  paused: Signal<boolean>;
  pause(): void;
  stop(): Promise<void>;
}
export const recording = signal<Recording | null>(null);
const EVERY = 2000;
let starting = false;

function trouble(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Plug one in and try again.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The microphone can’t be used now. Another app may be using it.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Windows does not let apps use the microphone. Turn it on in Settings, under Privacy & security, Microphone.';
  return e instanceof Error ? e.message : String(e);
}

export async function record(app: App, tab: Tab, o: { ask?: boolean } = {}) {
  if (recording.value) return void (await recording.value.stop());
  if (starting) return;
  starting = true;
  try {
    const knows = (app.settings.value.more.media as { mic?: boolean } | undefined)?.mic;
    if (!knows && o.ask !== false) {
      const yes = await app.ask({ title: 'Record with the microphone?', text: 'Sound is recorded only while the red light is on, and it stays on this PC, in the folder of the page.', yes: 'Record' });
      if (!yes) return;
      app.set({ more: { ...app.settings.value.more, media: { ...(app.settings.value.more.media as object), mic: true } } });
    }
    const page = await ensureRich(tab);
    if (!page) return;
    await app.host.allowMicrophone();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    await run(app, page, stream);
  } catch (e) {
    app.tell(trouble(e), { tone: 'bad' });
  } finally {
    starting = false;
  }
}

async function run(app: App, page: Ref, stream: MediaStream) {
  const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64000 });
  const time = signal(0), level = signal(0), paused = signal(false), ctx = new AudioContext(), ear = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(ear);
  const heard = new Float32Array(ear.fftSize);
  let before = 0, since = performance.now(), size = 0, room: number | null = null, chain: Promise<unknown> = Promise.resolve(), over: Promise<void> | null = null, failed = '';
  const gone = (from: Ref, to: Ref) => { page = follow(page, from, to); };
  app.onMoved.push(gone);
  const look = setInterval(() => {
    if (!paused.value) time.value = (before + performance.now() - since) / 1000;
    ear.getFloatTimeDomainData(heard);
    level.value = paused.value ? 0 : clamp(Math.sqrt(heard.reduce((a, v) => a + v * v, 0) / heard.length) * 5, 0, 1);
  }, 66);

  /** One piece to the disk, in order. The page may be on its way to another place: then it is tried there once more. */
  const write = async (b: Uint8Array) => {
    const go = async () => {
      if (self.name) return void (await app.storage.appendFile(page, self.name, b, size));
      const first = leaveRoom(b), f = await app.storage.writeFile(page, `${stamped('Voice note')}.webm`, first.bytes, false);
      self.name = f.name;
      room = first.at;
      b = first.bytes;
      recording.value = { ...self }; // before the block is drawn: it must not try to play what is still growing
      await putOn(page, [{ type: 'audio', src: f.name, alt: f.name.replace(/\.webm$/, ''), data: {} }]);
    };
    try { await go(); } catch (e) {
      if (!(e instanceof StoreError) || e.code !== 'notFound') throw e;
      await new Promise((r) => setTimeout(r, 400));
      await go();
    }
    size += b.length;
  };
  rec.ondataavailable = (e) => {
    chain = chain.then(async () => {
      if (failed || !e.data.size) return;
      try {
        await write(new Uint8Array(await e.data.arrayBuffer()));
      } catch (x) {
        failed = app.words(x);
        void self.stop();
      }
    });
  };
  const self: Recording = {
    name: '', page: () => page, time, level, paused,
    pause() {
      if (paused.value) { rec.resume(); since = performance.now(); } else { rec.pause(); before += performance.now() - since; }
      paused.value = !paused.value;
    },
    stop: () => (over ??= (async () => {
      clearInterval(look);
      if (!paused.value) before += performance.now() - since;
      time.value = before / 1000;
      if (rec.state !== 'inactive') await new Promise<void>((r) => { rec.onstop = () => r(); rec.stop(); });
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      await chain;
      if (self.name && room !== null) await app.storage.fillFile(page, self.name, lengthOf(before), room).catch(() => {});
      app.onMoved.splice(app.onMoved.indexOf(gone), 1);
      if (self.name) refresh(self.name);
      recording.value = null;
      if (failed) app.tell(self.name ? `The recording stopped at ${clock(before / 1000)}. ${failed} What was recorded until then is kept.` : `Nothing was recorded. ${failed}`, { tone: 'bad' });
      else if (!self.name) app.tell('Nothing was recorded.', { tone: 'bad' });
    })()),
  };
  stream.getAudioTracks()[0].onended = () => { if (!over) { failed = 'The microphone was unplugged.'; void self.stop(); } };
  recording.value = self;
  rec.start(EVERY);
}

const BARS = 16;
/** Stays in the corner of the window for as long as the microphone is on. */
export function RecordingLight() {
  const r = recording.value;
  if (!r) return null;
  const on = Math.round(r.level.value * BARS), paused = r.paused.value;
  return (
    <div class="recording" role="group" aria-label="Recording a voice note">
      <i class={`recording-dot${paused ? ' is-paused' : ''}`} /><span class="for-readers" role="status">{paused ? 'Paused' : 'Recording'}</span>
      <b>{clock(r.time.value)}</b>
      <span class="recording-level" aria-hidden="true">{Array.from({ length: BARS }, (_, i) => <i key={i} class={i < on ? 'on' : ''} />)}</span>
      <button type="button" class="tool" aria-label={paused ? 'Go on' : 'Pause'} title={paused ? 'Go on' : 'Pause'} onMouseDown={(e) => e.preventDefault()} onClick={() => r.pause()}><Icon name={paused ? 'mic' : 'pause'} /></button>
      <button type="button" class="solid" onMouseDown={(e) => e.preventDefault()} onClick={() => void r.stop()}>Stop</button>
    </div>
  );
}
