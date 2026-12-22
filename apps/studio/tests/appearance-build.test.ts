import assert from 'node:assert/strict';
import test from 'node:test';
import { studioAppearance } from '../appearance-build.js';

test('the dev server serves every appearance file that the build emits', async () => {
  const emitted: string[] = [];
  const served: string[] = [];
  const plugin = studioAppearance() as unknown as {
    generateBundle: () => Promise<void>;
    configureServer: (server: { middlewares: { use: (path: string) => void } }) => void;
  };
  await plugin.generateBundle.call({ emitFile: (file: { fileName: string }) => { emitted.push('/' + file.fileName); } });
  plugin.configureServer({ middlewares: { use: path => { served.push(path); } } });
  assert.deepEqual(served, emitted);
  assert.ok(served.includes('/assets/theme-template.css'));
  assert.ok(served.includes('/assets/theme-template.json'));
});
