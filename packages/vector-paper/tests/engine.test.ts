import assert from 'node:assert/strict';
import paper from 'paper';
import test from 'node:test';
import { runVectorContract } from '@sanaa/canvas/testing';
import { createPaperGeometry } from '@sanaa/vector-paper';

test('Paper adapter conforms to the VectorGeometry port', () => runVectorContract(createPaperGeometry()));

test('SVG imports release their vector scope after success and refusal', () => {
  const scopeType = paper.PaperScope as typeof paper.PaperScope & { _scopes: Record<string, paper.PaperScope> };
  const activeScopes = () => Object.keys(scopeType._scopes).length;
  const before = activeScopes();
  const geometry = createPaperGeometry();
  const artboard = { width: 100, height: 100 };
  const svg = '<svg viewBox="0 0 100 100"><rect width="10" height="10"/></svg>';
  assert.equal(geometry.importSvg({ svg, artboard }).layers.length, 1);
  assert.throws(() => geometry.importSvg({ svg: '<svg>', artboard }));
  assert.equal(activeScopes(), before);
});
