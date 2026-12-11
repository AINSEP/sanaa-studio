import type { CommandId, EngineStatus, ExportFormat } from '../contracts.js';

/** One engine command with parameters already checked against the allow-list schema. */
export type EngineStep = { command: CommandId; params: Readonly<Record<string, unknown>> };
/** Any engine command with its caller's parameters, already checked against Sanaa's size and hygiene limits. */
export type AnyEngineStep = { command: string; params: Readonly<Record<string, unknown>> };
/** A source image the host resolved from the Library. The engine reads it and must never write to it. */
export type EngineSource = { path: string; mime: string };

/**
 * The photo engine behind every `photo.*` tool. Sanaa chooses every path: the source is a Library file the engine
 * only reads, and the output is a new file inside private job staging. The adapter starts no shell, takes no paths
 * or flags from callers, and stops promptly when `signal` aborts. It throws a `Refusal` for problems the owner can
 * fix (an unsupported image, an engine that is not set up); anything else is recorded as an incident.
 */
export type PhotoEngine = {
  /** Whether the engine program is installed where Sanaa looks: synchronous and cheap, so Add can refuse without blocking. */
  presence(): { ok: true } | { ok: false; message: string };
  /** Whether the engine can run now, with its ID and version for provenance. Must not throw for a missing engine. */
  status(signal: AbortSignal): Promise<EngineStatus>;
  /** Apply `steps` in order and write one flattened image in `format` to `output`. `progress` takes 0 to 1 when known. */
  run(request: {
    source: EngineSource; output: string; steps: readonly EngineStep[]; format: ExportFormat; quality?: number;
    signal: AbortSignal; progress(value: number): void;
  }): Promise<{ width: number; height: number }>;
  /**
   * Like `run`, for any engine command: the adapter applies PhotoCraft's own automation guard, runs the engine inside an
   * OS sandbox confined to private job folders with no network, and stops it over a memory or disk budget (refusing as
   * `unavailable`). It refuses with `invalid_input` and PhotoCraft's message when the engine rejects a step, including
   * an ID it does not know. `output` holds each step's text result in order, with the job's own paths redacted; it is
   * untrusted data, and the module sanitizes and caps it before an agent sees it.
   */
  runAny(request: {
    source: EngineSource; output: string; steps: readonly AnyEngineStep[]; format: ExportFormat;
    signal: AbortSignal; progress(value: number): void;
  }): Promise<{ width: number; height: number; output: readonly string[] }>;
  /** Read the source image's size as `run` sees it (after any EXIF orientation) without changing it. */
  inspect(request: { source: EngineSource; signal: AbortSignal }): Promise<{ width: number; height: number }>;
};
