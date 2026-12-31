import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { startStudio } from './studio.ts';

test('Vite serves Studio icons without requesting a second stylesheet from optimized dependencies', async t => {
  const root = resolve(import.meta.dirname, '../../../studio');
  const require = createRequire(resolve(root, 'package.json'));
  const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
  const data = await mkdtemp(resolve(tmpdir(), 'studio-icons-'));
  const cleanup = [() => rm(data, { recursive: true, force: true })];
  t.after(async () => {
    for (const close of cleanup.reverse()) await close();
  });
  const studio = await startStudio(data);
  cleanup.push(() => studio.stop());
  const vite = await createServer({
    root, server: { host: '127.0.0.1', port: 0,
      proxy: { '/api': { target: studio.address, changeOrigin: true, headers: { origin: studio.address } } } },
  });
  cleanup.push(() => vite.close());
  await vite.listen();
  const browser = await chromium.launch({ executablePath: process.env.SANAA_TEST_CHROMIUM, args: ['--mute-audio'] });
  cleanup.push(() => browser.close());
  const page = await browser.newPage();
  const requests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/remixicon.css')) requests.push(request.url());
  });
  await page.goto(vite.resolvedUrls.local[0] + 'library', { timeout: 90000 });
  await page.locator('i[class^="ri-"]').first().waitFor();
  const fonts = await page.evaluate(async () => (await document.fonts.load('16px remixicon')).length);
  assert.ok(fonts > 0);
  assert.deepEqual(requests, []);
});
