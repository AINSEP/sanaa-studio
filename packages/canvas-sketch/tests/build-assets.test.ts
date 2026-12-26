import assert from 'node:assert/strict';
import test from 'node:test';
import { sketchBuildAssets } from '../build.mjs';

const families = ['Assistant', 'Cascadia', 'ComicShanns', 'Excalifont', 'Lilita', 'Nunito', 'Virgil', 'Xiaolai'];

async function emitted() {
  const files = new Map<string, string>();
  for await (const { fileName, source } of sketchBuildAssets()) files.set(fileName, new TextDecoder().decode(source));
  return files;
}

const familyOf = (name: string) => name.split('/').at(-2)!;

test('the build ships the editor fonts from Studio, but not the Liberation face', async () => {
  const names = [...(await emitted()).keys()];
  assert.deepEqual(names.filter(name => /liberation/i.test(name)), []);
  const shipped = new Set(names.filter(name => name.endsWith('.woff2')).map(familyOf));
  assert.deepEqual([...shipped].sort(), families);
});

test('every shipped font family has its licence text beside it', async () => {
  const files = await emitted();
  const fonts = [...files.keys()].filter(name => name.endsWith('.woff2'));
  for (const family of new Set(fonts.map(familyOf))) {
    const notices = [...files].filter(([name]) => name.startsWith('assets/excalidraw/fonts/' + family + '/') && name.endsWith('.txt'));
    assert.equal(notices.length, 1, family);
    const [name, text] = notices[0]!;
    assert.match(text, /Copyright|©/, name);
    assert.match(text, name.endsWith('-MIT.txt') ? /Permission is hereby granted, free of charge/ : /SIL OPEN FONT LICENSE Version 1\.1/, name);
  }
});
