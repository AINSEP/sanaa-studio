import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCase } from './lib/cases.mjs';
import { out, readOptional, writeJson } from './lib/files.mjs';
import { caseRow, markdown, suiteReport } from './lib/report.mjs';

const casesDir = fileURLToPath(new URL('./cases/', import.meta.url));
const selected = process.argv.slice(2);
const paths = selected.length ? selected : (await readdir(casesDir))
  .filter(name => name.endsWith('.json')).sort().map(name => join(casesDir, name));
const cases = await Promise.all(paths.map(readCase));
if (new Set(cases.map(spec => spec.id)).size !== cases.length) throw new Error('Case IDs must be unique.');
const rows = await Promise.all(cases.map(caseRow));
const restart = await readOptional(join(out, 'studio', 'restart.txt'), path => readFile(path, 'utf8'));
const report = suiteReport(rows, restart ?? null);
await mkdir(out, { recursive: true });
await writeJson(join(out, 'report.json'), report);
await writeFile(join(out, 'report.md'), markdown(report), { mode: 0o600 });
