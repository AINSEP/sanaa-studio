import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { fill } from './shell-sweep-fixture.mjs';
import { startStudio } from './studio.ts';

test('clearing the Library search restores the unfiltered list without submitting again', async t => {
  const data = await mkdtemp(resolve(tmpdir(), 'library-search-'));
  const studio = await startStudio(data);
  const browser = await chromium.launch({ executablePath: process.env.SANAA_TEST_CHROMIUM, args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close();
    await studio.stop();
    await rm(data, { recursive: true, force: true });
  });
  await fill(studio, data);
  const page = await browser.newPage();
  await page.goto(studio.address + '/library');
  const media = page.getByRole('button', { name: /^sample\.png/ });
  await media.waitFor();
  const search = page.getByRole('searchbox', { name: 'Search by name' });
  await search.fill('absent');
  await search.press('Enter');
  await page.getByRole('heading', { name: 'No matching media' }).waitFor();
  await search.press('Control+a');
  await search.press('Backspace');
  assert.equal(await search.inputValue(), '');
  await media.waitFor();
});
