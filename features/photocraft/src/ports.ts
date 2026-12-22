import type { CraftEngine, CraftRun, CraftSource, CraftStep } from '@sanaa/craft/ports';
import type { EditedDocument, ExportFormat, TypedStepId } from '../contracts.js';

export type EngineStep = CraftStep<TypedStepId>;
export type AnyEngineStep = CraftStep;
export type EngineSource = CraftSource;
type Size = { width: number; height: number };

/** The PhotoCraft operations in addition to the common Craft engine lifecycle and headless entry point. */
export type PhotoEngine = CraftEngine<CraftRun<ExportFormat>, Size & { output: readonly string[] }> & {
  run(request: CraftRun<ExportFormat, TypedStepId> & { quality?: number }): Promise<Size>;
  inspect(request: { source: EngineSource; signal: AbortSignal }): Promise<Size>;
  /** Run commands on a layered PSD, keeping its layers, and render it as a PNG. No steps only reads and renders. */
  document(request: { bytes: Uint8Array; steps: readonly AnyEngineStep[]; signal: AbortSignal }): Promise<EditedDocument>;
  /** File access for the live document: a checked Library file, or one in a job's private staging folder. */
  files: { read(path: string): Promise<Uint8Array>; write(path: string, bytes: Uint8Array): Promise<void> };
};
