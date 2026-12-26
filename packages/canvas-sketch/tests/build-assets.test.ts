import assert from 'node:assert/strict';
import test from 'node:test';
import { sketchBuildAssets } from '../build.mjs';

const families = ['Assistant', 'Cascadia', 'ComicShanns', 'Excalifont', 'Lilita', 'Nunito', 'Virgil', 'Xiaolai'];

test('the build ships the editor fonts from Studio, but not the Liberation face', async () => {
  const names: string[] = [];
  for await (const { fileName } of sketchBuildAssets()) names.push(fileName);
  assert.deepEqual(names.filter(name => /liberation/i.test(name)), []);
  for (const family of families) {
    const folder = 'assets/excalidraw/fonts/' + family + '/';
    assert.ok(names.some(name => name.startsWith(folder) && name.endsWith('.woff2')), family);
  }
});
