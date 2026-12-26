import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { catalogEntries } from '../../../../packages/craft/testing/index.ts';

const root = dirname(process.cwd());
assert.deepEqual(process.argv.slice(2), ['custom-catalog-mode', join(root, 'in'), join(root, 'out')]);
const lines = createInterface({ input: process.stdin });
for await (const line of lines) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  const result = method === 'initialize' ? { serverInfo: { name: 'test-server', version: '1.2.3' } } : catalog(params);
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}
function catalog(params) {
  assert.equal(params.name, 'actions');
  if (params.arguments.longReply) return { content: [{ type: 'text', text: 'x'.repeat(2 * 1024 * 1024) }] };
  const status = params.arguments.typedStatus;
  if (status) {
    return { isError: true, content: [], structuredContent: { status, code: 'unavailable', message: 'Engine-specific failure.' } };
  }
  assert.deepEqual(params.arguments, { full: true });
  return { content: [{ type: 'text', text: JSON.stringify(catalogEntries) }] };
}
