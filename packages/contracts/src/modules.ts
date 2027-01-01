import { z } from 'zod';
import { i18nKey, kebabId, modulesPrefix, routeDescriptor, slotContribution } from './routes.js';

/** A catalog sentence is longer than a label; it is still an English dictionary key. */
const descriptionKey = z.string().trim().min(1).max(240);
import { id, label, toolId, type Outcome, type Contributor } from './tools.js';
import type { CraftEditorSite } from './editors.js';
import { provenance, type Asset, type MediaKind, type Probe } from './media.js';

/** Host slots a module may contribute to. Activation refuses any other slot ID before it publishes anything. */
export const knownSlots = ['canvas.inspector'] as const;
export type SlotId = typeof knownSlots[number];

/**
 * A module manifest is plain JSON: no functions, schemas or imports, so a future host loader can read it without
 * running module code. Pages, slots and view keys carry the module ID. Tools carry `toolNamespace`, declared separately
 * because tool IDs take no hyphens or digits (`photo-craft` may own `photo.*`); activation refuses a namespace another
 * active module already owns.
 */
export const moduleManifest = z.object({
  id: kebabId, label: i18nKey, description: descriptionKey, version: z.string().regex(/^\d+\.\d+\.\d+$/), toolNamespace: z.string().regex(/^[a-z][a-z_]*$/).max(40),
  routes: z.array(routeDescriptor), slots: z.array(slotContribution), tools: z.array(toolId),
}).superRefine((manifest, context) => {
  for (const [path, message] of namespaceIssues(manifest)) context.addIssue({ code: 'custom', path, message });
});
type ManifestShape = { id: string; toolNamespace: string; routes: z.output<typeof routeDescriptor>[]; slots: z.output<typeof slotContribution>[]; tools: string[] };
function namespaceIssues(manifest: ManifestShape): [(string | number)[], string][] {
  const owned = (value: string) => value.startsWith(manifest.id + '.');
  return [
    ...manifest.routes.flatMap((route, index) => routeIssues(manifest.id, route).map(([field, message]): [(string | number)[], string] => [['routes', index, field], message])),
    ...manifest.slots.flatMap((slot, index): [(string | number)[], string][] => owned(slot.id) && owned(slot.viewKey) ? [] : [[['slots', index], 'Slot contributions carry the module namespace.']]),
    ...manifest.tools.flatMap((tool, index): [(string | number)[], string][] => tool.startsWith(manifest.toolNamespace + '.') ? [] : [[['tools', index], 'Module tools carry the module tool namespace.']]),
  ];
}
function routeIssues(id: string, route: z.output<typeof routeDescriptor>): [string, string][] {
  return [
    ...route.path.startsWith('/' + modulesPrefix + '/' + id + '/') ? [] : [['path', 'Module pages live under /modules/<module-id>/.'] as [string, string]],
    ...!route.viewKey || route.viewKey.startsWith(id + '.') ? [] : [['viewKey', 'View keys carry the module namespace.'] as [string, string]],
    ...!route.sidebar || route.sidebar.group === 'modules' ? [] : [['sidebar', 'Module pages appear in the Modules sidebar group.'] as [string, string]],
  ];
}
export type ModuleManifest = z.output<typeof moduleManifest>;

/** A Library image a module may read. The host checks the asset and file and chooses the path; modules never take paths from callers. */
export type ModuleImage = { assetId: string; name: string; path: string; mime: string; width: number; height: number };
/** A Library file resolved from its stored asset and checked by the host. */
export type ModuleAsset = { assetId: string; name: string; path: string; mime: Asset['mime']; kind: MediaKind; probe: Probe; provenance?: Asset['provenance'] };
/** `distinct` marks a name nobody chose: it is numbered when the Library already uses it. */
export const modulePublication = z.strictObject({ id, name: label, path: z.string().min(1), provenance, distinct: z.boolean().optional() });
export type ModulePublication = z.input<typeof modulePublication>;
/** A private, empty directory for one job. `dispose` removes it and is safe to call more than once. */
export type ModuleStaging = { directory: string; dispose(): Promise<void> };

export type ModuleJobRun = {
  id: string;
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  startedAt?: number;
  endedAt?: number;
  code?: string;
} & ({ enqueuedAt: number } | { enqueuedAt: null; endedAt: number; state: 'failed' });

/**
 * What the host lends a module activation. Every service refuses once the activation's signal aborts, so a job that
 * outlives an uninstall cannot read the Library, stage files or publish an asset.
 */
