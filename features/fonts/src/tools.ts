import { catalogKey, defineTool, exampleId as sample, id, pageSize, pagination } from '@sanaa/contracts';
import { z } from 'zod';
import type { createFonts } from './service.js';

export function fontTools(service: ReturnType<typeof createFonts>) {
  return [
    defineTool({ id: 'fonts.search', risk: 'read', keywords: ['Google Fonts', 'browse typefaces', 'font catalog'],
      description: 'Browse or search downloadable open fonts by family name. An empty query browses the catalog. Returns availability and a next offset when applicable.',
      input: z.strictObject({ query: z.string().trim().max(160).default(''), offset: z.number().int().min(0).max(10_000).default(0), limit: pageSize }),
      example: { query: 'Roboto' }, run: service.search }),
    defineTool({ id: 'fonts.install', risk: 'write', description: 'Download a catalog family with its license, or import an owner-staged TTF/OTF file. Choose exactly one of key or uploadId.',
      input: z.union([z.strictObject({ id, key: catalogKey }), z.strictObject({ id, uploadId: id })]),
      example: { id: sample, key: 'roboto' }, run: service.install }),
    defineTool({ id: 'fonts.list', risk: 'read', description: 'List locally installed font families, IDs, faces and recorded licenses.',
      input: z.strictObject(pagination), example: {}, run: service.list }),
    defineTool({ id: 'fonts.remove', risk: 'irreversible', description: 'Remove an installed font and its files. Text using it falls back to the default typeface.',
      input: z.strictObject({ id }), example: { id: sample }, run: service.remove }),
    defineTool({ id: 'fonts.outline', risk: 'read', description: 'Get normalized vector outlines for text in an installed font. Returns null if the font is unavailable.',
      input: z.strictObject({ id, text: z.string().max(1000) }), example: { id: sample, text: 'Title' }, run: service.outline }),
  ];
}
