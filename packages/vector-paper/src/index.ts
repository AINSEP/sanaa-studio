import paper from 'paper';
import svgpath from 'svgpath';
import { bounds, Refusal, vectorPath, type Artboard, type Layer } from '@sanaa/contracts';
import type { VectorGeometry } from '@sanaa/canvas';
import { ellipse, parseSvg, rectangle, type ImportedPath } from './svg.js';

type Board = Pick<Artboard, 'width' | 'height'>;
const invalid = () => new Refusal('invalid_input', 'The vector geometry is invalid, too detailed, or outside the artboard.');

function normalizedPath(d: string) {
  const path = svgpath(d);
  // The library records syntax errors rather than throwing.
  if ('err' in path && path.err) throw invalid();
  return path.unarc().abs();
}

function storePath(input: { item: paper.PathItem; paint: Omit<ImportedPath, 'd'>; artboard: Board }) {
  const { item, paint, artboard } = input;
  const box = item.bounds;
  const half = paint.stroke ? (paint.strokeWidth ?? 1) / 2 : 0;
  const viewBox = { x: box.x - half, y: box.y - half, width: box.width + 2 * half, height: box.height + 2 * half };
  const normalized = bounds.safeParse({ x: Math.max(0, viewBox.x / artboard.width), y: Math.max(0, viewBox.y / artboard.height),
    width: viewBox.width / artboard.width, height: viewBox.height / artboard.height });
  const path = vectorPath.safeParse({ kind: 'path', ...paint, d: item.pathData, viewBox });
  if (!normalized.success || !path.success || viewBox.x < -1e-7 || viewBox.y < -1e-7) throw invalid();
  return { bounds: normalized.data, content: path.data };
}

function importPaths(scope: paper.PaperScope, input: Parameters<VectorGeometry['importSvg']>[0]) {
  const { artboard } = input;
  const { box, paths } = parseSvg(input.svg);
  // Leave a small margin so strokes on the SVG viewport edge are not clipped.
  const scale = 0.9 * Math.min(artboard.width / box.width, artboard.height / box.height);
  const dx = (artboard.width - box.width * scale) / 2;
  const dy = (artboard.height - box.height * scale) / 2;
  return paths.map(({ d, ...paint }) => {
    const path = normalizedPath(d).translate(-box.x, -box.y).scale(scale).translate(dx, dy);
    const item = new scope.CompoundPath({ pathData: path.toString(), insert: false });
    return storePath({ item, paint: { ...paint, strokeWidth: paint.stroke ? (paint.strokeWidth ?? 1) * scale : undefined }, artboard });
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
  const scope = new paper.PaperScope();
  scope.setup(new scope.Size(1, 1));
  try { return work(scope); }
  catch (error) { if (error instanceof Refusal) throw error; throw invalid(); }
  finally { scope.project.remove(); }
}

export function createPaperGeometry(): VectorGeometry {
  return {
    importSvg: input => geometry(scope => importPaths(scope, input)),
    combine: input => geometry(scope => combine(scope, input)),
  };
}
