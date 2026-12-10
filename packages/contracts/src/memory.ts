import { z } from 'zod';

export const memoryRequest = z.strictObject({ panelOpen: z.boolean().optional() });
export type MemoryRequest = z.output<typeof memoryRequest>;

const memoryMetric = z.enum(['physical-footprint', 'private-working-set', 'rss-approx', 'unavailable']);
const reading = z.object({
  bytes: z.number().nullable(),
  cpuPercent: z.number().nullable(),
  highMemory: z.boolean(),
  highCpu: z.boolean(),
});
const processReading = reading.extend({
  pid: z.number(),
  ppid: z.number(),
  name: z.string(),
  role: z.string(),
  group: z.enum(['app', 'workspace']),
  rssBytes: z.number(),
  cpuSeconds: z.number(),
  metric: memoryMetric,
});
export const memorySnapshot = z.object({
  rows: z.array(processReading),
  metric: memoryMetric,
  total: reading,
  pollIntervalMs: z.number().int().positive(),
});
export type MemorySnapshot = z.output<typeof memorySnapshot>;
export type MemoryProcess = z.output<typeof processReading>;
