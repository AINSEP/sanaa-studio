import type { Asset, Clock, FFmpegStatus, Job, JobRequest, ModuleJobFailure, Probe, Records, SilenceResult } from '@sanaa/contracts';

export type EngineInput = { jobId: string; signal: AbortSignal; progress(value: number): void };
export interface MediaEngine {
  status(): Promise<FFmpegStatus>;
  install(signal?: AbortSignal): Promise<FFmpegStatus>;
  setOpenH264(enabled: boolean): Promise<FFmpegStatus>;
  silence(assetId: string, signal?: AbortSignal): Promise<SilenceResult>;
  run(request: JobRequest, input: EngineInput, options?: { committing(): void }): Promise<NonNullable<Job['result']>>;
}
export type VideoDeps = {
  jobs: Records<Job>; media: MediaEngine; clock: Clock;
  report(error: unknown): string;
  failedJob?(input: ModuleJobFailure): void;
};
export type VideoSource = { id: string; path: string; probe: Probe; mime?: Asset['mime'] };
