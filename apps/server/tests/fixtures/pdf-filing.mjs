import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [verb, ...args] = process.argv.slice(2);
if (verb === 'info') {
  assert.match(args[0], /\/in\/source\.pdf$/);
  assert.match(await readFile(args[0], 'utf8'), /^%PDF-/);
  process.stdout.write(JSON.stringify({ pages: 2 }));
} else {
  assert.equal(verb, 'run');
  const [scriptFlag, script, rootFlag, root, report] = args;
  assert.deepEqual([scriptFlag, rootFlag, report], ['--script', '--root', '--report']);
  assert.equal(script, join(root, 'home', 'metadata.json'));
  const operations = JSON.parse(await readFile(script, 'utf8'));
  const result = await run(root, operations);
  process.stdout.write(JSON.stringify({ steps: result.map(data => ({ result: [data] })) }));
}

async function run(root, operations) {
  const open = operations[0];
  assert.deepEqual(open, { tool: 'doc_open', args: { path: join(root, 'in', 'source.pdf') } });
  const metadata = count => ({ categories: [{ category: 'metadata', count }] });
  if (operations.length === 2) return [{}, metadata(1)];
  assert.equal(operations[1].tool, 'doc_remove_hidden');
  const output = join(root, 'out', 'clean.pdf');
  assert.equal(operations[3].args.path, output);
  await writeFile(output, '%PDF-1.7\nclean');
  return [{}, {}, metadata(0), {}];
}
