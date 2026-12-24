import { studioLimits } from '@sanaa/contracts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { defineTool, empty, fallbackPath, id, localAccessSetting, memoryRequest, pageSize, settingsPatch, workspaceList, type InstallableModule, type Invocation, type LocalAccessMode, type SettingsPatch, type RouteTable, type ApprovalSubject } from '@sanaa/contracts';
import type { createApprovals } from './approvals.js';
import type { createActivity } from './adapters/sql/activity.js';
import type { SettingsStore } from './adapters/sql/settings.js';
import type { createMemoryReader } from './memory.js';

/** Workspace routes only: shell pages such as Settings or Memory are never agent-navigable. */
function workspaceRoute(routes: RouteTable) {
  const [first, ...rest] = routes.workspace.map(route => route.path);
  if (!first) throw new Error('The route registry has no workspace pages.');
  return z.enum([first, ...rest]);
}
const studioContext = (routes: RouteTable) => z.strictObject({ route: workspaceRoute(routes), selectedIds: z.array(id), visibleIds: z.array(id),
  folderId: id.nullable().optional(), documentId: id.optional(), artboardId: id.optional(), layerId: id.optional(), jobId: id.optional(), brandId: id.optional(), fontId: id.optional() });
/** The last route an agent opened. Studio polls it and follows a rising version. */
type StudioNavigation = { route: string; version: number };
type StudioContext = z.output<ReturnType<typeof studioContext>>;
/** Page context and navigation outlive the tool batch, which is rebuilt whenever module routes change. */
export type StudioState = { context: StudioContext; nav: StudioNavigation };
export function createStudioState(): StudioState {
  return { context: { route: fallbackPath, selectedIds: [], visibleIds: [] }, nav: { route: fallbackPath, version: 0 } };
}
const studioSettingsPatch = settingsPatch.extend({ localAccess: localAccessSetting.shape.localAccess.optional() });

