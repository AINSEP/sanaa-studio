import paper from 'paper';
import svgpath from 'svgpath';
import { bounds, Refusal, vectorPath, type Artboard, type Layer } from '@sanaa/contracts';
import type { VectorGeometry } from '@sanaa/canvas';
import { ellipse, rectangle, type Paint } from './svg.js';
import { svgLayers } from './import.js';

type Board = Pick<Artboard, 'width' | 'height'>;
const invalid = () => new Refusal('invalid_input', 'The vector geometry is invalid, too detailed, or outside the artboard.');

function normalizedPath(d: string) {
  const path = svgpath(d);
  // The library records syntax errors rather than throwing.
  if ('err' in path && path.err) throw invalid();
  return path.unarc().abs();
}

function storePath(input: { item: paper.PathItem; paint: Paint; artboard: Board }) {
  const { item, paint, artboard } = input;
  const box = item.bounds;
  const half = paint.stroke ? (paint.strokeWidth ?? 1) / 2 : 0;
  const x = onBoard(box.x - half, box.width + 2 * half, artboard.width);
  const y = onBoard(box.y - half, box.height + 2 * half, artboard.height);
  const normalized = bounds.safeParse({ x: x.start / artboard.width, y: y.start / artboard.height,
    width: Math.min(1 - x.start / artboard.width, x.size / artboard.width),
    height: Math.min(1 - y.start / artboard.height, y.size / artboard.height) });
  const viewBox = { x: x.start, y: y.start, width: x.size, height: y.size };
  const path = vectorPath.safeParse({ kind: 'path', ...fitStroke({ d: item.pathData, viewBox, paint }) });
  if (!normalized.success || !path.success) throw invalid();
  return { bounds: normalized.data, content: path.data };
}

/** A layer box stays on the artboard. Renderers draw past a viewBox, so cropping it here moves and hides nothing. */
function onBoard(start: number, size: number, limit: number) {
  const from = Math.max(0, start);
  return { start: from, size: Math.min(limit, start + size) - from };
}

/** The viewBox scales the stroke with the path, so a very wide stroke is stored in smaller units and looks the same. */
function fitStroke({ d, viewBox, paint }: { d: string; viewBox: Extract<Layer['content'], { kind: 'path' }>['viewBox']; paint: Paint }) {
  const scale = paint.stroke ? Math.min(1, 1000 / (paint.strokeWidth ?? 1)) : 1;
  if (scale === 1) return { ...paint, d, viewBox };
  return { ...paint, strokeWidth: 1000, d: svgpath(d).scale(scale).toString(),
    viewBox: { x: viewBox.x * scale, y: viewBox.y * scale, width: viewBox.width * scale, height: viewBox.height * scale } };
}

function importPaths(scope: paper.PaperScope, input: Parameters<VectorGeometry['importSvg']>[0]) {
  return svgLayers(input, ({ d, matrix, paint }) => {
    const path = normalizedPath(d).matrix(matrix);
    const item = new scope.CompoundPath({ pathData: path.toString(), insert: false });
    return storePath({ item, paint, artboard: input.artboard });
  });
}

function operandPath(layer: Layer, board: Board) {
  const { content, bounds: box } = layer;
  const x = box.x * board.width, y = box.y * board.height;
  const w = box.width * board.width, h = box.height * board.height;
  let path;
  if (content.kind === 'path' && content.fill) {
    const view = content.viewBox;
    path = normalizedPath(content.d).translate(-view.x, -view.y).scale(w / view.width, h / view.height).translate(x, y);
  } else if (content.kind === 'shape') {
    path = normalizedPath(content.shape === 'rectangle' ? rectangle({ x, y, w, h }) : ellipse({ x: x + w / 2, y: y + h / 2, rx: w / 2, ry: h / 2 }));
  } else throw new Refusal('invalid_input', 'Vector booleans need two filled paths or shapes.');
  return path.rotate(layer.rotation, x + w / 2, y + h / 2).toString();
}

function combine(scope: paper.PaperScope, input: Parameters<VectorGeometry['combine']>[0]) {
  const { artboard, left, right, operation } = input;
  const a = new scope.CompoundPath({ pathData: operandPath(left, artboard), insert: false });
  const b = new scope.CompoundPath({ pathData: operandPath(right, artboard), insert: false });
  const method = { union: 'unite', subtract: 'subtract', intersect: 'intersect' } as const;
  const item = a[method[operation]](b, { insert: false });
  if (item.isEmpty() || Math.abs((item as paper.Path | paper.CompoundPath).area) < 1e-7) return null;
  const fill = left.content.kind === 'path' ? left.content.fill : left.content.kind === 'shape' ? left.content.color : null;
  return storePath({ item, paint: { fill }, artboard });
}

function geometry<T>(work: (scope: paper.PaperScope) => T) {
  // The scope registers itself on construction. Its disposal method is omitted from the bundled declarations.
  const scope = new paper.PaperScope() as paper.PaperScope & { remove(): void };
  try {
    scope.setup(new scope.Size(1, 1));
    return work(scope);
  }
  catch (error) { if (error instanceof Refusal) throw error; throw invalid(); }
  finally { scope.remove(); }
}

export function createPaperGeometry(): VectorGeometry {
  return {
    importSvg: input => geometry(scope => importPaths(scope, input)),
    combine: input => geometry(scope => combine(scope, input)),
  };
}
