import type { LibraryMenu } from '../shell/menus.js';
import { frameReports } from './reports.js';

/** Each frame knows its own files and calls. */
const menus = frameReports<LibraryMenu>();
export const publishLibrary = menus.publish;
export const useLibraryMenu = menus.useReport;