export function studioTools(required: {
  memory: ReturnType<typeof createMemoryReader>; activity: ReturnType<typeof createActivity>; approvals: ReturnType<typeof createApprovals>;
  settings: SettingsStore; onLocalAccessLocked?(caller: Invocation['caller']): void; installable(): readonly InstallableModule[];
  routes: RouteTable; state: StudioState;
}) {
  const { state } = required;
  const route = workspaceRoute(required.routes);
  const contextInput = studioContext(required.routes);
  // A removed module page can no longer be the current context, nor the page an agent last opened. The version stays,
  // so a Studio that already followed it is not moved off the page it is on.
  if (!route.safeParse(state.context.route).success) state.context = createStudioState().context;
  if (!route.safeParse(state.nav.route).success) state.nav = { ...state.nav, route: fallbackPath };
  return { tools: [
    defineTool({ id: 'studio.ids.new', risk: 'read', description: 'Generate 1 to 256 fresh UUID v4 identifiers for new objects, jobs, or outputs.\nUse when: Creating a new item, job, or output that requires a caller-supplied UUID, or preparing stable IDs before retrying a request.\nDon\'t use when: Looking up an existing asset, document, project, or job ID — use get_page_context, library.list, canvas.document.list, or project.list instead.\nArguments: count (integer 1–256, required) specifying how many UUIDs to generate.\nReturns: Object with ids (array of count UUID strings).\nSide effects: None; pure read-only UUID generation.\nFails when: invalid_input if count is missing, not an integer, below 1, or above 20.\nExample requests: "give me three fresh IDs for new layers"; "generate a new unique ID before I create an asset".',
      usageNotes: 'Use one ID per new object, request or result. Reuse it when retrying the same operation. Look up existing IDs in Studio.',
      keywords: ['uuid', 'generate id', 'new identifier', 'fresh id', 'request id', 'unique id'], input: z.strictObject({ count: z.number().int().min(1).max(studioLimits.uuidBatch) }), example: { count: 3 },
      run: ({ count }) => ({ ids: Array.from({ length: count }, () => randomUUID()) }) }),
    defineTool({ id: 'get_page_context', risk: 'read', description: 'Read the active Studio page, current selection, visible entity IDs, and optional modules available to install.\nUse when: You need to know what the user is looking at right now in Studio, which asset/layer/document/job is selected, or which optional modules can be installed.\nDon\'t use when: Changing the active page (use studio.navigate instead) or updating the published selection state (use studio.context.set instead).\nArguments: None (pass {}).\nReturns: Object with route, selectedIds, visibleIds, optional folderId/documentId/artboardId/layerId/jobId/brandId/fontId, and installableModules (array of { id, name, description, downloadBytes, state }).\nSide effects: None; read-only inspection of current Studio state.\nFails when: invalid_input if unexpected fields are passed.\nExample requests: "what am I looking at in Studio right now?"; "which layer or photo do I have selected?".', keywords: ['current page', 'selected item', 'active view', 'what is open', 'installable modules', 'context'], input: empty, example: {}, run: () => ({ ...state.context, installableModules: required.installable() }) }),
    defineTool({ id: 'studio.context.set', audit: false, usageNotes: "Publish only actual IDs visible or selected in the current Studio view. Omit entity fields that do not apply.", risk: 'write', description: 'Publish the currently open Studio route, visible entity IDs, and selected IDs to server state.\nUse when: Studio UI needs to sync its current workspace route, active entity IDs, and selection so tools and assistants can read them.\nDon\'t use when: Reading the current page context (use get_page_context instead) or opening another Studio page (use studio.navigate instead).\nArguments: route (valid workspace route path), selectedIds (up to 20 UUIDs), visibleIds (up to 100 UUIDs), plus optional folderId (UUID or null), documentId, artboardId, layerId, jobId, brandId, fontId.\nReturns: The stored context object matching the submitted fields.\nSide effects: Overwrites in-memory Studio page context; does not navigate the UI or modify saved projects or assets.\nFails when: invalid_input if route is not an active workspace route or any ID/array limit is invalid.\nExample requests: "update Studio context with my selected photo"; "sync the current page selection to the server".', keywords: ['sync selection', 'publish context', 'current view state', 'active entity', 'page state'], input: contextInput, example: createStudioState().context, run: input => { state.context = input; return state.context; } }),
    defineTool({ id: 'studio.navigate', audit: false, risk: 'write', description: 'Open ' + workspaceList(required.routes) + ' in the Studio workspace.\nUse when: Switching the user\'s Studio window to a specific workspace page such as Media (/library, which shows the Library), Canvas, Video, Brand (Brand Kit tab), Fonts (the Brand page\'s Fonts tab), or an installed module workspace.\nDon\'t use when: Opening shell pages like Settings or Memory (use studio.shell.navigate instead) or reading the current route (use get_page_context instead).\nArguments: route (workspace route path string from the active workspace route table).\nReturns: Object with route (the target path) and version (incrementing navigation counter).\nSide effects: Updates server navigation state so the Studio UI switches to the requested workspace page; does not alter documents or assets.\nFails when: invalid_input if route is not an active workspace path.\nExample requests: "take me to the video page"; "open the media library in Studio".', keywords: ['open page', 'switch tab', 'go to workspace', 'navigate studio', 'change view'], input: z.strictObject({ route }), example: { route: fallbackPath }, run: input => {
      state.nav = { route: input.route, version: state.nav.version + 1 }; return state.nav;
    } }),
    defineTool({ id: 'diagnostics.memory.get', risk: 'read', description: 'Inspect memory and CPU usage of Studio-owned processes with a 5-second cache.\nUse when: Checking why Studio feels slow, viewing RAM or CPU use across the app, server, FFmpeg, or assistant processes, or polling the Memory tab of Settings.\nDon\'t use when: Reviewing recent tool write history (use activity.list instead) or checking disk cache sizes (use media.cache.status instead).\nArguments: panelOpen (optional boolean; when true returns a faster pollIntervalMs of 5000ms or 10000ms on Windows, otherwise 60000ms).\nReturns: Object with rows (per-process pid, ppid, name, role, group, bytes, rssBytes, cpuSeconds, cpuPercent, metric, highMemory, highCpu), metric, total ({ bytes, cpuPercent, highMemory, highCpu }), and pollIntervalMs.\nSide effects: None; read-only process sampling.\nFails when: invalid_input if unexpected fields are passed; incident if process inspection fails.\nExample requests: "how much memory is Studio using right now?"; "check CPU and RAM for running video tools".', keywords: ['ram usage', 'cpu usage', 'performance', 'resources monitor', 'process memory'], input: memoryRequest, example: {}, run: required.memory }),
    defineTool({ id: 'activity.list', risk: 'read', description: 'List recent tool write actions and whether each completed or failed.\nUse when: Reviewing an audit trail of recent changes made in Studio or checking if a recent write succeeded.\nDon\'t use when: Checking pending owner approval cards (use studio.approvals.list instead) or reading canvas/project undo stacks (use canvas.history.list or project.history.list instead).\nArguments: limit (optional integer 1–100, default 50) for maximum entries returned newest-first.\nReturns: Array of activity rows with id, occurred (epoch ms), tool, caller (owner or agent), and state. Every caller sees every entry.\nSide effects: None; read-only query of studio_activity.\nFails when: invalid_input if limit is out of range.\nExample requests: "show me what edits happened recently"; "check the recent activity log for failed actions".', keywords: ['audit log', 'recent actions', 'change history', 'activity feed', 'tool history'], input: z.strictObject({ limit: pageSize }), example: {}, run: input => required.activity.list(input.limit) }),
    defineTool({ id: 'studio.approvals.list', risk: 'read', description: 'List pending non-chat tool approvals awaiting owner review in Studio.\nUse when: Checking which write or irreversible agent actions are currently waiting for owner confirmation.\nDon\'t use when: Approving or declining a pending chat approval (use chat.approval.respond instead) or inspecting completed writes (use activity.list instead).\nArguments: None (pass {}).\nReturns: Array of pending approval objects { id, tool, label?, input, expiresAt }; agents get each card without the plain sentence Studio shows the owner.\nSide effects: Prunes expired approvals from memory; does not approve, decline, or execute any tool.\nFails when: invalid_input if unexpected fields are passed.\nExample requests: "what actions are waiting for my approval?"; "list pending confirmation requests".', keywords: ['pending approvals', 'confirmation requests', 'review queue', 'waiting actions'], input: empty, example: {}, run: (_, { caller }) => required.approvals.list(caller) }),
    shellNavigation(required.routes),
    ...localAccessTools(required),
    defineTool({ id: 'studio.settings.get', risk: 'read', description: 'Read the owner\'s Studio privacy, chat and local-access settings.\nUse when: Displaying or checking current keepLocation, stripMetadata, personalCliTools (Use personal settings), fullCliAccess (Full CLI access), cliCapabilities, alwaysOn, stopOnExit and localAccess preferences in Studio.\nDon\'t use when: Reading only the local access mode from an agent context (use settings.local_access.get instead) or changing settings (use studio.settings.set instead).\nArguments: None (pass {}).\nReturns: Object with keepLocation (boolean), stripMetadata (boolean), personalCliTools (boolean), fullCliAccess (boolean, chats use the CLI\'s own tools), cliCapabilities (booleans shell, fileWrite, web, subagents, workflows and loginEnvironment), alwaysOn (boolean, keep supported agents available between messages), stopOnExit (boolean, stop the current reply on closing the narrow assistant overlay) and localAccess ("open" or "locked").\nSide effects: None; read-only settings lookup.\nFails when: invalid_input if unexpected fields are passed.\nExample requests: "show my Studio privacy settings"; "check whether location metadata is stripped from exports".', keywords: ['privacy settings', 'preferences', 'metadata settings', 'location metadata', 'full CLI access', 'agent permissions', 'terminal access'], input: empty, example: {}, run: () => required.settings.read() }),
    defineTool({ id: 'studio.settings.set', approvalSubject: openAccessSubject, risk: 'write', description: 'Update the owner\'s Studio settings (metadata privacy, chat behavior and local access) and return the full settings object.\nUse when: Turning keepLocation or stripMetadata on or off for newly filed module outputs, turning personalCliTools on or off so chats use or stop using the owner\'s own Claude and Codex MCP servers, skills, settings and memory, turning fullCliAccess or one of cliCapabilities on or off to choose which of the CLI\'s own tools chats may use, setting alwaysOn to keep supported agents available between messages or let them run one reply at a time, setting stopOnExit to stop the current reply when closing the narrow assistant overlay, or locking or reopening local access.\nDon\'t use when: Only changing local access (settings.local_access.set does the same in one field) or reading current settings without changes (use studio.settings.get instead).\nArguments: Optional keepLocation (boolean), optional stripMetadata (boolean), optional personalCliTools (boolean), optional fullCliAccess (boolean, defaults to true; false limits chats to Studio tools and, with personalCliTools, the owner\'s own setup), optional cliCapabilities (the whole object of booleans shell, fileWrite, web, subagents, workflows and loginEnvironment, all true by default; it has no effect while fullCliAccess is false), optional alwaysOn (boolean, defaults to true), optional stopOnExit (boolean, defaults to false) and optional localAccess ("open" or "locked"); unknown keys are rejected.\nReturns: Updated StudioSettings object with keepLocation, stripMetadata, personalCliTools, fullCliAccess, cliCapabilities, alwaysOn, stopOnExit and localAccess.\nSide effects: Persists the provided setting keys to SQLite and never modifies existing Library files; personalCliTools, fullCliAccess, cliCapabilities and alwaysOn changes apply from the next chat reply, after the running one; stopOnExit applies the next time the narrow assistant overlay is closed; locking local access takes effect immediately, while reopening it from locked raises an owner approval card first.\nFails when: invalid_input if unknown keys or invalid values are sent; approval_required when reopening local access from locked without owner approval.\nExample requests: "turn off keeping GPS location in exported photos"; "enable stripping private metadata from outputs"; "stop keeping chat agents on between replies".', keywords: ['change privacy', 'update settings', 'strip metadata', 'keep location', 'personal settings', 'my MCP', 'preferences', 'full CLI access', 'agent permissions', 'terminal access', 'shell access', 'subagents'], input: studioSettingsPatch, example: { keepLocation: false }, approvalLabel: 'Open local access',
      review: ({ localAccess }) => reviewLocalAccess(required.settings, localAccess),
      run: async ({ localAccess, ...patch }, { caller }) => {
        await writeStudioSettings(required, { mode: localAccess, patch, caller });
        return required.settings.read();
      } }),
  ] };
}

