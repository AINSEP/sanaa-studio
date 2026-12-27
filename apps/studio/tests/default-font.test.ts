import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

// The source is read, not imported: its file addresses are resolved by the Studio build.
const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

test('Studio draws default text from the files the export outlines, with the characters the package declares', async () => {
  const source = await read('../src/default-font.ts');
  const names = new Map([...source.matchAll(/import (\w+) from '@fontsource\/arimo\/files\/([\w-]+\.woff)\?inline'/g)].map(match => [match[1], match[2]!]));
  const drawn = [...source.matchAll(/\[(\w+), '(U\+[^']+)'\]/g)].map(match => [names.get(match[1])!, match[2]!] as const);
  const outlined = JSON.parse(await read('../../../packages/font-engines/src/default-text-files.json')) as string[];
  assert.deepEqual(drawn.map(([name]) => name).sort(), [...outlined].sort());
  const css = await readFile(createRequire(import.meta.url).resolve('@fontsource/arimo/400.css'), 'utf8');
  for (const [name, range] of drawn) {
    const block = css.split('@font-face').find(part => part.includes('/' + name + ')'));
    assert.equal(block?.match(/unicode-range: ([^;]+);/)?.[1], range, name);
  }
});

test('the package the server outlines from is the version Studio draws from', async () => {
  const version = async (path: string) => (JSON.parse(await read(path)) as { dependencies: Record<string, string> }).dependencies['@fontsource/arimo'];
  assert.equal(await version('../package.json'), await version('../../../packages/font-engines/package.json'));
});
