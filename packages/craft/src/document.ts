import { craftJob, id, Refusal, type Contributor, type CraftEngineStatus, type Invocation,
  type ModuleActivation, type ModuleAsset, type ModuleDefinition, type ModulePublication, type ModuleServices, type Tool } from '@sanaa/contracts';
import { z } from 'zod';
import { catalogOperations, catalogToolset, withShape, type Catalog, type CatalogTools } from './catalog.js';
import { checkSteps, type HygienePolicy } from './hygiene.js';
import { createCraftRunner, jobTools } from './job.js';
import { engineOutput } from './output.js';
import { outputName, publication, type CraftPlan } from './plan.js';

export const documentJob = craftJob.extend({
  assetId: id.nullable(), engineOutput: z.array(z.strictObject({ command: z.string(), text: z.string() })).nullable(),
});
export type DocumentJob = z.output<typeof documentJob>;
export type DocumentPlan<Input, Format extends string = string> = CraftPlan<Format, string | null> & { sourceIds?: readonly string[]; input: Input };
export type DocumentWork<Input> = { directory: string; sources: readonly ModuleAsset[]; input: Input; signal: AbortSignal };
export type DocumentEdit<Input, Format extends string = string> = Omit<DocumentWork<Input>, 'input'> & {
  plan: DocumentPlan<Input, Format>;
  progress(value: number): void;
  readLinked: ModuleServices['library']['read'];
};
/** `named`: the caller chose `name`, so it is kept even when the Library already uses it. */
type File = { path: string; key: string; extension: string; suffix?: string; name?: string; named?: boolean };
export type DocumentResult<FileType extends File = File> = { files: readonly FileType[]; texts?: readonly string[]; notices?: readonly string[] };
type Status = { status(signal: AbortSignal): Promise<CraftEngineStatus> };
const callerSteps = /\.(?:run_command|create)$/;

export type DocumentEngine<Input, Inspect, Inspection, Format extends string = string> = Status & {
  edit(work: DocumentEdit<Input, Format>): Promise<DocumentResult>;
  inspect(work: DocumentWork<Inspect>): Promise<Inspection>;
  read?(work: Omit<DocumentWork<Inspect>, 'sources'>): Promise<Inspection>;
};
type Config<Input, Inspect, Inspection, Format extends string> = {
  definition: Pick<ModuleDefinition, 'manifest' | 'engine' | 'editor'>;
  engine?: DocumentEngine<Input, Inspect, Inspection, Format>;
  catalog: Catalog;
  hygiene?: HygienePolicy;
  /** Refuses a source that does not suit the job; `index` is its place among the sources. */
  source?(source: ModuleAsset, use: SourceUse): void;
  tools(runtime: DocumentRuntime<Input, Inspect, Inspection, Format>): Contributor;
};
export type SourceUse = { index: number; operation?: string };
type Active<Input, Inspect, Inspection, Format extends string> = Config<Input, Inspect, Inspection, Format> & { engine: DocumentEngine<Input, Inspect, Inspection, Format> };
export type DocumentRuntime<Input, Inspect, Inspection, Format extends string = string> = CatalogTools & {
  queue(plan: DocumentPlan<Input, Format>, context: Invocation): Promise<DocumentJob>;
  inspect(input: { assetIds: readonly string[]; input: Inspect }, context: Invocation): Promise<Inspection>;
  read(input: Inspect, context: Invocation): Promise<Inspection>;
  jobTools(prefix?: string): readonly Tool[];
  catalogTools(options?: { hint?: string }): readonly Tool[];
  get(request: { id: string }): DocumentJob;
  cancel(request: { id: string }): DocumentJob;
  dispose(): Promise<void>;
};

/** Shared module lifecycle. Each engine supplies its tools, source rules and request-specific work. */
export function documentModule<Input, Inspect, Inspection, Format extends string>(config: Config<Input, Inspect, Inspection, Format>): ModuleDefinition {
  const { engine, definition } = config;
  const missing = () => new Refusal('unavailable', definition.manifest.label + ' is not available.');
  return {
    ...definition,
    async checkReady(signal) {
      if (!engine) throw missing();
      await requireReady(engine, signal);
    },
    contribute(activation) {
      if (!engine) throw missing();
      const runtime = documentRuntime({ ...config, engine }, activation);
      return { ...config.tools(runtime), dispose: runtime.dispose };
    },
  };
}

