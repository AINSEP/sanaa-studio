import { unavailablePlatform } from './adapters/craft/release.js';
import { randomUUID } from 'node:crypto';
import { Refusal, type CraftRelease, type EngineJob, type EngineProgress, type ModuleEngine, type ModuleEngineDeclaration, type ModuleInstaller, type ModuleJobRun } from '@sanaa/contracts';

type Running = { jobId: string; controller: AbortController; done: Promise<void> };
type Required = { installer: ModuleInstaller; clock(): number; recordJob?(input: ModuleJobRun): void; report(error: unknown, step: string): string };
type Activation = (signal: AbortSignal) => Promise<void>;

const keepFinished = 16;
const finished: readonly EngineJob['state'][] = ['succeeded', 'failed', 'cancelled'];

/**
 * Engine installation jobs report phase and bytes through `modules.engine.job.get` and Studio's job event stream.
 * Each job downloads outside the dispatcher's write lane and then invokes the module activation. Only one installation
 * or removal runs per module at a time. Repeating an installation returns the job. Removal and retries after
 * cancellation are refused until cleanup finishes. Jobs live in memory, and startup sweeps unfinished downloads.
 */
export function createModuleEngines(required: Required) {
  const state: State = { required, ...jobStore(required.clock), running: new Map(), latest: new Map(), removing: new Map(), closed: false };
  const { running, removing } = state;
  return {
    get: state.get,
    /** Whether an installation or removal for this module is in progress. */
    busy: (moduleId: string) => running.has(moduleId) || removing.has(moduleId),
    /** The engine as the Modules tab shows it. `added` means the owner added the module, so a missing engine needs reinstalling. */
    describe: (moduleId: string, declaration: ModuleEngineDeclaration, added: boolean) => describe(state, { moduleId, declaration, added }),
    /** Ensure the engine exists, then run the module's activation before reporting success. */
    start: (moduleId: string, declaration: ModuleEngineDeclaration, activate?: Activation) => start(state, { moduleId, declaration, activate }),
    /** Ask a running installation to stop. The job turns `cancelled` once it has stopped and cleaned up. */
    cancel(jobId: string): EngineJob {
      const job = state.get(jobId);
      const current = running.get(job.moduleId);
      if (current?.jobId === jobId) current.controller.abort(new Refusal('unavailable', 'The installation was cancelled.'));
      return state.get(jobId);
    },
    /** Delete a module's downloaded engine. Refuses while its download runs; an engine set by path is left alone. */
    async remove(moduleId: string, declaration: ModuleEngineDeclaration) {
      const wanted = releases(declaration);
      if (!wanted.length) return;
      refuseBusy(state, moduleId);
      // Keep the module busy until every release is removed or has reported a failure.
      const removal = Promise.allSettled(wanted.map(async release => required.installer.remove(release)))
        .then(results => {
          for (const result of results) {
            if (result.status === 'rejected') throw result.reason;
          }
        }).finally(() => { removing.delete(moduleId); });
      removing.set(moduleId, removal);
      await removal;
    },
    sweep: () => required.installer.sweep(),
    /** Refuse new installations, stop running jobs, and wait for each job and removal to finish. */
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

/** What is downloaded for a module: its engine, unless the owner set their own, and the files that go with it. */
function releases({ artifact, custom, files }: ModuleEngineDeclaration): CraftRelease[] {
  return [...custom ? [] : [artifact], ...files ? [files] : []];
}

/** The sizes shown before a download: every release for this computer, or nothing when one has no build. */
function sizes(installer: ModuleInstaller, declaration: ModuleEngineDeclaration) {
  const builds = (declaration.files ? releases(declaration) : [declaration.artifact]).map(release => installer.build(release));
  if (!builds.every(build => build !== undefined)) return undefined;
  return builds.reduce((sum, build) => ({ sizeBytes: sum.sizeBytes + build.size, unpackedBytes: sum.unpackedBytes + build.unpackedSize }),
    { sizeBytes: 0, unpackedBytes: 0 });
}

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
  const status = engineState({ declaration, supported: installer.supports(declaration.artifact), build: Boolean(build), running: state.running.has(moduleId), present: () => releases(declaration).every(release => installer.present(release)), added: input.added });
  return {
    state: status,
    ...status === 'unavailable_platform' ? { reason: unavailablePlatform } : {},
    ...declaration.artifact.notices?.length ? { notices: declaration.artifact.notices } : {},
    version: declaration.artifact.version, ...sizes(installer, declaration), ...job ? { job } : {},
  };
}

function start(state: State, { moduleId, declaration, activate }: { moduleId: string; declaration: ModuleEngineDeclaration; activate?: Activation }): EngineJob {
  if (state.closed) throw new Refusal('unavailable', 'Studio is closing.');
  const current = state.running.get(moduleId);
  if (current?.controller.signal.aborted) throw new Refusal('busy', 'The previous download is still stopping. Try again in a moment.');
  if (current) return state.get(current.jobId);
  refuseBusy(state, moduleId);
  if (!state.required.installer.supports(declaration.artifact)) throw new Refusal('unavailable', unavailablePlatform);
  if (!releases(declaration).length) throw new Refusal('unavailable', 'This module uses an engine path set on this computer, so there is nothing to download.');
  const size = sizes(state.required.installer, declaration);
  if (!size) throw new Refusal('unavailable', unavailablePlatform);
  const job = state.set(undefined, { id: randomUUID(), moduleId, state: 'running', phase: 'downloading', bytes: 0, total: size.sizeBytes, message: null, errorId: null });
  state.latest.set(moduleId, job.id);
  const controller = new AbortController();
  const done = Promise.resolve().then(() => execute(state, { job, signal: controller.signal, declaration, activate }));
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

type Execution = { job: EngineJob; signal: AbortSignal; declaration: ModuleEngineDeclaration; activate?: Activation };

async function execute({ required, set, running }: State, { job: first, signal, declaration, activate }: Execution) {
  let job = first;
  const update = (patch: Partial<EngineJob>) => { job = set(job, patch); };
  const timing = { id: first.id, enqueuedAt: first.updatedAt, startedAt: first.updatedAt };
  required.recordJob?.({ ...timing, state: 'running' });
  let outcome: Partial<EngineJob>;
  let code: string | undefined;
  try {
    signal.throwIfAborted();
    await installMissing(required.installer, { wanted: releases(declaration), total: first.total, signal, update });
    signal.throwIfAborted();
    if (activate) {
      update({ phase: 'activating', bytes: first.total });
      await activate(signal);
    }
    outcome = { state: 'succeeded', phase: 'done', message: null };
  } catch (error) {
    outcome = failure({ required, signal, error, activating: job.phase === 'activating' });
    if (outcome.state === 'failed') code = error instanceof Refusal ? error.code : 'incident';
  } finally {
    running.delete(first.moduleId);
  }
  const result = set(job, outcome);
  required.recordJob?.({ ...timing, state: result.state, endedAt: result.updatedAt, code });
}

type Downloads = { wanted: CraftRelease[]; total: number; signal: AbortSignal; update(progress: EngineProgress): void };

/** Install whatever is not in place yet, reporting the releases as one download. */
async function installMissing(installer: ModuleInstaller, { wanted, total, signal, update }: Downloads) {
  let before = 0;
  for (const [index, artifact] of wanted.entries()) {
    const last = index === wanted.length - 1;
    const offset = before;
    before += installer.build(artifact)?.size ?? 0;
    if (installer.present(artifact)) continue;
    await installer.install({ artifact, signal, progress: value => {
      if (signal.aborted || (value.phase === 'done' && !last)) return;
      update({ phase: value.phase, bytes: offset + value.bytes, total });
    } });
  }
}

function failure({ required, signal, error, activating }: { required: Required; signal: AbortSignal; error: unknown; activating: boolean }): Partial<EngineJob> {
  if (signal.aborted) return { state: 'cancelled', message: activating ? 'The module installation was cancelled.' : 'The download was cancelled.' };
  if (error instanceof Refusal) {
    const errorId = !activating && error.cause instanceof Error ? required.report(error.cause, 'Install a module engine') : null;
    return { state: 'failed', message: error.message, errorId };
  }
  if (activating) return { state: 'failed', message: 'The engine is ready, but Sanaa could not enable the module.', errorId: required.report(error, 'Enable a downloaded module') };
  return { state: 'failed', message: 'Sanaa could not install this engine.', errorId: required.report(error, 'Install a module engine') };
}
