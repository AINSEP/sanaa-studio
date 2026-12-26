import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const folder = new URL('./shell-pictures/', import.meta.url);

async function pictureDifference(page, before, after) {
  return page.evaluate(async ({ before, after }) => {
    const pixels = async bytes => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const [a, b] = await Promise.all([pixels(before), pixels(after)]);
    if (a.width !== b.width || a.height !== b.height) return 1;
    let changed = 0;
    for (let offset = 0; offset < a.data.length; offset += 4) {
      const exceedsTolerance = channel => Math.abs(a.data[offset + channel] - b.data[offset + channel]) > 32;
      if ([0, 1, 2].some(exceedsTolerance)) changed += 1;
    }
    return changed * 4 / a.data.length;
  }, { before: [...before], after: [...after] });
}

export function snapshots(page, label) {
  return async (name, target) => {
    const path = new URL(label + '-' + name + '.png', folder);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const actual = await target.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css',
      style: '.jini-tooltip-layer { visibility: hidden !important }' });
    if (process.env.SANAA_RENEW_SHELL_PICTURES === '1') {
      await mkdir(folder, { recursive: true });
      await writeFile(path, actual);
      return;
    }
    const delta = await pictureDifference(page, await readFile(path), actual);
    assert.ok(delta <= 0.008, label + ' ' + name + ' changed ' + (100 * delta).toFixed(2) + '% of pixels');
  };
}
