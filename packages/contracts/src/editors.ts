import { z } from 'zod';
import type { CraftRelease } from './modules.js';

const relativePath = z.string().max(200).regex(/^(?:[A-Za-z0-9_][A-Za-z0-9._-]*\/)*[A-Za-z0-9_][A-Za-z0-9._-]*\/?$/);

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** The colours a page without its own gets: its surface, and the darker one of its fields. */
export const editorColors = { surface: '#282828', field: '#202020' } as const;

/**
 * An upstream editor's own web build, hosted unmodified as a module page. A module route carries this so Studio can
 * frame it without knowing the app: everything particular to one upstream build belongs in the module that declares it.
 */
export const craftEditorPage = z.object({
  moduleId: z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  /** The pinned upstream release the page serves. */
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  /** The entry page inside the build. */
  entry: relativePath,
  /** What the entry page is opened with, such as a switch for its embedding mode. */
  query: z.string().max(100).regex(/^[a-z][a-z0-9=&_-]*$/).optional(),
  /** Request prefixes the build asks for that live elsewhere in its own folder. */
  aliases: z.array(z.object({ from: relativePath, to: relativePath })).max(8),
  /**
   * The editor's own right-hand column, in CSS pixels: `width` wide, its content starting `top` below the top of the
   * editor. By default Studio's chat lies `over` it; an editor without such a column has the chat `beside`, and narrows.
   * `bottom` keeps the chat above rows the editor has under that column, such as a status bar.
   */
  panel: z.object({
    width: z.number().int().positive(), top: z.number().int().nonnegative(), bottom: z.number().int().nonnegative().optional(),
    place: z.enum(['over', 'beside']).optional(),
  }),
  /** What Studio paints around the editor in dark, so the two read as one window. Absent: `editorColors`. */
  /** `dim`: the colour of dim text, for surfaces too light for the dark theme's own. */
  colors: z.object({ surface: hexColor, field: hexColor, dim: hexColor.optional() }).optional(),
  /**
   * The editor's own menu row, when Studio's buttons can sit over its empty right end: `end` is where its menus stop,
   * from the editor's left edge. Absent: Studio draws its own row above the editor.
   */
  menuRow: z.object({
    place: z.literal('over'), height: z.number().int().positive(), end: z.number().int().nonnegative(), color: hexColor,
  }).optional(),
  /**
   * The editor follows Studio's light or dark, and these are its colours in light, for what Studio paints around it.
   * Its own menu row (`menuRow`) is tinted to `surface`. Without `light` the editor stays dark, and so does what Studio
   * draws over it. `bars`: how far the editor's own bars reach in from each edge, in its own CSS pixels, when they are
   * lighter than `surface`; they are tinted to it too. `right` counts from the end of the editor's own right-hand column.
   */
  light: z.object({
    surface: hexColor, field: hexColor,
    bars: z.object({
      top: z.number().int().nonnegative(), left: z.number().int().nonnegative(),
      right: z.number().int().nonnegative(), bottom: z.number().int().nonnegative(),
    }).optional(),
  }).optional(),
  /** Draws a large editor smaller. Absent: 1. */
  zoom: z.number().min(0.25).max(2).optional(),
  /**
   * The width the editor needs, in its own CSS pixels. A frame too narrow for it is drawn smaller than `zoom`, down to
   * `minZoom`. Absent: `zoom` always.
   */
  fit: z.object({ width: z.number().int().positive(), minZoom: z.number().min(0.25).max(2) }).optional(),
});
export type CraftEditorPage = z.output<typeof craftEditorPage>;

/** A page plus its pinned web build (`kind: 'files'`), which the server installs and serves. */
export type CraftEditorSite = CraftEditorPage & { files: CraftRelease };

/** Where a page's files are served, with a trailing slash. */
export const editorBasePath = (page: Pick<CraftEditorPage, 'moduleId' | 'version'>) => '/editors/' + page.moduleId + '/' + page.version + '/';
