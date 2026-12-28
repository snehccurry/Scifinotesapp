// When a part of the window breaks, only that part goes. The words are held by the page's session, not by what is drawn.
import { Component, type ComponentChildren } from 'preact';
import type { App, Tab } from '../core/app';
import type { Host } from '../core/host';
import { Emblem, Icon } from './Icon';

/** One line about it for the file beside the settings. */
export const said = (e: unknown) => (e instanceof Error ? (e.stack?.includes(e.message) ? e.stack : `${e.name}: ${e.message}\n${e.stack ?? ''}`) : String(e));
export const report = (host: Host, e: unknown) => void host.noteProblem(said(e)).catch(() => {});

type State = { broken: boolean };
abstract class Catch<P> extends Component<P & { app: App; children: ComponentChildren }, State> {
  state: State = { broken: false };
  componentDidCatch(e: unknown) {
    console.warn(e); // not an error for the tests: it was dealt with here
    report(this.props.app.host, e);
    this.setState({ broken: true });
    this.caught?.();
  }
  caught?(): void;
}

export class PageGuard extends Catch<{ tab: Tab }> {
  /** The words go to the disk first; then the page is drawn again from them. */
  again = async () => {
    await this.props.tab.session.settle();
    this.setState({ broken: false });
  };
  render() {
    const { app, tab, children } = this.props;
    if (!this.state.broken) return children;
    return app.activeKey.value === tab.key ? (
      <section class="page">
        <div class="sorry is-page" role="alert"><Icon name="alert" size={28} /><h2>This page can’t be shown right now</h2><p>The app made a mistake while drawing it. Your words are safe.</p>
          <button type="button" class="solid" onClick={() => void this.again()}>Try again</button></div>
      </section>
    ) : null;
  }
}

/** A panel that breaks closes, and the window goes on. */
export class PanelGuard extends Catch<{ name: string }> {
  caught() {
    const { app } = this.props;
    queueMicrotask(() => { app.panel.value = null; app.tell('That stopped because of a mistake in the app. What was saved is safe.', { tone: 'bad' }); });
  }
  componentDidUpdate(was: { name: string }) { if (this.state.broken && was.name !== this.props.name) this.setState({ broken: false }); }
  render() { return this.state.broken ? null : this.props.children; }
}

/** The whole window, when nothing else is left: also when the app could not start. */
export function Broken({ host, title, text, before }: { host: Host; title: string; text: string; before?(): Promise<unknown> }) {
  const again = async () => {
    await Promise.race([before?.(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
    location.reload();
  };
  return (
    <div class="shell is-broken">
      <header class="titlebar" data-tauri-drag-region><div class="brand"><Emblem /><span>SCI-FI NOTES</span></div><div class="grow" data-tauri-drag-region /><div class="window-buttons"><button type="button" class="is-close" aria-label="Close" onClick={() => host.close()}><Icon name="close" /></button></div></header>
      <main class="deck"><div class="sorry is-page" role="alert"><Icon name="alert" size={28} /><h2>{title}</h2><p>{text}</p><button type="button" class="solid" autofocus onClick={() => void again()}>Try again</button></div></main>
    </div>
  );
}
export class AppGuard extends Catch<object> {
  render() {
    const { app, children } = this.props;
    return this.state.broken
      ? <Broken host={app.host} title="Something went wrong" text="The window has to be drawn again. Your notes are safe." before={() => Promise.all(app.tabs.value.map((t) => t.session.settle()))} />
      : children;
  }
}
