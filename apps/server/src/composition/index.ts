import { bindProductUsage } from '../product-usage.js';
import { openPlugins } from '../extensions/plugins/index.js';
import { connectorSettings } from '../adapters/sql/connector-settings.js';
import { generatedMedia, type MediaResults } from '../generated-media/index.js';
import { bindJobRuns } from '../adapters/jini/job-records.js';
import type { LocalTrace } from '@sanaa/trace-sqlite';
import { observabilityTools } from '../adapters/jini/observability.js';
import { desktopUpdateTools, type DesktopUpdateCall } from '../desktop-update-tools.js';
import type { LiveEditors } from '@sanaa/contracts';
import { projectLibrary } from './bridges/project-library.js';
import { mediaReferences } from './bridges/media-references.js';
import { bindMediaCache } from '@sanaa/media-library';
import { createMediaCache } from '../adapters/media/cache.js';
import type { EngineLauncher } from '../adapters/craft/engine.js';
import { projectRender } from './bridges/project-render.js';
import type { FontCatalog } from '@sanaa/fonts';
import type { ChatProvider } from '@sanaa/chat';
import { Refusal, type ModuleDefinition, type ModuleInstaller, type ProviderStatus, type SqlPort } from '@sanaa/contracts';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { totalmem } from 'node:os';
import { listProcessUsage, sampleProcessPrivateMemory } from '@jini-ai/platform/process';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { bindCommands, commandHttp } from '../adapters/jini/command-surface.js';
import { libraryMedia } from './slices/media-library.js';
import { createInstaller } from '../adapters/media/installer.js';
import { createEngineInstaller } from '../adapters/engines/installer.js';
import { createVoice, localSpeech } from '../adapters/voice/local.js';
import { prepareCaptionMix } from '../adapters/media/caption-mix.js';
import { createNativeMedia } from '../adapters/media/engine.js';
import { activityMigration, createActivity } from '../adapters/sql/activity.js';
import { createModuleStore, modulesMigration } from '../adapters/sql/modules.js';
import { createSettingsStore, settingsMigration } from '../adapters/sql/settings.js';
import { openDatabase, startHistoryMaintenance } from '../adapters/sql/database.js';
import { createApprovals } from '../approvals.js';
import { withCliCards } from './bridges/cli-approvals.js';
import { createErrors } from '../errors.js';
import { closeInOrder } from '../lifecycle.js';
import { createMemoryReader } from '../memory.js';
import { createModules } from '../modules.js';
import { createModuleEngines } from '../module-engines.js';
import { createStudioState, navigate, studioTools } from '../studio-tools.js';
import { createCallQueue, createDispatcher } from '../tool-operations.js';
import { createRouteRegistry } from '../route-registry.js';
import { createToolSurface } from '../wiring.js';
import { canvasLibrary } from './bridges/canvas-library.js';
import { createDefaultTextOutline } from '@sanaa/font-engines';
import { brandCanvas } from './bridges/brand-kit-canvas.js';
import { libraryVideo } from './bridges/library-video.js';
import { mountMediaPlugin } from './media-plugin.js';
import { openSecrets } from '../adapters/sql/secrets/vault.js';
import { connectorManagement, connectorRoster, connectorTools, openConnectors, type Connectors } from '../extensions/connectors/index.js';
import { agentPluginTools, openAgentPlugins } from '../extensions/agent-plugins/index.js';
import { openSkills, skillTools } from '../extensions/skills/index.js';
import { secretEntry, secretTools } from '../extensions/secrets/index.js';
import { slices } from './manifest.js';
import { productionModules, productionPdfEngine } from './modules.js';
import { createEditorLive } from '../adapters/editor-live/index.js';
import type { FolderPicker } from '../adapters/jini/folder-picker.js';
import { createChatRuntime, type ChatMedia } from './chat-runtime.js';
import { moduleServices } from './bridges/module-services.js';

export const migrations = [
  ...Object.values(slices).flatMap(slice => slice.migrations), activityMigration, modulesMigration, settingsMigration,
].sort((a, b) => a.id.localeCompare(b.id));

/** A fixed catalog, or one built once the host has the services its modules need. */
type ModuleSource = readonly ModuleDefinition[] | ((editors: LiveEditors) => Promise<readonly ModuleDefinition[]>);

/**
 * `modules` is the module catalog; it defaults to the production catalog. Tests and development pass the fixture here.
 * `engineInstaller` downloads module engines into `root`; tests pass one that serves small local archives.
 */
