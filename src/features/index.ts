import type { App } from '../core/app';
import { exchange } from './exchange';
import { history } from './history';
import { ink } from './ink';
import { media } from './media';
import { organize } from './organize';
import { rescue } from './rescue';
import { search } from './search';
import { studio3d } from './studio3d';
import { templates } from './templates';
import { writing } from './writing';

/**
 * Everything beyond the shell plugs in here, one folder per feature. A feature's `install` registers its
 * blocks, commands, panels and page tools; it never edits another feature's files.
 */
export type Install = (app: App) => void;
export const features: Install[] = [writing, search, organize, history, templates, media, studio3d, ink, exchange, rescue];
