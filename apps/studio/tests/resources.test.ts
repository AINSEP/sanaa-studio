import assert from 'node:assert/strict';
import test from 'node:test';
import type { MemorySnapshot } from '@sanaa/contracts';
import { approximateMetric, formatCpu, formatMemory, resourceWarning } from '../src/shared/resource-values.js';

const normal: MemorySnapshot = {
  metric: 'rss-approx', pollIntervalMs: 5000,
  total: { bytes: 418_000_000, cpuPercent: 4.9, highMemory: false, highCpu: false },
  rows: [{
    name: 'studio', role: 'Main process', group: 'app', pid: 123, ppid: 1, rssBytes: 418_000_000, cpuSeconds: 3,
    bytes: 418_000_000, cpuPercent: 4.9, highMemory: false, highCpu: false, metric: 'rss-approx',
  }],
};
const warning: MemorySnapshot = {
  ...normal, total: { bytes: 2_000_000_000, cpuPercent: 80, highMemory: true, highCpu: true },
  rows: normal.rows.map(row => ({
    ...row, name: 'ffmpeg', role: 'Video tools', bytes: 2_000_000_000, highMemory: true, highCpu: true,
  })),
};

test('formats decimal memory, rounds CPU and distinguishes missing from zero and RSS from private metrics', () => {
  assert.equal(formatMemory(null), 'Memory unavailable');
  assert.equal(formatMemory(0), '~0 MB');
  assert.equal(formatMemory(19_500_000), '~20 MB');
  assert.equal(formatMemory(99_999_999), '~100 MB');
  assert.equal(formatMemory(100_000_000), '~0.1 GB');
  assert.equal(formatMemory(418_000_000), '~0.4 GB');
  assert.equal(formatCpu(null), 'CPU unavailable');
  assert.equal(formatCpu(0), '0%');
  assert.equal(formatCpu(103.5), '104%');
  assert.equal(approximateMetric('rss-approx'), true);
  assert.equal(approximateMetric('physical-footprint'), false);
  assert.equal(approximateMetric('private-working-set'), false);
});

test('the Settings mark warns about high memory in total or in one process, and sustained total CPU', () => {
  assert.equal(resourceWarning(undefined), false);
  assert.equal(resourceWarning(normal), false);
  assert.equal(resourceWarning(warning), true);
  assert.equal(resourceWarning({ ...normal, rows: warning.rows }), true);
  assert.equal(resourceWarning({ ...normal, total: { ...normal.total, highCpu: true } }), true);
});
