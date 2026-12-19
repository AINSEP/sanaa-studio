import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { defineTool, empty, fallbackPath, id, localAccessSetting, memoryRequest, pageSize, settingsPatch, workspaceList, type InstallableModule, type Invocation, type Risk, type RouteTable, type Tool } from '@sanaa/contracts';
import type { createApprovals } from './approvals.js';
import type { createActivity } from './adapters/sql/activity.js';
import type { SettingsStore } from './adapters/sql/settings.js';
import type { createMemoryReader } from './memory.js';
import { agentVisible } from './wiring.js';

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
type StudioContext = z.output<ReturnType<typeof studioContext>>;
/** Page context and navigation outlive the tool batch, which is rebuilt whenever module routes change. */
export type StudioState = { context: StudioContext; nav: StudioNavigation };
export function createStudioState(): StudioState {
  return { context: { route: fallbackPath, selectedIds: [], visibleIds: [] }, nav: { route: fallbackPath, version: 0 } };
}
const studioRisk = {
  'get_page_context': 'read', 'studio.ids.new': 'read', 'studio.context.set': 'write', 'studio.navigate': 'write', 'studio.shell.navigate': 'read',
  'diagnostics.memory.get': 'read', 'activity.list': 'read', 'studio.approvals.list': 'read',
  'studio.settings.get': 'read', 'studio.settings.set': 'write',
  'settings.local_access.get': 'read', 'settings.local_access.set': 'write',
} satisfies Record<string, Risk>;

export function studioTools(required: {
  memory: ReturnType<typeof createMemoryReader>; activity: ReturnType<typeof createActivity>; approvals: ReturnType<typeof createApprovals>;
  settings: SettingsStore; onLocalAccessLocked?(caller: Invocation['caller']): void; installable(): readonly InstallableModule[];
  routes: RouteTable; state: StudioState; registry: ReadonlyMap<string, Tool>;
}) {
  const { state } = required;
  const route = workspaceRoute(required.routes);
  const contextInput = studioContext(required.routes);
  // A removed module page can no longer be the current context.
  if (!route.safeParse(state.context.route).success) state.context = createStudioState().context;
  return { derived: studioRisk, tools: [
    defineTool({ id: 'studio.ids.new', risk: 'read', description: 'Generate 1 to 20 fresh UUIDs.',
      usageNotes: 'Use one ID per new object, request or result. Reuse it when retrying the same operation. Look up existing IDs in Studio.',
      keywords: ['uuid', 'ids', 'request', 'result'], input: z.strictObject({ count: z.number().int().min(1).max(20) }), example: { count: 3 },
      run: ({ count }) => ({ ids: Array.from({ length: count }, () => randomUUID()) }) }),
    defineTool({ id: 'get_page_context', risk: 'read', description: 'Get the current Studio route, active library folder, canvas document/artboard/layer, video job, brand kit or font, plus visible IDs and optional modules available to install.', input: empty, example: {}, run: () => ({ ...state.context, installableModules: required.installable() }) }),
    defineTool({ id: 'studio.context.set', usageNotes: "Publish only actual IDs visible or selected in the current Studio view. Omit entity fields that do not apply.", risk: 'write', description: 'Publish the current visible entities and selection in Studio.', input: contextInput, example: createStudioState().context, run: input => { state.context = input; return state.context; } }),
    defineTool({ id: 'studio.navigate', risk: 'write', description: 'Open ' + workspaceList(required.routes) + ' in Studio.', input: z.strictObject({ route }), example: { route: fallbackPath }, run: input => {
      state.nav = { route: input.route, version: state.nav.version + 1 }; return state.nav;
    } }),
    defineTool({ id: 'diagnostics.memory.get', risk: 'read', description: 'Inspect memory and CPU of Studio-owned processes. RSS is approximate, not private memory.', input: memoryRequest, example: {}, run: required.memory }),
    defineTool({ id: 'activity.list', risk: 'read', description: 'Review recent tool writes and their recorded outcomes.', input: z.strictObject({ limit: pageSize }), example: {}, run: (input, context) => required.activity.list(input.limit, context.caller === 'agent' ? visibleTools(required.registry) : undefined) }),
    defineTool({ id: 'studio.approvals.list', risk: 'read', description: 'List approval references. Only Studio can confirm them.', input: empty, example: {}, run: (_, context) => required.approvals.list().map(entry => context.caller === 'owner' ? entry : { id: entry.id, tool: entry.tool }) }),
    shellNavigation(required.routes),
    ...localAccessTools(required),
    // Owner-only: the dispatcher refuses agent calls to them, so an agent can neither read nor change privacy settings.
    defineTool({ id: 'studio.settings.get', ownerOnly: true, risk: 'read', description: "Read the owner's Studio settings.", input: empty, example: {}, run: () => required.settings.read() }),
    defineTool({ id: 'studio.settings.set', ownerOnly: true, risk: 'write', description: "Change some of the owner's Studio settings and return them all.", input: settingsPatch, example: { keepLocation: false }, run: async input => {
      await required.settings.write(input); return required.settings.read();
    } }),
  ] };
}

function shellNavigation(routes: RouteTable) {
  const paths = routes.routes.filter(route => route.kind === 'shell').map(route => route.path);
  return defineTool({ id: 'studio.shell.navigate', ownerOnly: true, risk: 'read', description: 'Resolve a Studio shell page for local navigation.',
    input: z.strictObject({ route: z.enum(paths) }), example: { route: '/settings' }, run: input => input });
}

export const localAccessGuidance = [
  '## Local access',
  'Both modes bind to loopback and reject requests from other web origins. Open mode trusts apps on this machine and needs no credential.',
  'Locked mode also requires a Studio shell cookie or, for external MCP clients, the current launch token. Choose it when other local apps should need a credential.',
  'Use Settings → Local access or settings.local_access.set to switch modes. Locking is immediate. The owner must approve reopening in Studio.',
  'In locked mode the external MCP token is shown in Settings → Local access and saved in mcp.json in the Sanaa data directory.',
  'MCP returns 401 in locked mode if its bearer token is missing, invalid or from an earlier launch. Refresh the client from the current MCP configuration.',
].join('\n');

function localAccessTools({ settings, onLocalAccessLocked }: Pick<Parameters<typeof studioTools>[0], 'settings' | 'onLocalAccessLocked'>) {
  return [
    defineTool({ id: 'settings.local_access.get', risk: 'read', description: 'Read the current local access mode.', usageNotes: localAccessGuidance,
      input: empty, example: {}, run: async () => ({ localAccess: await settings.localAccess() }) }),
    defineTool({ id: 'settings.local_access.set', risk: 'write', description: 'Lock local access or request approval to reopen it.',
      approvalLabel: 'Open local access', input: localAccessSetting, example: { localAccess: 'locked' },
      review: async ({ localAccess }) => localAccess === 'open' && await settings.localAccess() === 'locked',
      async run({ localAccess }, { caller }) {
        if (localAccess !== await settings.localAccess()) {
          await settings.setLocalAccess(localAccess);
          if (localAccess === 'locked') onLocalAccessLocked?.(caller);
        }
        return { localAccess };
      } }),
  ];
}

/**
 * The tool IDs whose activity the agent may read: those it can call itself. Owner-only actions (settings, chat, module
 * installs) and tools no longer installed stay in the owner's own history but never reach the agent.
 */
function visibleTools(registry: ReadonlyMap<string, Tool>) {
  return [...registry.values()].filter(agentVisible).map(tool => tool.id);
}
