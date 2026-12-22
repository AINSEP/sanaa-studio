import { z } from 'zod';
import type { CraftRelease } from './modules.js';

const relativePath = z.string().max(200).regex(/^(?:[A-Za-z0-9_][A-Za-z0-9._-]*\/)*[A-Za-z0-9_][A-Za-z0-9._-]*\/?$/);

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
   * Where Studio's chat goes, in CSS pixels. It is `width` wide and starts `top` below the Studio bar. By default it
   * lies `over` the editor's own right-hand column; an editor without such a column has it `beside`, and narrows.
   * `bottom` keeps it above rows the editor has under that column, such as a status bar.
   */
  panel: z.object({
    width: z.number().int().positive(), top: z.number().int().nonnegative(), bottom: z.number().int().nonnegative().optional(),
    place: z.enum(['over', 'beside']).optional(),
  }),
});
export type CraftEditorPage = z.output<typeof craftEditorPage>;

/** A page plus its pinned web build (`kind: 'files'`), which the server installs and serves. */
export type CraftEditorSite = CraftEditorPage & { files: CraftRelease };

/** Where a page's files are served, with a trailing slash. */
export const editorBasePath = (page: Pick<CraftEditorPage, 'moduleId' | 'version'>) => '/editors/' + page.moduleId + '/' + page.version + '/';
