import type { ComponentType } from 'preact';
import type { App, Tab } from '../core/app';
import type { Ref } from '../storage/types';
import type { MenuItem } from './Menu';
import type { HitGroup } from './Picker';

type View = { id: string; order: number; view: ComponentType<{ app: App; tab: Tab }> };
type Menu = { order: number; items: (app: App, node: Ref) => MenuItem[] };

/** Places where a feature can add to the window without editing the window's own files. */
export const slots = {
  /** Drawn while `app.panel` has this name. Use `Dialog` for a panel, or fill the window for a studio. */
  panels: new Map<string, ComponentType<{ app: App }>>(),
  /** The panels that fill the window under the title bar. */
  whole: new Set<string>(),
  /** Small controls at the right of the line under a page's title, in this order. */
  pageTools: [] as View[],
  /** Bars between the tabs and the page. They stay while the page scrolls. */
  pageBars: [] as View[],
  /** Quiet things below the words of a page. */
  pageFoot: [] as View[],
  /** Things that float over the window, such as the bar over a selection. Always drawn; they show nothing when idle. */
  overlays: [] as ComponentType<{ app: App }>[],
  /** Lines in the menu of a notebook, section or page: in the lists, and behind the dots on a page. */
  nodeMenu: [] as Menu[],
  /** Lines in the menu that makes something new in a section. */
  newMenu: [] as Menu[],
  /** More things the search box (Ctrl+K) finds for what was typed. */
  palette: [] as ((app: App, typed: string) => HitGroup)[],
  /** More lines for the menu at the top right. */
  appMenu: [] as { command: string; order: number }[],
};

/** `whole`: it fills the window under the title bar, like the 3D studio. What is behind it can't be reached or seen. */
export function addPanel(name: string, view: ComponentType<{ app: App }>, o: { whole?: boolean } = {}) {
  slots.panels.set(name, view);
  if (o.whole) slots.whole.add(name);
}
const add = <T extends { order: number }>(list: T[], x: T) => {
  list.push(x);
  list.sort((a, b) => a.order - b.order);
};
export const addPageTool = (id: string, order: number, view: View['view']) => add(slots.pageTools, { id, order, view });
export const addPageBar = (id: string, order: number, view: View['view']) => add(slots.pageBars, { id, order, view });
export const addPageFoot = (id: string, order: number, view: View['view']) => add(slots.pageFoot, { id, order, view });
export const addOverlay = (view: ComponentType<{ app: App }>) => void slots.overlays.push(view);
export const addNodeMenu = (order: number, items: Menu['items']) => add(slots.nodeMenu, { order, items });
export const addNewMenu = (order: number, items: Menu['items']) => add(slots.newMenu, { order, items });
