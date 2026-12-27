import { join } from 'node:path';
import type { SqlPort } from '@sanaa/contracts';
import { createDiskFontStorage, createGoogleFontCatalog, createOpenTypeEngine } from '@sanaa/font-engines';
import { bindFonts, type FontDeps } from '@sanaa/fonts';
import { createFontRepo } from '@sanaa/fonts/sql';

export function mountFonts(required: Pick<FontDeps, 'readUpload' | 'releaseUpload' | 'report' | 'serialize'> & {
  sql: SqlPort; root: string; clock(): number; fetch: typeof fetch; catalog?: FontDeps['catalog'];
  /** Where a built server keeps its copy of the default typeface. */
  textFonts?: string;
}) {
  return bindFonts({
    records: createFontRepo(required.sql), storage: createDiskFontStorage(join(required.root, 'fonts')),
    catalog: required.catalog ?? createGoogleFontCatalog({ fetch: required.fetch, now: required.clock }),
    engine: createOpenTypeEngine({ directory: required.textFonts }), readUpload: required.readUpload, releaseUpload: required.releaseUpload, report: required.report,
    serialize: required.serialize,
  });
}
