import { signal } from '@preact/signals';

export const NARROW = 620;
/** Below this, notebooks sit above the pages in one column instead of beside them. */
export const STACK = 940;
export const width = signal(typeof innerWidth === 'number' ? innerWidth : 1200);
if (typeof addEventListener === 'function') addEventListener('resize', () => { width.value = innerWidth; });
