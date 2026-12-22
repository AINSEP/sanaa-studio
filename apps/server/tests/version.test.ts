import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { appVersion } from '../src/version.js';

test('the server reports the version the desktop app is packaged with', async () => {
  const desktop = JSON.parse(await readFile(new URL('../../desktop/package.json', import.meta.url), 'utf8')) as { version: string };
  assert.equal(appVersion, desktop.version);
});
