import { globSync, readFileSync } from 'node:fs';
import ts from 'typescript';

export const files = () => globSync(['apps/**/*.ts', 'apps/**/*.tsx', 'apps/**/*.cts', 'features/**/*.ts', 'features/**/*.tsx', 'packages/**/*.ts', 'packages/**/*.tsx'], {
  exclude: ['**/node_modules/**', '**/dist/**', '**/out/**'],
}).sort();
export const source = path => ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
export function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, child => walk(child, visit));
}
export const strings = file => {
  const values = new Set();
  walk(source(file), node => { if (ts.isStringLiteral(node)) values.add(node.text); });
  return values;
};
