import test from 'node:test';
import { craftCases } from './fixtures/craft-live-media.js';
import { probeCraft } from './fixtures/craft-live.js';

for (const entry of craftCases) {
  test(entry.engine + ' installs its pinned engine and produces a valid ' + entry.mime + ' with ' + entry.tool,
    { timeout: 600_000 }, async context => {
      await probeCraft(entry, (stage, detail) => context.diagnostic(stage + ': ' + JSON.stringify(detail)));
    });
}
