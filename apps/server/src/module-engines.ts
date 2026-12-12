import { unavailablePlatform } from './adapters/craft/release.js';
import { randomUUID } from 'node:crypto';
import { Refusal, type EngineJob, type ModuleEngine, type ModuleEngineDeclaration, type ModuleInstaller } from '@sanaa/contracts';

type Running = { jobId: string; controller: AbortController; done: Promise<void> };
type Required = { installer: ModuleInstaller; clock(): number; report(error: unknown, step: string): string };

const keepFinished = 16;
const finished: readonly EngineJob['state'][] = ['succeeded', 'failed', 'cancelled'];

/**
 * Engine downloads for the Modules tab. Each is a job that runs outside the dispatcher's write lane and reports its
 * phase and bytes; `modules.engine.job.get` reads it and Studio follows it through the job event stream. Only one
 * download or removal runs per module at a time: starting again while one runs returns the running job, and removal
 * refuses until it ends. A download that is still stopping after a cancel refuses a new start until it has cleaned
 * up. Jobs live in memory; a restart sweeps whatever a stopped download left behind.
 */
export function createModuleEngines(required: Required) {
  const state: State = { required, ...jobStore(required.clock), running: new Map(), latest: new Map(), removing: new Map(), closed: false };
  const { running, removing } = state;
  return {
    get: state.get,
    /** Whether a download or removal for this module is in progress. */
    busy: (moduleId: string) => running.has(moduleId) || removing.has(moduleId),
    /** The engine as the Modules tab shows it. `added` means the owner added the module, so a missing engine needs reinstalling. */
    describe: (moduleId: string, declaration: ModuleEngineDeclaration, added: boolean) => describe(state, { moduleId, declaration, added }),
    /** Start downloading a module's engine, or return the download already running for it. */
    start: (moduleId: string, declaration: ModuleEngineDeclaration) => start(state, moduleId, declaration),
    /** Ask a running download to stop. The job turns `cancelled` once its files are cleaned up. */
    cancel(jobId: string): EngineJob {
      const job = state.get(jobId);
      const current = running.get(job.moduleId);
      if (current?.jobId === jobId) current.controller.abort(new Refusal('unavailable', 'The download was cancelled.'));
      return state.get(jobId);
    },
    /** Delete a module's downloaded engine. Refuses while its download runs; an engine set by path is left alone. */
    async remove(moduleId: string, declaration: ModuleEngineDeclaration) {
      if (declaration.custom) return;
      refuseBusy(state, moduleId);
      const removal = required.installer.remove(declaration.artifact).finally(() => { removing.delete(moduleId); });
      removing.set(moduleId, removal);
      await removal;
    },
    sweep: () => required.installer.sweep(),
    /** Refuse new downloads, stop every running one and wait for each download and removal to finish. */
    async close() {
      state.closed = true;
      const active = [...running.values()];
      for (const entry of active) entry.controller.abort(new Refusal('unavailable', 'Studio is closing.'));
      await Promise.all([...active.map(entry => entry.done), ...[...removing.values()].map(removal => removal.catch(() => undefined))]);
    },
  };
}
export type ModuleEngines = ReturnType<typeof createModuleEngines>;

type State = ReturnType<typeof jobStore> & {
  required: Required; running: Map<string, Running>; latest: Map<string, string>; removing: Map<string, Promise<void>>; closed: boolean;
};

function refuseBusy({ running, removing }: State, moduleId: string) {
  if (running.has(moduleId)) throw new Refusal('busy', 'This engine is still downloading. Cancel the download first.');
  if (removing.has(moduleId)) throw new Refusal('busy', 'This engine is being removed. Try again in a moment.');
}

