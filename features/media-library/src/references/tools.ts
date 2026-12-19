import { defineTool, type Risk, exampleId, id, pageSize } from '@sanaa/contracts';
import { z } from 'zod';

const collection = z.enum(['canvas', 'project']);
const cursorSchema = z.strictObject({ collection, after: id.optional() });
const search = z.strictObject({ cursor: cursorSchema.optional(), limit: pageSize });
const revision = z.int().nonnegative();
const canvasTarget = z.strictObject({ collection: z.literal('canvas'), documentId: id, artboardId: id, id, revision });
const projectTarget = z.strictObject({ collection: z.literal('project'), id, track: z.int().nonnegative(), item: z.int().nonnegative(), revision });
const relink = z.discriminatedUnion('collection', [canvasTarget.extend({ assetId: id }), projectTarget.extend({ assetId: id })]);
type Reference = (z.infer<typeof canvasTarget> | z.infer<typeof projectTarget>) & {
  assetId: string | null; mediaKind: 'image' | 'video' | 'audio';
};
type Page = { id: string; missing: Reference[] }[];
type Scope = { after?: string; limit: number };

export type MediaReferences = {
  [K in z.infer<typeof collection>]: {
    list(input: Scope): Promise<Page>;
    relink(input: Extract<z.infer<typeof relink>, { collection: K }>): Promise<unknown>;
  };
};

export function bindMediaReferences(ports: MediaReferences) {
  return { derived: { 'media.missing.list': 'read', 'media.relink': 'write' } satisfies Record<string, Risk>, tools: [
    defineTool({ id: 'media.missing.list', risk: 'read', input: search, example: { limit: 20 },
      description: 'List missing Library links in Canvas documents and Video and Audio tracks across saved projects.',
      usageNotes: 'Pass next as cursor until it is absent. A page may have no missing links.',
      run: input => listMissing(ports, input) }),
    defineTool({ id: 'media.relink', risk: 'write', input: relink,
      example: { collection: 'project', id: exampleId, revision: 0, track: 0, item: 0, assetId: exampleId },
      description: 'Replace one media reference with an available compatible Library asset in an undoable edit.',
      usageNotes: 'Use the collection, locator and revision from media.missing.list, and a replacement assetId from Library.',
      run: input => input.collection === 'canvas' ? ports.canvas.relink(input) : ports.project.relink(input) }),
  ] };
}

async function listMissing(ports: MediaReferences, input: z.output<typeof search>): Promise<{ items: Reference[]; next?: z.infer<typeof cursorSchema> }> {
  const { cursor = { collection: 'canvas' }, limit } = input;
  const { collection, after } = cursor;
  const page = await ports[collection].list({ after, limit });
  const last = page.at(-1);
  if (!last && collection === 'canvas') return listMissing(ports, { limit, cursor: { collection: 'project' } });
  const next = page.length === limit && last ? { collection, after: last.id } : nextCollection(collection);
  return { items: page.flatMap(document => document.missing), next };
}

function nextCollection(collection: z.infer<typeof cursorSchema>['collection']) {
  if (collection === 'canvas') return { collection: 'project' as const };
}