function shellNavigation(routes: RouteTable) {
  const paths = routes.routes.filter(route => route.kind === 'shell').map(route => route.path);
  return defineTool({ id: 'studio.shell.navigate', risk: 'read', description: 'Validate and resolve a Studio shell page path for owner local navigation.\nUse when: Navigating the owner UI to a shell route. Five sections: /plugins (Plugins), /agent-plugins (Agent Plugins), /skills (Skills), /connectors (Connectors) and /secrets (Secrets). Also /modules (Modules) and /settings. Settings is one page with tabs: /settings opens Chat runtimes and also holds Local access, Privacy and Storage; /appearance, /activity and /memory open those Settings tabs.\nDon\'t use when: Opening a workspace page such as Media, Canvas, Video, Brand or Fonts — use studio.navigate instead.\nArguments: route (shell route path string from the registered shell routes).\nReturns: Object with route echoing the validated shell path.\nSide effects: None; pure validation helper that does not mutate server navigation state.\nFails when: invalid_input if route is not a valid shell path.\nExample requests: "open the Settings page"; "show me the Connectors page"; "open the Memory tab".',
    keywords: ['open settings', 'shell page', 'navigation', 'preferences screen', 'connectors', 'plugins', 'skills', 'secrets', 'appearance', 'memory'], input: z.strictObject({ route: z.enum(paths) }), example: { route: '/settings' }, run: input => input });
}