function describe(state: State, input: { moduleId: string; declaration: ModuleEngineDeclaration; added: boolean }): ModuleEngine {
  const { declaration, moduleId } = input;
  const { installer } = state.required;
  const build = installer.build(declaration.artifact);
  const jobId = state.latest.get(moduleId);
  const job = jobId === undefined ? undefined : state.jobs.get(jobId);
  const status = engineState({ declaration, supported: installer.supports(declaration.artifact), build: Boolean(build), running: state.running.has(moduleId), present: () => installer.present(declaration.artifact), added: input.added });
  return {
    state: status,
    ...status === 'unavailable_platform' ? { reason: unavailablePlatform } : {},
    ...declaration.artifact.notices?.length ? { notices: declaration.artifact.notices } : {},
    version: declaration.artifact.version, ...build ? { sizeBytes: build.size, unpackedBytes: build.unpackedSize } : {}, ...job ? { job } : {},
  };
}

function start(state: State, moduleId: string, declaration: ModuleEngineDeclaration): EngineJob {
  if (state.closed) throw new Refusal('unavailable', 'Studio is closing.');
  const current = state.running.get(moduleId);
  if (current?.controller.signal.aborted) throw new Refusal('busy', 'The previous download is still stopping. Try again in a moment.');
  if (current) return state.get(current.jobId);
  refuseBusy(state, moduleId);
  if (!state.required.installer.supports(declaration.artifact)) throw new Refusal('unavailable', unavailablePlatform);
  if (declaration.custom) throw new Refusal('unavailable', 'This module uses an engine path set on this computer, so there is nothing to download.');
  const build = state.required.installer.build(declaration.artifact);
  if (!build) throw new Refusal('unavailable', unavailablePlatform);
  const job = state.set(undefined, { id: randomUUID(), moduleId, state: 'running', phase: 'downloading', bytes: 0, total: build.size, message: null, errorId: null });
  state.latest.set(moduleId, job.id);
  const controller = new AbortController();
  const done = execute({ required: state.required, set: state.set, job, signal: controller.signal, declaration })
    .finally(() => { state.running.delete(moduleId); });
  state.running.set(moduleId, { jobId: job.id, controller, done });
  return job;
}

function engineState(input: { declaration: ModuleEngineDeclaration; supported: boolean; build: boolean; running: boolean; present(): boolean; added: boolean }): ModuleEngine['state'] {
  if (!input.supported) return 'unavailable_platform';
  if (input.declaration.custom) return 'custom';
  if (!input.build) return 'unavailable_platform';
  if (input.running) return 'installing';
  if (input.present()) return 'ready';
  return input.added ? 'missing' : 'absent';
}

type Setter = (prior: EngineJob | undefined, patch: Partial<EngineJob>) => EngineJob;

/** Job records by ID; finishing a job prunes the oldest finished ones. */
function jobStore(clock: () => number) {
  const jobs = new Map<string, EngineJob>();
  const set: Setter = (prior, patch) => {
    const next = { ...prior, ...patch, updatedAt: clock() } as EngineJob;
    jobs.set(next.id, next);
    if (finished.includes(next.state)) {
      const done = [...jobs.values()].filter(job => finished.includes(job.state));
      for (const job of done.slice(0, Math.max(0, done.length - keepFinished))) jobs.delete(job.id);
    }
    return next;
  };
  const get = (id: string) => {
    const job = jobs.get(id);
    if (!job) throw new Refusal('not_found', 'This engine download was not found.');
    return job;
  };
  return { jobs, set, get };
}

type Execution = { required: Required; set: Setter; job: EngineJob; signal: AbortSignal; declaration: ModuleEngineDeclaration };

async function execute({ required, set, job: first, signal, declaration }: Execution) {
  let job = first;
  const update = (patch: Partial<EngineJob>) => { job = set(job, patch); };
  try {
    await required.installer.install({ artifact: declaration.artifact, signal, progress: value => { if (!signal.aborted) update(value); } });
    update({ state: 'succeeded', phase: 'done', message: null });
  } catch (error) {
    update(failure({ required, signal, error }));
  }
}

function failure({ required, signal, error }: { required: Required; signal: AbortSignal; error: unknown }): Partial<EngineJob> {
  if (signal.aborted) return { state: 'cancelled', message: 'The download was cancelled.' };
  if (error instanceof Refusal) return { state: 'failed', message: error.message };
  return { state: 'failed', message: 'Sanaa could not install this engine.', errorId: required.report(error, 'Install a module engine') };
}