/** Job, inspection and catalog operations that engine tools can bind directly. */
export function documentRuntime<Input, Inspect, Inspection, Format extends string>(config: Active<Input, Inspect, Inspection, Format>, activation: ModuleActivation): DocumentRuntime<Input, Inspect, Inspection, Format> {
  const { label, toolNamespace } = config.definition.manifest;
  const runner = documentRunner(config, activation);
  const inspections = inspectionTracker(config, activation);
  const catalog = catalogOperations(config.catalog, { prefix: toolNamespace, label });
  const jobs = { get: ({ id }: { id: string }) => runner.get(id), cancel: ({ id }: { id: string }) => runner.cancel(id) };
  return {
    ...catalog,
    ...jobs,
    jobTools: (prefix = toolNamespace) => jobTools(prefix, jobs, label),
    catalogTools: options => catalogToolset({ prefix: toolNamespace, label, catalog: config.catalog, ...options }),
    inspect: inspections.run,
    read: (input, context) => inspections.run({ input }, context),
    async queue(plan, context) {
      const signal = callSignal(activation.signal, context);
      signal.throwIfAborted();
      const ids = sourceIds(plan);
      if (plan.id === plan.assetId || ids.includes(plan.id)) throw new Refusal('invalid_input', 'Choose a fresh ID for the result.');
      checkSteps(plan.steps, config.hygiene);
      const sources = await readSources(activation, ids, { check: config.source, operation: plan.operation });
      signal.throwIfAborted();
      return runner.start(plan, sources);
    },
    async dispose() { await Promise.all([runner.dispose(), inspections.dispose()]); },
  };
}

function sourceIds(plan: DocumentPlan<unknown>): readonly string[] {
  return plan.sourceIds ?? (plan.assetId ? [plan.assetId] : []);
}

type SourceCheck = { check?: (source: ModuleAsset, use: SourceUse) => void; operation?: string };

function readSources({ services }: ModuleActivation, ids: readonly string[], { check, operation }: SourceCheck): Promise<ModuleAsset[]> {
  return Promise.all(ids.map(async (id, index) => {
    const source = await services.library.read(id);
    check?.(source, { index, operation });
    return source;
  }));
}

function documentRunner<Input, Inspect, Inspection, Format extends string>(config: Active<Input, Inspect, Inspection, Format>, { signal, services }: ModuleActivation) {
  const { label } = config.definition.manifest;
  return createCraftRunner<DocumentPlan<Input, Format>, readonly ModuleAsset[], DocumentJob>({
    services, signal, clock: Date.now,
    messages: { label, missing: 'This ' + label + ' job was not found.',
      failed: label + ' could not finish this job.', report: 'Run a ' + label + ' job' },
    queued: ({ id, assetId, operation }) => ({
      id, assetId, operation, state: 'queued', progress: null, engineOutput: null,
      resultAssetIds: [], notices: [], message: null, errorId: null, updatedAt: 0,
    }),
    async edit({ plan, source, signal, staging, progress, commit }) {
      const links = new Set<string>();
      const readLinked = linkedReader(services, signal, links);
      const result = await config.engine.edit({ directory: staging.directory, sources: source, plan, signal, progress, readLinked })
        // Only run_command and create steps are the caller's own; a typed tool's commands are not ones the caller can correct.
        .catch((error: unknown) => { throw callerSteps.test(plan.operation) ? withShape(error, config.catalog) : error; });
      const engine = await requireReady(config.engine, signal);
      const sources = [...new Set([...sourceIds(plan), ...links])];
      const outputs = await publications({ plan, result, engine, name: source[0]?.name ?? label, sources });
      const texts = result.texts && engineOutput(plan.steps, result.texts);
      commit();
      const filed = await services.library.publishMany({ outputs, stripMetadata: plan.stripMetadata });
      return { ...filed, notices: [...filed.notices, ...result.notices ?? []], engineOutput: texts ?? null };
    },
  });
}

type Ready = Extract<CraftEngineStatus, { ready: true }>['engine'];

