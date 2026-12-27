import type { ComponentType } from 'preact';
import type { App, Tab } from '../core/app';

/** Places where a feature can add to the window without editing the window's own files. */
export const slots = {
  /** Drawn while `app.panel` has this name. Use `Dialog` for a panel, or fill the window for a studio. */
  panels: new Map<string, ComponentType<{ app: App }>>(),
  /** Small controls at the right of the line under a page's title, in this order. */
  pageTools: [] as { id: string; order: number; view: ComponentType<{ app: App; tab: Tab }> }[],
  /** More lines for the menu at the top right. */
  appMenu: [] as { command: string; order: number }[],
};

export function addPanel(name: string, view: ComponentType<{ app: App }>) {
  slots.panels.set(name, view);
}
export function addPageTool(id: string, order: number, view: ComponentType<{ app: App; tab: Tab }>) {
  slots.pageTools.push({ id, order, view });
  slots.pageTools.sort((a, b) => a.order - b.order);
}