export type ModuleServices = {
  recordJob?(input: ModuleJobRun): void;
  library: {
    /** Refuses trashed assets and missing files. The optional kind narrows the read. */
    read(assetId: string, kind?: MediaKind): Promise<ModuleAsset>;
    /** File all the staged outputs in order. Privacy notices accompany the resulting IDs. */
    publishMany(input: { outputs: readonly ModulePublication[]; stripMetadata?: boolean }): Promise<{ resultAssetIds: readonly string[]; notices: readonly string[] }>;
  };
  staging(): Promise<ModuleStaging>;
  /** Record an unexpected failure for the owner and return its error reference. */
  report(error: unknown, step: string): string;
};
export type ModuleActivation = { signal: AbortSignal; services: ModuleServices };
/** Tools plus an optional `dispose`, awaited on uninstall and shutdown after the signal aborts, so running work can finish cleaning up. */
export type ModuleContribution = Contributor & { dispose?(): Promise<void> };

/** Computers an engine build may target, as `<process.platform>-<process.arch>`. */
export const enginePlatform = z.enum(['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']);
export type EnginePlatform = z.output<typeof enginePlatform>;
const plainName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/).refine(name => !name.includes('..'));
/**
 * One downloadable engine build. `size` and `sha256` pin the exact archive bytes. The archive holds one top folder, `root`,
 * whose contents are placed flat in the engine folder; `executable` is the program in it. `unpackedSize` is what the
 * files take once unpacked, for the free-space check.
 */
export const engineBuild = z.object({
  url: z.url(), sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int().positive().max(2 ** 31),
  unpackedSize: z.number().int().positive().max(2 ** 31), root: plainName, executable: z.string().max(1024).refine(path => path.split('/').every(part => plainName.safeParse(part).success)),
});
export type EngineBuild = z.output<typeof engineBuild>;
/**
 * The separately downloaded program a module runs, as plain data: no functions, so the catalog can list it without
 * running module code. Its files live in `<data folder>/engines/<id>/<version>/`. A platform without a build cannot
 * install it.
 */
export const craftSandboxPolicy = z.enum(['staging-only']);
export type CraftSandboxPolicy = z.output<typeof craftSandboxPolicy>;

export const engineArtifact = z.object({
  id: kebabId, version: z.string().regex(/^\d+\.\d+\.\d+$/), artifacts: z.partialRecord(enginePlatform, engineBuild),
  sandbox: craftSandboxPolicy.optional(),
});
export type EngineArtifact = z.output<typeof engineArtifact>;

export const engineNotice = z.object({ name: plainName, text: z.string().min(1) });
/** A pinned engine plus its supported operating systems, optional unpack budgets and distributable notices. */
export type CraftRelease = EngineArtifact & {
  /** Plain files rather than a program: nothing is made executable or run to check a version. */
  kind?: 'files';
  platforms?: readonly NodeJS.Platform[];
  /** A pinned release may already append build information after the version. */
  versionOutput?: 'build-suffix';
  limits?: { entries?: number; unpackedBytes?: number };
  notices?: readonly z.output<typeof engineNotice>[];
};
export const defaultCraftPlatforms: readonly NodeJS.Platform[] = ['darwin'];

/** Install phases, in order. */
export const enginePhase = z.enum(['downloading', 'verifying', 'unpacking', 'checking', 'activating', 'done']);
export type EnginePhase = z.output<typeof enginePhase>;
/** One engine download. `bytes` of `total` are downloaded; the later phases keep both at the full size. */
export const engineJob = z.strictObject({
  id, moduleId: kebabId, state: z.enum(['running', 'succeeded', 'failed', 'cancelled']), phase: enginePhase,
  bytes: z.number().int().min(0), total: z.number().int().min(0), message: z.string().nullable(), errorId: z.string().nullable(), updatedAt: z.number(),
});
export type EngineJob = z.output<typeof engineJob>;
/**
 * A module's engine as the Modules tab shows it. `missing` means the module was added but its engine is not there, so
 * it needs downloading again; `custom` means `SANAA_<ENGINE>_PATH`-style configuration names the program and nothing is
 * downloaded; `unavailable_platform` means this computer has no build. `job` is the latest download, if any.
 */
export const moduleEngine = z.strictObject({
  state: z.enum(['absent', 'missing', 'installing', 'ready', 'unavailable_platform', 'custom']), version: z.string(),
  sizeBytes: z.number().int().positive().optional(), unpackedBytes: z.number().int().positive().optional(), job: engineJob.optional(), reason: z.string().optional(), notices: z.array(engineNotice).readonly().optional(),
});
export type ModuleEngine = z.output<typeof moduleEngine>;
/** What a module declares about its engine. `custom` is set by composition when the owner configured their own program. */
export type ModuleEngineDeclaration = {
  artifact: CraftRelease;
  custom?: boolean;
  /** Files installed, removed and updated together with the engine, even when the owner configured their own engine. */
  files?: CraftRelease;
};
/** Progress an installer reports while it works. */
export type EngineProgress = { phase: EnginePhase; bytes: number; total: number };

/**
 * Downloads, checks and removes engine programs under `<data folder>/engines/`. The adapter owns every third-party
 * detail (the network, the archive reader). `install` must leave nothing behind when it fails or `signal` aborts, and must
 * never replace a working install with a broken one. A `Refusal` is a problem the owner can act on; any other throw is
 * an incident.
 */
