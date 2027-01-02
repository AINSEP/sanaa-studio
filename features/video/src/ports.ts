import type { Asset, Clock, FFmpegStatus, Job, JobRequest, ModuleJobRun, Probe, Records, SilenceResult } from '@sanaa/contracts';

/** `stage`: save the output with the job's success, in one transaction. What `publish` gives, if anything, is the job's result. */
export type EngineInput = { stage?(publish: () => Promise<Job['result'] | void>): void; jobId: string; signal: AbortSignal; progress(value: number): void };
export interface MediaEngine {
  status(assetId?: string): Promise<FFmpegStatus & { inputPath?: string; ffmpegPath?: string }>;
  install(signal?: AbortSignal): Promise<FFmpegStatus>;
  setOpenH264(enabled: boolean): Promise<FFmpegStatus>;
  silence(assetId: string, signal?: AbortSignal): Promise<SilenceResult>;
  run(request: JobRequest, input: EngineInput, options?: { committing(): void }): Promise<NonNullable<Job['result']>>;
}
export type VideoDeps = {
  transaction?<T>(work: () => Promise<T>): Promise<T>;
  jobs: Records<Job>; media: MediaEngine; clock: Clock;
  report(error: unknown): string;
  recordJob?(input: ModuleJobRun): void;
};
export type VideoSource = { id: string; path: string; probe: Probe; mime?: Asset['mime'] };
