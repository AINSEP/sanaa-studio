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
    defineTool({ id: 'media.missing.list', risk: 'read', input: search, example: { limit: 20 }, keywords: ['missing media', 'broken links', 'offline files', 'missing clips', 'broken images'],
      description: 'List missing Library media links across Canvas documents and saved timeline projects.\nUse when: Finding broken or offline image, video, or audio references across the workspace before relinking them.\nDon\'t use when: Checking links inside one specific Canvas document (use canvas.media.links instead), one specific project (use project.media.links instead), or fixing a missing link (use media.relink instead).\nArguments: cursor (optional { collection: "canvas" | "project", after?: UUID } from previous next) and limit (optional integer 1–100, default 50).\nReturns: Object with items (array of missing canvas or project reference locators with assetId and mediaKind) and optional next cursor.\nSide effects: None; read-only scan across Canvas documents and projects.\nFails when: invalid_input if cursor or limit is invalid.\nExample requests: "find all missing media files across my projects and canvases"; "list broken image or clip links".',
      usageNotes: 'Pass next as cursor until it is absent. A page may have no missing links.',
      run: input => listMissing(ports, input) }),
    defineTool({ id: 'media.relink', risk: 'write', input: relink, keywords: ['relink media', 'fix broken link', 'replace missing clip', 'reconnect asset'],
      example: { collection: 'project', id: exampleId, revision: 0, track: 0, item: 0, assetId: exampleId },
      description: 'Relink one Canvas image layer or project timeline clip to an available compatible Library asset in an undoable edit.\nUse when: Repairing a missing reference reported by media.missing.list across either Canvas or Project collections.\nDon\'t use when: Listing missing links (use media.missing.list instead), relinking directly inside a known Canvas document (use canvas.media.relink instead), or unlinking a project clip (use project.clip.link instead).\nArguments: Discriminated by collection — either { collection: "canvas", documentId, artboardId, id, revision, assetId } or { collection: "project", id, track, item, revision, assetId }.\nReturns: Updated Canvas document or Project snapshot returned by the underlying relink handler.\nSide effects: Updates the layer or clip\'s asset reference as a new undoable revision; does not modify the Library asset itself.\nFails when: not_found if the target document/project/layer/clip or replacement assetId is missing or trashed; conflict if revision is stale; invalid_input if collection fields or asset media kind are incompatible.\nExample requests: "relink this missing video clip to the re-imported file"; "fix the broken image link on my canvas".',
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