export type ModuleInstaller = {
  /** Whether the release can run on this system, including a custom executable on a supported platform. */
  supports(artifact: CraftRelease): boolean;
  /** The build for this computer, if there is one. */
  build(artifact: CraftRelease): EngineBuild | undefined;
  /** Whether the program is in place: synchronous and cheap, for listings. */
  present(artifact: CraftRelease): boolean;
  install(request: { artifact: CraftRelease; signal: AbortSignal; progress(update: EngineProgress): void }): Promise<void>;
  /** Delete an installed engine's folder. Safe when it is already gone. */
  remove(artifact: CraftRelease): Promise<void>;
  /** Delete leftovers from downloads and removals that a previous run did not finish. */
  sweep(): Promise<void>;
};

/**
 * One first-party module as server composition knows it. `contribute` runs once per activation and must not block; a
 * throw (for example a `Refusal` when a required engine is missing) rejects the install before anything is recorded.
 * `engine` names the program the module needs, which the owner can download from the Modules tab.
 */
export type ModuleDefinition = {
  manifest: z.input<typeof moduleManifest>;
  engine?: ModuleEngineDeclaration;
  /** The upstream editor page this module hosts, if any. */
  editor?: CraftEditorSite;
  checkReady?(signal: AbortSignal): Promise<void>;
  contribute(activation: ModuleActivation): ModuleContribution;
};

/** The owner's Modules tab lists the catalog with each module's installed state and, when it has one, its engine. */
export const moduleListing = z.strictObject({
  id: kebabId, label: i18nKey, description: descriptionKey, version: z.string(), installed: z.boolean(), engine: moduleEngine.optional(),
});
export type ModuleListing = z.output<typeof moduleListing>;
/** Agent-facing metadata only. The owner's Modules page starts the download. */
export const installableModule = z.strictObject({
  id: kebabId, name: i18nKey, description: descriptionKey, downloadBytes: z.number().int().positive(),
  state: z.literal('install to use'),
});
export type InstallableModule = z.output<typeof installableModule>;
export const moduleRequest = z.strictObject({ id: kebabId });
export const engineJobRequest = z.strictObject({ id });

export type MonitoringError = { kind: 'unavailable' | 'disconnected'; code: string; message: string };

/**
 * The notice for a job Studio cannot check, as the props of Jini's `LoadFailureNotice`. The job has not failed, so the
 * notice sits beside its last confirmed status, and retrying only reads that status again.
 */
export function monitoringNotice(t: (key: string) => string, monitoring: MonitoringError, retry: () => unknown) {
  return {
    size: 'inline' as const, message: t('Can’t check right now. This is the last status Studio saw.'), detail: t(monitoring.message),
    onRetry: retry, retryLabel: t('Check again'), retryingLabel: t('Checking again…'),
  };
}

/** What every module view may use from the host. Views never fetch or reach Node; they call tools through `invoke`. */
export type ModuleViewHost = {
  /** Translate a key from Studio's catalog; module strings ship in Studio's own `en.json`. */
  t(key: string): string;
  /** Run a tool through the owner session. Resolves to the tool value, or `undefined` after a refusal (Studio shows the notice) or once the view unmounts. */
  invoke(id: string, input: unknown): Promise<unknown>;
  /** Run a read-only tool without refreshing Studio. Resolves to `undefined` after a refusal or once the view unmounts. */
  read: ((id: string, input: unknown) => Promise<unknown>) & {
    outcome?(id: string, input: unknown): Promise<Outcome | undefined>;
  };
  /**
   * Follow a job through Studio's job event stream. `tool` is the module's read-only `*.job.get` tool. `onUpdate`
   * receives each new job state until it is final; Studio refreshes once when it ends. Returns an unsubscribe function,
   * and the host also stops following when the view unmounts.
   */
  followJob(tool: string, job: string | { id: string; state: string }, onUpdate: (job: unknown) => void,
    onMonitoringError?: (error: MonitoringError) => void): () => void;
};

/** The selected canvas image when exactly one image layer is selected. `missing` is true when its Library asset is gone. */
export type SelectedImage = { layerId: string; assetId: string; width?: number; height?: number; mime?: string; missing: boolean };

/**
 * The narrow, read-only view of the canvas a `canvas.inspector` panel receives. It is a snapshot: panels re-render
 * when it changes and cannot mutate the document directly. `relinkSelectedImage` is not offered yet.
 */
export type CanvasInspectorContext = ModuleViewHost & {
  documentId?: string;
  selectionIds: readonly string[];
  selectedImage?: SelectedImage;
  assetUrl(id: string): string;
};
export type CanvasInspectorPanelProps = { context: CanvasInspectorContext };
export type ModulePageProps = { host: ModuleViewHost & {
  /** Read every page of matching Library assets. Returns undefined if the full list is unavailable. */
  readLibrary(kind: MediaKind): Promise<Asset[] | undefined>;
} };