type ComposeOptions = { nativePictures?: string; mediaResults?: MediaResults; connectorExchange?: Parameters<typeof connectorManagement>[2]; connectors?: Connectors; desktopUpdates?: DesktopUpdateCall; root: string; path: string; parentPid: number; pid: number; windows: boolean; mediaPlugin?: string; bundledSkillsRoot?: string; agent?: ChatProvider; pdfLaunch?: EngineLauncher;
  fontCatalog?: FontCatalog; textFonts?: string; folderPicker?: FolderPicker; voiceSource?: string; modules?: ModuleSource; engineInstaller?: ModuleInstaller; observability?: ObservabilityPort; trace?: LocalTrace; agentSelfApproval?: boolean; onLocalAccessLocked?: Parameters<typeof studioTools>[0]['onLocalAccessLocked'] };

export async function compose(required: ComposeOptions) {
  const { root } = required;
  const errors = createErrors({ observability: required.observability });
  const clock = () => Date.now();
  await mkdir(root, { mode: 0o700, recursive: true });
  const db = await openDatabase({ path: join(root, 'studio.sqlite'), migrations, observability: errors.observability });
  const rollback: Rollback = [() => { db.close(); }];
  try { return await mountHost({ required, db, errors, clock }, rollback); }
  catch (error) {
    await closeInOrder(rollback.reverse()).catch(() => undefined);
    throw error;
  }
}

type HostInput = { required: ComposeOptions; db: Awaited<ReturnType<typeof openDatabase>>; errors: ReturnType<typeof createErrors>; clock(): number };
type Rollback = (() => void | Promise<void>)[];

async function mountHost(input: HostInput, rollback: Rollback) {
  const { required, db, errors, clock } = input;
  const { root } = required;
  const [activity, settings] = [createActivity({ sql: db.port, now: clock }), createSettingsStore({ sql: db.port, now: clock })] as const;
  const approvals = createApprovals(clock, { agentSelfApproval: required.agentSelfApproval });
  const { chat, chatRuntime, stopMaintenance, attachMedia, generated } = await mountAssistant(input, { settings, approvals }, rollback);
  const installer = createInstaller({ root, path: required.path, windows: required.windows });
  const locations = { root, windows: required.windows, mediaPath: required.path };
  let pdf: ReturnType<typeof productionPdfEngine> | undefined;
  const pdfEngine = () => pdf ??= productionPdfEngine(locations);
  const { files, filing } = await libraryMedia({ root, windows: required.windows, installer, pdfLaunch: required.pdfLaunch ?? pdfEngine().launch });
  rollback.push(() => files.close());
  const temporary = join(root, 'work');
  const queue = createCallQueue();
  const { library, fonts, canvas, brands, media, video, cache, prepareAudio } = await mountMedia(input, { files, installer, temporary, serialize: queue.serialize });
  attachMedia({ files, library });
  rollback.push(() => video.service.close());
  const memory = memoryReader({ ...required, now: clock });
  const editorLive = mountEditorLive(errors, () => ({ routes, state }));
  const catalog = typeof required.modules === 'function' ? await required.modules(editorLive.editors)
    : required.modules ?? productionModules({ ...locations, editors: editorLive.editors }, pdfEngine());
  const editors = { root, sites: catalog.flatMap(definition => definition.editor ? [definition.editor] : []) };
  const usage = bindProductUsage(required.trace?.productAnalytics, catalog);
  const jobRuns = bindJobRuns(required.trace?.signals);
  const { tools, routes, state, modules } = mountModules({ installed: usage.installed, catalog, sql: db.port, clock, errors, approvals, serialize: queue.serialize,
    jobRuns, installer: required.engineInstaller ?? createEngineInstaller({ root }), studio: { memory, activity, approvals, settings, onLocalAccessLocked: required.onLocalAccessLocked }, services: moduleServices({ work: temporary, library, files, errors, settings, clock, filing, jobRuns }) });
  rollback.push(() => modules.close());
  const { plugin, secrets, entry, connectors, plugins, packages, roster } = await mountExtensions(input, rollback);
  const voice = createVoice(localSpeech(root, required.voiceSource));
  const project = slices.project.mount(db.port, { clock, media: projectLibrary(library.service), render: projectRender(video, media.preflight),
    captionGeneration: { start: video.service.startCaption, prepareAudio, status: voice.captionStatus, transcribe: voice.transcribeCaption } });
  tools.attach([library, generated.bind({ files, library }), bindMediaCache(cache), canvas, video, plugin, agentPluginTools(packages), roster, plugins, skillTools(openSkills(root)), secretTools(secrets, entry), connectorTools(connectors), chat, fonts, brands, project, mediaReferences({ canvas: canvas.service, project: project.service }), modules.contributor]);
  if (required.trace) tools.attach([observabilityTools(required.trace)]);
  if (required.desktopUpdates) tools.attach([{ tools: desktopUpdateTools(required.desktopUpdates) }]);
  await modules.start();
  const registry = tools.tools;
  const dispatcher = createDispatcher({ registry, errors, approvals, activations: modules.activations, audit(entry) {
    usage.activity(entry);
    return activity.append(entry);
  } }, queue);
  const commands = bindCommands({ tools, dispatcher, approvals });
  usage.started();
  return {
    usage, commands, tools, routes, settings, secrets: { store: secrets, entry }, mcp: commandHttp(commands), dispatcher, approvals, voice,
    chat: chat.service, chatRoutes: chatRuntime.routes(chat.service), library: library.service, proxies: cache.proxies, files, registry, errors, editors, editorLive, navigation: () => state.nav, modules,
    close: () => closeInOrder([
      plugins.close, entry.stop, () => chat.service.close(), stopMaintenance, () => chatRuntime.close(), () => modules.close(dispatcher.idle), () => video.service.close(), () => files.close(), secrets.close, () => { db.close(); },
    ]),
  };
}

