import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { asset, engineJob } from '@sanaa/contracts';
import { chromium, type Browser, type Page } from 'playwright-core';

/** Studio's built server on a throwaway data folder, driven over HTTP as its owner's page does. */
export type Studio = Awaited<ReturnType<typeof startStudio>>;
const server = resolve(import.meta.dirname, '../../dist/server.mjs');
const repository = resolve(import.meta.dirname, '../../../..');

export async function startStudio(root: string, environment: Record<string, string> = {}) {
  const child = spawn(process.execPath, [server], {
    cwd: repository, env: { ...process.env, SANAA_DATA_DIR: root, SANAA_OPEN_BROWSER: '0', SANAA_PORT: '0', ...environment }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const address = await ready(child.stdout);
  const call = async (id: string, input: unknown) => {
    const response = await fetch(address + '/api/tools/call', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: address }, body: JSON.stringify({ id, input }),
    });
    const reply = await response.json() as { ok: boolean; value?: unknown };
    if (!reply.ok) throw new Error(id + ': ' + JSON.stringify(reply));
    return reply.value;
  };
  return {
    address, call,
    async importFile(path: string) {
      const name = basename(path);
      const staged = await fetch(address + '/api/uploads?' + new URLSearchParams({ name }), { method: 'POST', headers: { origin: address }, body: await readFile(path) });
      const { uploadId } = await staged.json() as { uploadId: string };
      return asset.parse(await call('asset.import', { id: uploadId, uploadId, name, folderId: null }));
    },
    async read(id: string) {
      return Buffer.from(await (await fetch(address + '/api/assets/' + id)).arrayBuffer());
    },
    stop: async () => {
      const ended = new Promise(done => child.once('exit', done));
      child.kill('SIGTERM');
      await ended;
    },
  };
}

async function ready(output: NodeJS.ReadableStream) {
  let seen = '';
  for await (const chunk of output) {
    seen += String(chunk);
    const found = /SANAA_READY (\S+)/.exec(seen)?.[1];
    if (found) return found;
  }
  throw new Error('Studio did not start: ' + seen);
}

/** Install a module with its engine and editor, as the Modules tab does. */
export async function installModule(studio: Studio, id: string) {
  let job = engineJob.parse(await studio.call('modules.engine.install', { id }));
  while (job.state === 'running') {
    await wait(300);
    job = engineJob.parse(await studio.call('modules.engine.job.get', { id: job.id }));
  }
  if (job.state !== 'succeeded') throw new Error(id + ' did not install: ' + job.message);
}

/** Software WebGL, because a build machine has no graphics card. */
export const launchBrowser = () => chromium.launch({
  executablePath: process.env.SANAA_TEST_CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

/** A fresh browser context on one Studio page. */
export async function openPage({ browser, studio, path, viewport = { width: 1440, height: 900 } }: {
  browser: Browser; studio: Studio; path: string; viewport?: { width: number; height: number };
}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  await page.goto(studio.address + path);
  return page;
}

/** Wait until Studio's own "Loading the editor…" is gone. */
export async function editorReady(page: Page, moduleId: string) {
  await page.locator(`iframe[src*="/editors/${moduleId}/"]`).waitFor({ timeout: 60_000 });
  await page.locator('.studio-editor[data-active="true"] .studio-editor-loading').waitFor({ state: 'detached', timeout: 120_000 });
  const frame = page.frames().find(candidate => candidate.url().includes('/editors/' + moduleId + '/'));
  if (!frame) throw new Error('The editor frame is gone.');
  return frame;
}

/** The share of pixels that differ from the most common colour: a blank editor has next to none. */
export async function drawnShare(page: Page, moduleId: string) {
  const picture = await page.locator(`iframe[src*="/editors/${moduleId}/"]`).screenshot();
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const pixels = new Uint32Array(context.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer);
    const counts = new Map<number, number>();
    for (const pixel of pixels) counts.set(pixel, (counts.get(pixel) ?? 0) + 1);
    return 1 - Math.max(...counts.values()) / pixels.length;
  }, [...picture]);
}

