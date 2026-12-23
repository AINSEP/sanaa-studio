import type { EditorPanelPlace } from '@sanaa/contracts';
import { frameReports } from './reports.js';

/** Where each frame says the chat belongs. The frame makes room there and the shell's chat column goes there. */
const places = frameReports<EditorPanelPlace>();
export const publishPlace = places.publish;
export const clearPlace = places.clear;
export const useEditorPlace = places.useReport;
