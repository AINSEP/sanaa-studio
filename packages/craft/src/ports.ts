import type { CraftEngineStatus } from '@sanaa/contracts';

export type CraftStep<Command extends string = string> = { command: Command; params: Readonly<Record<string, unknown>> };
/** Only host-resolved files cross the engine port. An adapter stages its own copy. */
export type CraftSource = { path: string; mime: string };
export type CraftRun<Format extends string = string, Command extends string = string> = {
  source: CraftSource; output: string; steps: readonly CraftStep<Command>[]; format: Format;
  signal: AbortSignal; progress(value: number): void;
};

/** The common engine lifecycle and headless entry point, independent of an engine's formats and result metadata. */
export type CraftEngine<Request extends CraftRun = CraftRun, Result = unknown> = {
  presence(): { ok: true } | { ok: false; message: string };
  status(signal: AbortSignal): Promise<CraftEngineStatus>;
  runAny(request: Request): Promise<Result>;
};
