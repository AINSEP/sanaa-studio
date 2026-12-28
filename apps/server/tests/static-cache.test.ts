import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type IncomingHttpHeaders } from 'node:http';
import { join, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import config from '../../studio/vite.config.js';
import { createErrors } from '../src/errors.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

const forGood = 'private, max-age=31536000, immutable';
const assetId = '10000000-0000-4000-8000-000000000001';
const hashed = ['assets/index-0a1b2c3d.js', 'assets/index-9f8e7d6c.css', 'assets/geist-latin-wght-normal-00ff00ff.woff2'];
/** Fixed names. `theme-template` ends in eight letters that a looser pattern would read as a hash. */
const fixed = ['assets/appearance.js', 'assets/theme-template.css', 'assets/theme-template.json',
  'assets/excalidraw/fonts/Virgil/Virgil-Regular.woff2'];

async function studio(t: test.TestContext) {
  await mkdir('.cache', { recursive: true });
  const root = await mkdtemp(resolve('.cache/static-cache-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'assets/excalidraw/fonts/Virgil'), { recursive: true });
  for (const name of ['index.html', ...hashed, ...fixed]) await writeFile(join(root, name), 'file ' + name);
  const library = join(root, 'picture.png');
  await writeFile(library, 'picture');
  const file = { path: library, bytes: 7, mime: 'image/png' };
  const host = {
    errors: createErrors(),
    settings: { localAccess: async () => 'open' },
    routes: { table: () => ({ match: (path: string) => path === '/library' ? { route: { path }, params: {} } : undefined }) },
    library: { available: async () => ({}), locate: () => file, preview: async () => Buffer.from('preview') },
    proxies: { read: async (_id: string, send: (found: typeof file) => Promise<void>) => send(file) },
  } as unknown as Parameters<typeof route>[0]['host'];
  const ownerSession = createOwnerSession();
  let address = '';
  const server = createServer((req, res) => {
    void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken: '', studio: root }, req, res);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  return async (path: string, headers: Record<string, string> = {}, method = 'GET') => {
    const client = request({ host: '127.0.0.1', port: bound.port, path, method, headers });
    client.end();
    const [response] = await once(client, 'response');
    await text(response);
    return { status: response.statusCode as number, headers: response.headers as IncomingHttpHeaders };
  };
}

test('a build file with a content hash in its name is kept for good', async t => {
  const get = await studio(t);
  for (const name of hashed) {
    for (const method of ['GET', 'HEAD']) {
      const reply = await get('/' + name, {}, method);
      assert.equal(reply.status, 200, name);
      assert.equal(reply.headers['cache-control'], forGood, name);
    }
  }
  const part = await get('/' + hashed[0], { range: 'bytes=0-1' });
  assert.equal(part.status, 206);
  assert.equal(part.headers['cache-control'], forGood);
});

test('nothing else is kept for good', async t => {
  const get = await studio(t);
  // No cache header: fixed names, the page, its history fallbacks, and library files.
  for (const path of [...fixed.map(name => '/' + name), '/', '/library', '/modules/gone/page', '/api/assets/' + assetId]) {
    const reply = await get(path);
    assert.equal(reply.status, 200, path);
    assert.equal(reply.headers['cache-control'], undefined, path);
  }
  const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'none' };
  for (const path of ['/', '/library']) {
    const opened = await get(path, navigation);
    assert.equal(opened.headers['cache-control'], 'no-store', path);
    assert.ok(opened.headers['set-cookie'], path);
  }
  assert.equal((await get('/api/health')).headers['cache-control'], 'no-store');
  assert.equal((await get('/api/asset-previews/' + assetId)).headers['cache-control'], 'private, max-age=86400');
  assert.equal((await get('/api/video-previews/' + assetId)).headers['cache-control'], 'no-store');
  const missing = await get('/assets/gone-0a1b2c3d.js');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers['cache-control'], 'no-store');
  const beyond = await get('/' + hashed[0], { range: 'bytes=999-' });
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers['cache-control'], undefined);
});

test('the Studio build writes the hex hashes the server looks for', () => {
  assert.partialDeepStrictEqual(config, { build: { rollupOptions: { output: { hashCharacters: 'hex' } } } });
});
