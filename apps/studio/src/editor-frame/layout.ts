import type { CraftEditorPage, EditorPanelPlace } from '@sanaa/contracts';
import { editorColors } from '@sanaa/contracts';

/** Studio's menu row and chat column, in CSS pixels. The shell's grid has the same sizes. */
export const menuRowHeight = 32;
export const chatWidth = 360;

/** Where an editor starts, from the top of the window: at the top when Studio's buttons sit over its own menu row. */
const editorTop = (site: Pick<CraftEditorPage, 'menuRow'>) => site.menuRow ? 0 : menuRowHeight;

/**
 * The chat's place in the right column of this editor page: level with the editor's own right-hand column, and above
 * any rows the editor has under that column. `reported` is what the frame says it shows now.
 */
export function chatColumn({ menuRow, panel, zoom = 1 }: CraftEditorPage, reported?: EditorPanelPlace): { top: number; bottom?: number } {
  // Beside the editor there is no panel under the chat to line up with: it starts right under the top row.
  if (reported === 'beside') return { top: menuRow?.height ?? menuRowHeight };
  return { top: editorTop({ menuRow }) + panel.top * zoom, ...panel.bottom ? { bottom: panel.bottom * zoom } : {} };
}

/**
 * How much of the frame's width the chat takes. Over an editor's own column only what the chat adds to that column is
 * taken, so the chat covers exactly the column; beside an editor the whole chat is.
 */
export function frameCut(site: CraftEditorPage, place: EditorPanelPlace) {
  return place === 'beside' ? chatWidth : Math.max(0, chatWidth - site.panel.width * (site.zoom ?? 1));
}

/** The variables `editor-frame.css` sizes one editor by. `chat`: it is beside or over the editor now. */
export function frameStyle(site: CraftEditorPage, place: EditorPanelPlace, chat: boolean): Record<`--studio-editor-${string}`, string | number> {
  const colors = site.colors ?? editorColors;
  return {
    '--studio-editor-top': editorTop(site) + 'px',
    '--studio-editor-cut': (chat ? frameCut(site, place) : 0) + 'px',
    '--studio-editor-chat': (chat ? chatWidth : 0) + 'px',
    '--studio-editor-zoom': site.zoom ?? 1,
    '--studio-editor-surface': colors.surface,
    '--studio-editor-menu': site.menuRow?.color ?? colors.surface,
    '--studio-editor-menu-height': (site.menuRow?.height ?? 0) + 'px',
  };
}

/** What `editor-surface.css` and the menu row take from the open editor's manifest. */
export function editorVariables({ colors = editorColors, light, menuRow }: CraftEditorPage): Record<`--${string}`, string> {
  return {
    '--editor-surface': colors.surface, '--editor-field': colors.field,
    ...'dim' in colors && colors.dim ? { '--editor-dim': colors.dim } : {},
    ...light ? { '--editor-light-surface': light.surface, '--editor-light-field': light.field, '--editor-light-menu': light.menu ?? light.surface } : {},
    ...menuRow ? { '--studio-menu-height': menuRow.height + 'px' } : {},
  };
}