async function mountExtensions({ required, db }: HostInput, rollback: Rollback) {
  const { root } = required;
  const plugin = await mountMediaPlugin(required.mediaPlugin, required.bundledSkillsRoot);
  const secrets = await openSecrets(root);
  const entry = secretEntry(secrets);
  rollback.push(secrets.close, entry.stop);
  const connectors = required.connectors ?? openConnectors(secrets.connectorCredential);
  const plugins = await openPlugins(root);
  rollback.push(plugins.close);
  const packages = openAgentPlugins(root);
  const roster = connectorManagement(connectorRoster(connectorSettings(db.port), packages.servers), secrets.connectorCredential, required.connectorExchange);
  return { plugin, secrets, entry, connectors, plugins, packages, roster };
}

/** The chat and its Jini parts. They mount first, and reach the Library once it is mounted. */
async function mountAssistant({ required, db, errors, clock }: HostInput,
  { settings, approvals }: { settings: ReturnType<typeof createSettingsStore>; approvals: ReturnType<typeof createApprovals> }, rollback: Rollback) {
  const { root } = required;
  const generated = generatedMedia(root, required.mediaResults, required.nativePictures);
  let library: ChatMedia | undefined;
  const chatRuntime = await createChatRuntime({ root, errors, picker: required.folderPicker, media: () => library! });
  rollback.push(() => chatRuntime.close());
  const chat = await slices.chat.mount({ db, root, provider: withCliCards(withAgentSettings(generated.wrap(required.agent ?? offline, () => library!), settings), approvals), approvals, errors, clock,
    runtime: chatRuntime, selection: { read: () => settings.chatProvider(), save: provider => settings.setChatProvider(provider) } });
  rollback.push(() => chat.service.close());
  const { historyCompaction } = await settings.read();
  const stopMaintenance = startHistoryMaintenance({ kernel: db.kernel, historyCompaction }, {
    onError: error => { errors.reporter.record({ error, operation: 'chat.history', step: 'Maintain chat history' }); },
  });
  rollback.push(stopMaintenance);
  return { chat, chatRuntime, stopMaintenance, generated, attachMedia: (value: ChatMedia) => { library = value; } };
}

async function mountMedia(input: HostInput, mediaInput: {
  files: Awaited<ReturnType<typeof libraryMedia>>['files']; installer: ReturnType<typeof createInstaller>; temporary: string;
  serialize: ReturnType<typeof createCallQueue>['serialize'];
}) {
  const { required: { root, fontCatalog, textFonts, trace }, db, errors, clock } = input;
  const { files, installer, temporary, serialize } = mediaInput;
  await rm(temporary, { force: true, recursive: true });
  await mkdir(temporary, { mode: 0o700, recursive: true });
  const library = slices['media-library'].mount({ sql: db.port, files, clock });
  const fonts = slices.fonts.mount({ sql: db.port, root, clock, fetch, catalog: fontCatalog, textFonts,
    readUpload: files.readFont, releaseUpload: files.release, serialize,
    report: error => { errors.reporter.record({ error, step: 'Clean up font files', operation: 'fonts.cleanup' }); } });
  const canvasDeps = canvasLibrary({ root: temporary, library, files, outline: fonts.service.outline,
    line: createDefaultTextOutline({ directory: textFonts }) });
  const canvas = slices.canvas.mount({ sql: db.port, ...canvasDeps, requireFont: fonts.service.requireFont });
  const brands = slices['brand-kit'].mount({ sql: db.port, canvas: brandCanvas(canvas),
    requireLogo: canvasDeps.requireImage, requireFont: fonts.service.requireFont });
  const cache = createMediaCache(join(root, 'media-cache'));
  const videoLibrary = libraryVideo({ library, files, clock });
  const media = createNativeMedia({ cache, directory: temporary, installer, library: videoLibrary });
  const prepareAudio = prepareCaptionMix({ directory: temporary, installer, library: videoLibrary });
  const video = await slices.video.mount({ sql: db.port, media, clock, recordJob: bindJobRuns(trace?.signals)('media', 'video'), report: error => {
    return errors.reporter.record({ error, step: 'Run video job', operation: 'video.job' }).errorId;
  } });
  return { library, fonts, canvas, brands, media, video, cache, prepareAudio };
}

