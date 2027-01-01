import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { startStudio } from './studio.ts';

test('editing a brand while Save is pending keeps the newer draft for the next save', async t => {
  const data = await mkdtemp(resolve(tmpdir(), 'brand-draft-'));
  const studio = await startStudio(data);
  const browser = await chromium.launch({ executablePath: process.env.SANAA_TEST_CHROMIUM, args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close();
    await studio.stop();
    await rm(data, { recursive: true, force: true });
  });
  const id = crypto.randomUUID();
  const kit = await studio.call('brand.create', { id, name: 'Notes', logos: [], palette: [], fonts: [], voice: '' });
  const page = await browser.newPage();
  await page.goto(studio.address + '/brand');
  const voice = page.getByRole('textbox', { name: 'Voice and tone' });
  const save = page.getByRole('button', { name: 'Save brand kit' });
  await voice.fill('First version');
  const pending = page.waitForRequest(request => request.url().endsWith('/api/tools/call')
    && request.postDataJSON().id === 'brand.update');
  const release = Promise.withResolvers();
  await page.route('**/api/tools/call', async route => {
    if (route.request().postDataJSON().id === 'brand.update') await release.promise;
    await route.continue();
  });
  await save.click();
  await pending;
  await voice.fill('Second version');
  const refreshed = page.waitForResponse(async response => {
    if (!response.url().endsWith('/api/tools/call') || response.request().postDataJSON().id !== 'brand.get') return false;
    return (await response.json()).value?.revision > kit.revision;
  });
  release.resolve();
  await refreshed;
  await page.waitForFunction(() => document.querySelector('[data-agent-element="brand-voice"]')?.defaultValue === 'First version');
  assert.equal(await voice.inputValue(), 'Second version');
  const updated = page.waitForResponse(response => response.url().endsWith('/api/tools/call')
    && response.request().postDataJSON().id === 'brand.update');
  await save.click();
  await updated;
  await page.reload();
  assert.equal(await voice.inputValue(), 'Second version');
});