export const localAccessGuidance = [
  '## Local access',
  'Both modes bind to loopback and reject requests from other web origins. Open mode trusts apps on this machine and needs no credential.',
  'Locked mode also requires a Studio shell cookie or, for external MCP clients, the current launch token. Choose it when other local apps should need a credential.',
  'Use Settings → Local access or settings.local_access.set to switch modes. The owner or the agent can lock immediately. Reopening raises an approval card that the owner answers in Studio.',
  'In locked mode the external MCP token is shown in Settings → Local access and saved in mcp.json in the Sanaa data directory.',
  'MCP returns 401 in locked mode if its bearer token is missing, invalid or from an earlier launch. Refresh the client from the current MCP configuration.',
].join('\n');

function localAccessTools({ settings, onLocalAccessLocked }: Pick<Parameters<typeof studioTools>[0], 'settings' | 'onLocalAccessLocked'>) {
  return [
    defineTool({ id: 'settings.local_access.get', risk: 'read', description: 'Read whether Studio local loopback access is currently open or locked.\nUse when: Checking if local apps and external MCP clients need a launch token or shell cookie to talk to Studio.\nDon\'t use when: Changing the local access mode (use settings.local_access.set instead) or reading privacy metadata settings (use studio.settings.get instead).\nArguments: None (pass {}).\nReturns: Object with localAccess ("open" or "locked").\nSide effects: None; read-only settings check.\nFails when: invalid_input if unexpected fields are passed.\nExample requests: "is local access locked right now?"; "check whether MCP needs a token to connect".', keywords: ['local access', 'security mode', 'mcp token', 'locked mode', 'open mode'], usageNotes: localAccessGuidance,
      input: empty, example: {}, run: async () => ({ localAccess: await settings.localAccess() }) }),
    defineTool({ id: 'settings.local_access.set', approvalSubject: openAccessSubject, risk: 'write', description: 'Lock local loopback access immediately or request owner approval to reopen it.\nUse when: Tightening security so local apps and MCP clients require credentials, or switching back from locked to open mode.\nDon\'t use when: Only checking the current access mode (use settings.local_access.get instead) or changing photo metadata privacy settings (use studio.settings.set instead).\nArguments: localAccess ("open" or "locked", required).\nReturns: Object with localAccess reflecting the saved mode.\nSide effects: Persists localAccess in SQLite and triggers lock callbacks when switching to locked; switching from locked to open requires owner approval first.\nFails when: invalid_input if localAccess is not "open" or "locked"; approval_required when reopening from locked without owner approval.\nExample requests: "lock local access to Studio"; "reopen local access so local apps can connect".', keywords: ['lock studio', 'unlock local access', 'security mode', 'require token', 'reopen access'],
      approvalLabel: 'Open local access', input: localAccessSetting, example: { localAccess: 'locked' },
      review: ({ localAccess }) => reviewLocalAccess(settings, localAccess),
      async run({ localAccess }, { caller }) {
        await writeStudioSettings({ settings, onLocalAccessLocked }, { mode: localAccess, patch: {}, caller });
        return { localAccess };
      } }),
  ];
}

/** Both settings tools ask only when a call reopens local access. Any other setting in the same call stays unstated. */
function openAccessSubject(): ApprovalSubject {
  return { sentence: 'Let apps on this computer reach Studio without a token?', values: {}, covers: ['localAccess'] };
}

async function reviewLocalAccess(settings: SettingsStore, mode: LocalAccessMode | undefined) {
  if (mode === undefined) return false;
  const current = await settings.localAccess();
  return mode === 'open' && current === 'locked';
}

async function writeStudioSettings(required: Pick<Parameters<typeof studioTools>[0], 'settings' | 'onLocalAccessLocked'>,
  { mode, patch, caller }: { mode?: LocalAccessMode; patch: SettingsPatch; caller: Invocation['caller'] }) {
  if (mode === undefined) return required.settings.write(patch);
  const current = await required.settings.localAccess();
  await required.settings.write(patch, mode === current ? undefined : mode);
  if (mode === 'locked' && mode !== current) required.onLocalAccessLocked?.(caller);
}
