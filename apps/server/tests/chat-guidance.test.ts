import assert from 'node:assert/strict';
import test from 'node:test';
import { commandGuidance } from '../src/adapters/jini/command-surface.js';

test('the assistant explains both open paths and the Studio save action for document editors', () => {
  for (const editor of ['PhotoCraft', 'PdfCraft', 'DesignCraft', 'MaterialCraft', 'TextureCraft', 'DeckCraft',
    'FilmCraft', 'EffectCraft', 'SoundCraft', 'LightCraft', 'FigCraft', 'VectorCraft']) {
    assert.ok(commandGuidance.includes(editor), editor);
  }
  assert.match(commandGuidance, /Library.*click.*Controls.*Open in PhotoCraft/);
  assert.match(commandGuidance, /Library menu.*Open from Library/);
  assert.match(commandGuidance, /Library menu.*Save to Library/);
  assert.match(commandGuidance, /export.*JPEG/i);
});
