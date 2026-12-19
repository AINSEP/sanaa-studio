import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaperGeometry } from '@sanaa/vector-paper';

const artboard = { width: 200, height: 100 };
const importSvg = (body: string) => createPaperGeometry().importSvg({
  artboard, svg: '<svg viewBox="10 20 100 100">' + body + '</svg>',
});

test('SVG shapes become editable normalized paths with inherited and inline paint', () => {
  const { layers, skipped } = importSvg(`<g fill="#abc" opacity=".5">
    <rect x="20" y="30" width="20" height="10" rx="3"/>
    <circle cx="40" cy="50" r="5"/>
    <ellipse cx="60" cy="50" rx="6" ry="4"/>
    <line x1="30" y1="60" x2="50" y2="60" style="stroke:#123;stroke-width:2;opacity:25%"/>
    <polyline points="30,70 40,80 50,70"/>
    <polygon points="60,70 70,80 80,70"/>
    <path d="M60 80H80V90Z" fill="#fff" style="fill:#123456"/>
    </g>`);
  assert.deepEqual(skipped, []);
  assert.deepEqual(layers.map(layer => [layer.content.kind, layer.parent]),
    [['group', null], ...Array.from({ length: 7 }, () => ['path', 0])]);
  assert.equal(layers[0]?.opacity, 0.5);
  const paths = layers.flatMap(layer => layer.content.kind === 'path' ? [layer.content] : []);
  assert.match(paths[0]!.d, /c/i, 'Rounded corners retain their curves.');
  assert.deepEqual(paths.slice(0, 3).map(path => [path.viewBox.width, path.viewBox.height].map(value => Math.round(value * 10))),
    [[180, 90], [90, 90], [108, 72]]);
  assert.equal(paths[0]?.fill, '#aabbcc');
  assert.equal(paths[3]?.stroke, '#112233');
  assert.equal(paths[3]?.strokeWidth, 1.8);
  assert.equal(layers[4]?.opacity, 0.25);
  assert.doesNotMatch(paths[4]!.d, /z/i);
  assert.match(paths[5]!.d, /z/i);
  assert.equal(paths[6]?.fill, '#123456');
});

test('nested transform lists compose in SVG order and simple text remains editable', () => {
  const { layers } = importSvg(`<g transform="translate(20 30) scale(2)">
    <g transform="matrix(1 0 0 1 3 4)"><rect width="5" height="10" transform="rotate(90 5 5)"/></g>
    <text x="5" y="15" font-size="5" fill="blue"> A &amp; B </text>
    </g>`);
  assert.deepEqual(layers.map(layer => layer.parent), [null, 0, 1, 0]);
  const rect = layers[2]!.bounds;
  for (const [actual, expected] of [[rect.x, 69.4 / 200], [rect.y, 21.2 / 100], [rect.width, 18 / 200], [rect.height, 9 / 100]]) {
    assert.ok(Math.abs(actual! - expected!) < 1e-8);
  }
  assert.deepEqual(layers[3]!.content, { kind: 'text', text: 'A & B', color: '#0000ff' });
});

test('active SVG subtrees and reference attributes are reported and stripped', () => {
  const { layers, skipped } = importSvg(`<script>alert(1)</script>
    <foreignObject><rect width="8" height="8"/></foreignObject>
    <image href="https://example.invalid/pixel"/>
    <rect width="5" height="5" style="fill:url(https://example.invalid/paint)"/>
    <rect x="20" y="30" width="5" height="5" onload="alert(2)"/>
    <text x="20" y="50"><tspan>nested</tspan></text>`);
  assert.deepEqual(layers.map(layer => layer.content.kind), ['path']);
  assert.deepEqual(skipped, ['script', 'foreignObject', 'rect', 'image@href', 'image', 'rect@fill', 'rect@onload', 'tspan', 'rect', 'text']);
});

test('SVG limits count skipped elements and count input bytes', () => {
  assert.throws(() => importSvg('<script/>'.repeat(100)), /exceeds import limits/);
  assert.throws(() => importSvg('<!--' + 'é'.repeat(48_000) + '-->'), /exceeds import limits/);
});