function linkedReader(services: ModuleServices, signal: AbortSignal, links: Set<string>): ModuleServices['library']['read'] {
  return async (assetId, kind) => {
    signal.throwIfAborted();
    if (links.size >= 1000 && !links.has(assetId)) throw new Refusal('invalid_input', 'Choose a project with at most 1000 linked Library assets.');
    links.add(assetId);
    return services.library.read(assetId, kind);
  };
}

async function publications({ plan, result, engine, name, sources }: {
  plan: DocumentPlan<unknown>; result: DocumentResult; engine: Ready; name: string; sources: readonly string[];
}): Promise<ModulePublication[]> {
  if (!result.files.length || result.files.length > 640) throw new Error('A Craft job must save between 1 and 640 files.');
  const keys = new Set(result.files.map(file => file.key));
  if (keys.size !== result.files.length) throw new Error('The engine returned duplicate output keys.');
  return Promise.all(result.files.map(async (file, index) => {
    const id = index === 0 ? plan.id : await mapId(plan.id, file.key);
    if (id === plan.assetId || sources.includes(id)) throw new Refusal('invalid_input', 'Choose a fresh ID for the result.');
    return publication({ plan: { ...plan, id }, sourceIds: sources, output: file.path, engine, distinct: !file.named,
      name: file.name ?? outputName({ source: name, suffix: file.suffix ?? plan.suffix, extension: file.extension, fallback: 'document' }) });
  }));
}

/** Additional files in a batch keep their IDs when the job is replayed. */
async function mapId(id: string, key: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id + '\0' + key));
  const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

type InspectRequest<Input> = { assetIds?: readonly string[]; input: Input };

function inspectionTracker<Input, Inspect, Inspection, Format extends string>(config: Active<Input, Inspect, Inspection, Format>, activation: ModuleActivation) {
  const stop = new AbortController();
  const active = new Set<Promise<Inspection>>();
  const turns = createTurns(2);
  return {
    async run(request: InspectRequest<Inspect>, context: Invocation): Promise<Inspection> {
      const signal = callSignal(AbortSignal.any([activation.signal, stop.signal]), context);
      const work = turns(signal, () => inspect({ config, activation, request, signal }));
      active.add(work);
      try { return await work; }
      finally { active.delete(work); }
    },
    async dispose() {
      stop.abort(new Refusal('unavailable', 'This module was removed. Add it again from Modules.'));
      await Promise.allSettled(active);
    },
  };
}

/** At most `size` engines inspect at once, since each is a process of its own; the rest wait in order. */
function createTurns(size: number) {
  let free = size;
  const waiting: (() => void)[] = [];
  return async <T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else await new Promise<void>((resolve, reject) => {
      // An abort that has already happened sends no event, so it is refused here rather than left in the queue.
      if (signal.aborted) return reject(signal.reason as Error);
      const start = () => { signal.removeEventListener('abort', leave); resolve(); };
      const leave = () => { waiting.splice(waiting.indexOf(start), 1); reject(signal.reason as Error); };
      waiting.push(start);
      signal.addEventListener('abort', leave, { once: true });
    });
    try { return await work(); }
    finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

async function inspect<Input, Inspect, Inspection, Format extends string>({ config, activation, request, signal }: {
  config: Active<Input, Inspect, Inspection, Format>; activation: ModuleActivation; request: InspectRequest<Inspect>; signal: AbortSignal;
}): Promise<Inspection> {
  signal.throwIfAborted();
  const sources = await readSources(activation, request.assetIds ?? [], { check: config.source });
  signal.throwIfAborted();
  const stage = await activation.services.staging();
  try {
    const work = { input: request.input, directory: stage.directory, signal };
    if (!request.assetIds && config.engine.read) return await config.engine.read(work);
    return await config.engine.inspect({ ...work, sources });
  }
  finally {
    await stage.dispose().catch(error => { activation.services.report(error, 'Remove Craft inspection staging'); });
  }
}

function callSignal(signal: AbortSignal, context: Invocation): AbortSignal {
  return context.signal ? AbortSignal.any([signal, context.signal]) : signal;
}

export async function requireReady(engine: Status, signal: AbortSignal): Promise<Ready> {
  signal.throwIfAborted();
  const status = await engine.status(signal);
  signal.throwIfAborted();
  if (!status.ready) throw new Refusal('unavailable', status.message);
  return status.engine;
}
