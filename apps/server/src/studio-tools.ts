import { z } from 'zod';
import { defineTool, empty, fallbackPath, id, memoryRequest, pageSize, workspaceList, type Risk, type RouteTable } from '@sanaa/contracts';
import type { createApprovals } from './approvals.js';
import type { createActivity } from './adapters/sql/activity.js';
import type { createMemoryReader } from './memory.js';

/** Workspace routes only: shell pages such as Settings or Memory are never agent-navigable. */
export function workspaceRoute(routes: RouteTable) {
  const [first, ...rest] = routes.workspace.map(route => route.path);
  if (!first) throw new Error('The route registry has no workspace pages.');
  return z.enum([first, ...rest]);
}
export const studioContext = (routes: RouteTable) => z.strictObject({ route: workspaceRoute(routes), selectedIds: z.array(id).max(20), visibleIds: z.array(id).max(100),
  folderId: id.nullable().optional(), documentId: id.optional(), artboardId: id.optional(), layerId: id.optional(), jobId: id.optional(), brandId: id.optional(), fontId: id.optional() });
/** The last route an agent opened. Studio polls it and follows a rising version. */
export type StudioNavigation = { route: string; version: number };
const studioRisk = {
  'get_page_context': 'read', 'studio.context.set': 'write', 'studio.navigate': 'write',
  'diagnostics.memory.get': 'read', 'activity.list': 'read', 'studio.approvals.list': 'read',
} satisfies Record<string, Risk>;

export function studioTools(required: {
  memory: ReturnType<typeof createMemoryReader>; activity: ReturnType<typeof createActivity>; approvals: ReturnType<typeof createApprovals>;
  routes: RouteTable;
}) {
  const route = workspaceRoute(required.routes);
  const contextInput = studioContext(required.routes);
  let context: z.output<typeof contextInput> = { route: fallbackPath, selectedIds: [], visibleIds: [] };
  let nav: StudioNavigation = { route: context.route, version: 0 };
  return { navigation: () => nav, derived: studioRisk, tools: [
    defineTool({ id: 'get_page_context', risk: 'read', description: 'Get the current Studio route, active library folder, canvas document/artboard/layer, video job, brand kit or font, plus visible IDs.', input: empty, example: {}, run: () => context }),
    defineTool({ id: 'studio.context.set', usageNotes: "Publish only actual IDs visible or selected in the current Studio view. Omit entity fields that do not apply.", risk: 'write', description: 'Publish the current visible entities and selection in Studio.', input: contextInput, example: context, run: input => { context = input; return context; } }),
    defineTool({ id: 'studio.navigate', risk: 'write', description: 'Open ' + workspaceList(required.routes) + ' in Studio.', input: z.strictObject({ route }), example: { route: fallbackPath }, run: input => {
      nav = { route: input.route, version: nav.version + 1 }; return nav;
    } }),
    defineTool({ id: 'diagnostics.memory.get', risk: 'read', description: 'Inspect memory and CPU of Studio-owned processes. RSS is approximate, not private memory.', input: memoryRequest, example: {}, run: required.memory }),
    defineTool({ id: 'activity.list', risk: 'read', description: 'Review recent tool writes and their recorded outcomes.', input: z.strictObject({ limit: pageSize }), example: {}, run: input => required.activity.list(input.limit) }),
    defineTool({ id: 'studio.approvals.list', risk: 'read', description: 'List approval references. Only Studio can confirm them.', input: empty, example: {}, run: (_, context) => required.approvals.list().map(entry => context.caller === 'owner' ? entry : { id: entry.id, tool: entry.tool }) }),
  ] };
}
