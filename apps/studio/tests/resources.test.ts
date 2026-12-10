import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MemorySnapshot } from '@sanaa/contracts';
import { approximateMetric, formatCpu, formatMemory } from '../src/shared/resource-values.js';
import { ResourcesDialog, ResourcesTrigger } from '../src/shell/ResourcesChip.js';

const noAction = () => undefined;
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

function chip(memory?: MemorySnapshot) {
  return renderToStaticMarkup(createElement(ResourcesTrigger, { memory, open: false, onOpen: noAction }));
}
test('resource chip is an accessible agent-openable button in normal, warning and unavailable states', () => {
  assert.match(chip(normal), /<button type="button".*data-agent-element="resources-chip".*aria-label="[^"]*~0\.4 GB approx\.[^"]*".*aria-haspopup="dialog"/);
  assert.match(chip(normal), /data-warning="false"/);
  assert.doesNotMatch(chip({ ...normal, metric: 'private-working-set' }), /approx\./);
  assert.match(chip(warning), /data-warning="true".*aria-label="[^"]*~2\.0 GB[^"]*High memory use[^"]*Sustained high CPU use/);
  assert.match(chip({ ...normal, rows: warning.rows }), /data-warning="true"/);
  assert.match(chip(), /data-warning="false".*aria-label="[^"]*Memory unavailable/);
});

function dialog(memory?: MemorySnapshot) {
  return renderToStaticMarkup(createElement(ResourcesDialog, { memory, open: true, onClose: noAction, onMemory: noAction }));
}
test('resources dialog shows totals before indented rows, warnings, unavailable readings and a Memory link', () => {
  const html = dialog(normal);
  assert.match(html, /<dialog[^>]*aria-labelledby=/);
  assert.match(html, /<h2[^>]*>Resources<\/h2>/);
  assert.match(html, /Total:.*~0\.4 GB.*CPU 5% of one core/);
  assert.match(html, /resource-total.*Sanaa Studio.*resource-process.*Main process.*123/);
  assert.match(html, /CPU uses one core as 100%\./);
  assert.match(html, /href="\/memory">Open Memory page/);
  assert.match(dialog(warning), /resource-process.*Video tools.*High memory use.*Sustained high CPU use/);
  assert.match(dialog(), /Total:.*Memory unavailable.*CPU unavailable/);
});
