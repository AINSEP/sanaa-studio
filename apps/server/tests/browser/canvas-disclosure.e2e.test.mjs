import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { startStudio } from './studio.ts';

test('Escape closes New canvas, restores focus and leaves the draft and chat intact', async t => {
  const data = await mkdtemp(resolve(tmpdir(), 'canvas-disclosure-'));
  const studio = await startStudio(data);
  const browser = await chromium.launch({ executablePath: process.env.SANAA_TEST_CHROMIUM, args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close();
    await studio.stop();
    await rm(data, { recursive: true, force: true });
  });
  await studio.call('canvas.document.create', {
    id: crypto.randomUUID(), name: 'Notes', pageId: crypto.randomUUID(), artboardId: crypto.randomUUID(), preset: 'story',
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(studio.address + '/canvas');
  const chat = page.getByRole('complementary', { name: 'Assistant' });
  await chat.waitFor();
  await page.getByRole('combobox', { name: 'Artboard', exact: true }).waitFor();
  const summary = page.locator('summary').filter({ hasText: 'New canvas' });
  await summary.click();
  const name = page.getByRole('textbox', { name: 'Canvas name' });
  await name.fill('Story');
  await name.press('Escape');
  assert.equal(await name.isVisible(), false);
  assert.equal(await summary.evaluate(element => element === document.activeElement), true);
  assert.equal(await chat.isVisible(), true);
  await summary.press('Enter');
  assert.equal(await name.inputValue(), 'Story');
});