/** The channel to open editor pages. Showing an editor opens its page; `pages` is read then, because routes mount after the editors. */
function mountEditorLive(errors: ReturnType<typeof createErrors>, pages: () => Pick<ReturnType<typeof mountModules>, 'routes' | 'state'>) {
  const editorLive = createEditorLive({ report: (error, step) => errors.reporter.record({ error, step, operation: 'editor.live' }).errorId });
  editorLive.editors.show = moduleId => {
    const { routes, state } = pages();
    const route = routes.table().workspace.find(page => page.editor?.moduleId === moduleId);
    if (route) navigate(state, route.path);
  };
  return editorLive;
}

/** Studio's own memory use: the server, its parent and their child processes. */
function memoryReader(required: { parentPid: number; pid: number; windows: boolean; now(): number }) {
  return createMemoryReader({ rootPid: required.parentPid, serverPid: required.pid, now: required.now, windows: required.windows,
    listProcesses: listProcessUsage, sampleMemory: sampleProcessPrivateMemory, totalMemory: totalmem });
}

/** The live tool surface, the route registry and the module lifecycle that changes both. */
function mountModules(required: { installed(id: string): void; catalog: readonly ModuleDefinition[]; sql: SqlPort; clock(): number; errors: ReturnType<typeof createErrors>;
  approvals: ReturnType<typeof createApprovals>; studio: Omit<Parameters<typeof studioTools>[0], 'routes' | 'state' | 'installable'>;
  services: Parameters<typeof createModules>[0]['services']; jobRuns: ReturnType<typeof bindJobRuns>; installer: ModuleInstaller; serialize: ReturnType<typeof createCallQueue>['serialize'] }) {
  const tools = createToolSurface();
  const routes = createRouteRegistry({ tools });
  const state = createStudioState();
  const engines = createModuleEngines({ installer: required.installer, clock: required.clock, recordJob: required.jobRuns('installs', 'engine'),
    report: (error, step) => required.errors.reporter.record({ error, step, operation: 'modules.engine' }).errorId });
  const modules = createModules({ installed: required.installed, catalog: required.catalog, tools, routes, approvals: required.approvals, engines, serialize: required.serialize,
    store: createModuleStore({ sql: required.sql, now: required.clock }), studio: (table, installable) => studioTools({ ...required.studio, installable, routes: table, state }),
    services: required.services,
    report: (error, step) => { required.errors.reporter.record({ error, step, operation: 'modules.lifecycle' }); } });
  return { tools, routes, state, modules };
}

/** Each turn carries the owner's saved agent preferences as they stand when the turn starts. */
function withAgentSettings(provider: ChatProvider, settings: Pick<ReturnType<typeof createSettingsStore>, 'read'>): ChatProvider {
  const agents = provider.agents?.bind(provider);
  return {
    sessionScope: provider.sessionScope,
    inventory: input => provider.inventory(input),
    // Listing models launches each CLI, so it carries the same choice.
    agents: agents && (async input => agents({ ...input, personal: (await settings.read()).personalCliTools })),
    async run(input) {
      const { personalCliTools, alwaysOn, fullCliAccess, cliCapabilities } = await settings.read();
      const access = fullCliAccess ? { fullAccess: cliCapabilities } : {};
      return provider.run({ ...input, turn: { ...input.turn, personal: personalCliTools, alwaysOn, ...access } });
    },
  };
}

const offline: ChatProvider = {
  inventory: async () => ['claude', 'codex', 'opencode', 'gemini'].map(id => ({ id: id as ProviderStatus['id'], installed: false, auth: 'unknown' })),
  async run() { throw new Refusal('unavailable', 'The local assistant is unavailable.'); },
};

