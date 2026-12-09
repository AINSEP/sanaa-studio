import { z } from 'zod';
import { defineTool, empty, id, memoryRequest, pageSize, type Risk } from '@sanaa/contracts';
import type { createApprovals } from './approvals.js';
import type { createActivity } from './adapters/sql/activity.js';
import type { createMemoryReader } from './memory.js';

const route = z.enum(['/library', '/canvas', '/video', '/brand', '/fonts']);
export const studioContext = z.strictObject({ route, selectedIds: z.array(id).max(20), visibleIds: z.array(id).max(100),
  folderId: id.nullable().optional(), documentId: id.optional(), artboardId: id.optional(), layerId: id.optional(), jobId: id.optional(), brandId: id.optional(), fontId: id.optional() });
const studioRisk = {
  'get_page_context': 'read', 'studio.context.set': 'write', 'studio.navigate': 'write',
  'diagnostics.memory.get': 'read', 'activity.list': 'read', 'studio.approvals.list': 'read',
} satisfies Record<string, Risk>;

export function studioTools(required: {
  memory: ReturnType<typeof createMemoryReader>; activity: ReturnType<typeof createActivity>; approvals: ReturnType<typeof createApprovals>;
}) {
  let context = { route: '/library', selectedIds: [], visibleIds: [] } as z.output<typeof studioContext>;
  let nav = { route: context.route, version: 0 };
  return { navigation: () => nav, derived: studioRisk, tools: [
    defineTool({ id: 'get_page_context', risk: 'read', description: 'Get the current Studio route, active library folder, canvas document/artboard/layer, video job, brand kit or font, plus visible IDs.', input: empty, example: {}, run: () => context }),
    defineTool({ id: 'studio.context.set', usageNotes: "Publish only actual IDs visible or selected in the current Studio view. Omit entity fields that do not apply.", risk: 'write', description: 'Publish the current visible entities and selection in Studio.', input: studioContext, example: context, run: input => { context = input; return context; } }),
    defineTool({ id: 'studio.navigate', risk: 'write', description: 'Open Library, Canvas, Video, Brand Kit or Fonts in Studio.', input: z.strictObject({ route }), example: { route: '/library' }, run: input => {
      nav = { route: input.route, version: nav.version + 1 }; return nav;
    } }),
    defineTool({ id: 'diagnostics.memory.get', risk: 'read', description: 'Inspect memory and CPU of Studio-owned processes. RSS is approximate, not private memory.', input: memoryRequest, example: {}, run: required.memory }),
    defineTool({ id: 'activity.list', risk: 'read', description: 'Review recent tool writes and their recorded outcomes.', input: z.strictObject({ limit: pageSize }), example: {}, run: input => required.activity.list(input.limit) }),
    defineTool({ id: 'studio.approvals.list', risk: 'read', description: 'List approval references. Only Studio can confirm them.', input: empty, example: {}, run: (_, context) => required.approvals.list().map(entry => context.caller === 'owner' ? entry : { id: entry.id, tool: entry.tool }) }),
  ] };
}
