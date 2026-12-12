import type { CraftEngine, CraftRun, CraftSource, CraftStep } from '@sanaa/craft/ports';
import type { CommandId, ExportFormat } from '../contracts.js';

export type EngineStep = CraftStep<CommandId>;
export type AnyEngineStep = CraftStep;
export type EngineSource = CraftSource;
type Size = { width: number; height: number };

/** The PhotoCraft operations in addition to the common Craft engine lifecycle and headless entry point. */
export type PhotoEngine = CraftEngine<CraftRun<ExportFormat>, Size & { output: readonly string[] }> & {
  run(request: CraftRun<ExportFormat, CommandId> & { quality?: number }): Promise<Size>;
  inspect(request: { source: EngineSource; signal: AbortSignal }): Promise<Size>;
};
