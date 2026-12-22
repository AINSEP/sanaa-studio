import assert from 'node:assert/strict';
import test from 'node:test';
import { zipArchive } from '../../../development/test-support/zip.js';
import { designSignature } from '../src/adapters/media/design-signatures.js';

test('a design archive is recognised when its marker is not the first entry', () => {
  const figma = zipArchive([{ name: 'meta.json', data: '{}' }, { name: 'canvas.fig', data: 'fig-kiwi' }]);
  assert.equal(designSignature(figma, 'board.fig'), 'application/x-figma');
  assert.equal(designSignature(zipArchive([{ name: 'files/a.json', data: '{}' }]), 'board.penpot'), 'application/x-penpot');
  assert.equal(designSignature(figma, 'board.zip'), undefined);
});
