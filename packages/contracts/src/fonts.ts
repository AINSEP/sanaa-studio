import { z } from 'zod';
import { id, label } from './tools.js';

export const catalogKey = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);
export const openFontLicense = z.enum(['OFL-1.1', 'Apache-2.0']);
export const catalogFamily = z.strictObject({ key: catalogKey, name: label, license: openFontLicense });
export const catalogResult = z.strictObject({
  items: z.array(catalogFamily), status: z.enum(['online', 'cached', 'offline']), next: z.number().int().positive().optional(),
});
export const fontFormat = z.enum(['ttf', 'otf']);
export const fontFilename = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._,\-[\]]{0,150}\.(ttf|otf)$/i);
export const fontLicenseFile = z.enum(['OFL.txt', 'LICENSE.txt', 'LICENSE', 'APACHE.txt']);
export const fontRecord = z.strictObject({
  id, name: label, faces: z.array(fontFilename).min(1).max(40), primary: fontFilename,
  source: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('local'), license: z.null() }),
    z.strictObject({ kind: z.literal('catalog'), key: catalogKey, license: openFontLicense, licenseFile: fontLicenseFile }),
  ]),
}).refine(font => font.faces.includes(font.primary));
export const fontList = z.strictObject({ items: z.array(fontRecord), next: id.optional() });
export const fontOutline = z.string().max(300_000).regex(/^[MLQCZ0-9.eE+,\s-]*$/);
/**
 * How a text layer in a chosen font is drawn: path data in ems. A line with a character neither that font nor the
 * default typeface has is left as text instead, `row` lines down, to be drawn as default text is.
 */
export const textOutline = z.union([fontOutline, z.strictObject({
  path: fontOutline, lines: z.array(z.strictObject({ row: z.number().int().nonnegative(), text: z.string() })),
})]);
export type TextOutline = z.infer<typeof textOutline>;
export const fontBytesLimit = 32 * 1024 * 1024;
export type FontRecord = z.infer<typeof fontRecord>;
export type CatalogFamily = z.infer<typeof catalogFamily>;
export type CatalogResult = z.infer<typeof catalogResult>;
export type FontFormat = z.infer<typeof fontFormat>;
export type FontLicenseFile = z.infer<typeof fontLicenseFile>;
