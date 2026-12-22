import ts from 'typescript';
import { walk } from './source.mjs';

/** Every tool ID a source file names: a direct invoke, a read's `id` or a dispatch table. */
export function namedTools(tree, declared) {
  const named = new Set();
  walk(tree, node => { if (ts.isStringLiteral(node) && declared.has(node.text)) named.add(node.text); });
  return named;
}

/** Controls mapped to a tool that no Studio code names, so the control cannot be calling it. */
export function uncalledControls(mapped, named) {
  return [...new Set(mapped.filter(({ tool }) => !named.has(tool)).map(({ control, tool }) => control + ' → ' + tool))];
}
