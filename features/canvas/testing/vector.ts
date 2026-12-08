import assert from 'node:assert/strict';
import { exampleId, type Layer } from '@sanaa/contracts';
import type { VectorGeometry, VectorOperation } from '../src/ports.js';

const board = { width: 100, height: 100 };
export function runVectorContract(adapter: VectorGeometry) {
  const result = adapter.importSvg({ artboard: board, svg: '<svg viewBox="0 0 100 100"><g fill="#ccc"><rect x="10" y="10" width="40" height="40"/><path d="M30,10h40v40h-40z"/></g></svg>' });
  assert.equal(result.length, 2, 'Import produces one editable layer per painted shape.');
  const base = { id: exampleId, name: 'Path', rotation: 0, parentId: null };
  const left: Layer = { ...base, ...result[0]! };
  const right: Layer = { ...base, ...result[1]! };
  for (const [operation, width] of [['union', 0.54], ['subtract', 0.18], ['intersect', 0.18]] as [VectorOperation, number][]) {
    const merged = adapter.combine({ operation, left, right, artboard: board });
    assert.ok(merged?.content.kind === 'path', 'Each boolean returns a normal SVG path layer.');
    assert.ok(Math.abs(merged.bounds.width - width) < 1e-6, 'Boolean width reflects the actual geometry.');
  }
  const apart = { ...right, bounds: { ...right.bounds, x: 0.6 } } satisfies Layer;
  assert.equal(adapter.combine({ operation: 'intersect', left, right: apart, artboard: board }), null, 'Disjoint shapes have no intersection.');
  for (const svg of ['<!DOCTYPE svg><svg/>', '<svg viewBox="0 0 10 10"><script/></svg>',
    '<svg viewBox="0 0 10 10"><image href="https://example.invalid/a.png"/></svg>',
    '<svg viewBox="0 0 10 10"><path d="M4 3 J4"/></svg>']) {
    assert.throws(() => adapter.importSvg({ svg, artboard: board }), /SVG|geometry/, 'Active content and malformed path data are refused.');
  }
}
