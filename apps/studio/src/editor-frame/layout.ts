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

/**
 * The zoom that gives a page the width it needs in `row` CSS pixels, with the chat in `place` or, when there is none,
 * without it. Over an editor's own column the chat takes less the larger the editor draws that column.
 */
export function fitZoom({ zoom = 1, fit, panel }: CraftEditorPage, row: number, place: EditorPanelPlace | undefined) {
  if (!fit) return zoom;
  const chat = place ? chatWidth : 0;
  const overlap = place === 'over' ? panel.width : 0;
  const fitted = Math.min(row / fit.width, (row - chat) / (fit.width - overlap));
  // Rounded down, so rounding never leaves the editor a pixel short.
  return Math.max(fit.minZoom, Math.min(zoom, Math.floor(fitted * 1000) / 1000));
}

/** The edges `editor-surface.css` darkens in light, as a `border-width`: the editor's own bars, or only its menu row. */
function shade({ light, menuRow, zoom = 1 }: CraftEditorPage) {
  if (!light?.bars) return `${menuRow?.height ?? 0}px 0 0`;
  const { top, left, right, bottom } = light.bars;
  // The chat lies over the frame's cut-off end, so the right-hand bars start that much further in.
  return `${top * zoom}px calc(var(--studio-editor-cut) + ${right * zoom}px) ${bottom * zoom}px ${left * zoom}px`;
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
    '--studio-editor-shade': shade(site),
  };
}

/** What `editor-surface.css` and the menu row take from the open editor's manifest. */
export function editorVariables({ colors = editorColors, light, menuRow }: CraftEditorPage): Record<`--${string}`, string> {
  return {
    '--editor-surface': colors.surface, '--editor-field': colors.field,
    ...'dim' in colors && colors.dim ? { '--editor-dim': colors.dim } : {},
    ...light ? { '--editor-light-surface': light.surface, '--editor-light-field': light.field } : {},
    ...menuRow ? { '--studio-menu-height': menuRow.height + 'px' } : {},
  };
}
