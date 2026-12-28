import type { PageKind, Ref } from '../storage/types';

export type Look = 'dark' | 'glass';
export interface Bounds { x: number; y: number; w: number; h: number; maximized?: boolean }

/** Kept in settings.json, outside the notes folder. Same shape as `Settings` in src-tauri/src/settings.rs. */
export interface Settings {
  look: Look;
  /** 15 to 100. How solid the window's surfaces are; the words on them never fade. */
  opacity: number;
  /** The level each look was last used at. */
  opacityDark: number;
  opacityGlass: number;
  pinned: boolean;
  /** Pixels, 11 to 48. */
  textSize: number;
  clickNewTab: boolean;
  newPage: PageKind;
  motion: 'system' | 'less' | 'full';
  sidebar: boolean;
  leftWidth: number;
  midWidth: number;
  section: Ref | null;
  tabs: Ref[];
  active: Ref | null;
  windows: { page: Ref; bounds: Bounds | null }[];
  bounds: Bounds | null;
  /** Small things a feature wants remembered, by feature name. */
  more: Record<string, unknown>;
}

export const DEFAULTS: Settings = {
  look: 'dark', opacity: 88, opacityDark: 88, opacityGlass: 72, pinned: false, textSize: 16, clickNewTab: false, newPage: 'rich',
  motion: 'system', sidebar: true, leftWidth: 220, midWidth: 220, section: null, tabs: [], active: null, windows: [], bounds: null, more: {},
};

/** A change put over the settings. In `more` each name stands for itself, so two windows never undo each other's. */
export function changed<T extends Partial<Settings>>(s: T, patch: Partial<Settings>): T {
  return { ...s, ...patch, ...(patch.more ? { more: { ...s.more, ...patch.more } } : {}) };
}

export const OPACITY_MIN = 15;
export const clampOpacity = (v: number) => Math.max(OPACITY_MIN, Math.min(100, Math.round(v)));
export const clampText = (v: number) => Math.max(11, Math.min(48, Math.round(v)));

/** Changing the look goes back to the level that look was last used at, as in the first app. */
export function switchLook(s: Settings): Partial<Settings> {
  return s.look === 'dark'
    ? { look: 'glass', opacityDark: s.opacity, opacity: Math.min(s.opacity, s.opacityGlass) }
    : { look: 'dark', opacityGlass: s.opacity, opacity: s.opacityDark };
}
export const levelName = (v: number) => (v >= 100 ? 'Solid' : v <= 40 ? 'Ghost' : 'Tinted');
