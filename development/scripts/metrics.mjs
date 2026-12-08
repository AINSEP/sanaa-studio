import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { files, source, walk } from './source.mjs';

const paths = files();
let functions = 0;
let lines = 0;
let imports = 0;
const sizes = [];
for (const path of paths) {
  const count = readFileSync(path, 'utf8').split('\n').length;
  lines += count;
  sizes.push({ path, lines: count });
  walk(source(path), node => {
    if (ts.isFunctionLike(node)) functions++;
    if (ts.isImportDeclaration(node)) imports++;
  });
}
process.stdout.write(JSON.stringify({ files: paths.length, lines, imports, functions, largest: sizes.sort((a, b) => b.lines - a.lines).slice(0, 5) }, null, 2) + '\n');
