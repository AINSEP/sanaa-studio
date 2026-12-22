import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { createErrors } from '../src/errors.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

test('a request path that is not a URL is answered as a bad request', async t => {
  let address = '';
  let failure: unknown;
  // Only the error reporter is reached before the path is read.
  const host = { errors: createErrors() } as unknown as Parameters<typeof route>[0]['host'];
  const runtime = () => ({ access: localAccessPolicy, address, host, ownerSession: createOwnerSession(), mcpToken: '', studio: '' });
  const server = createServer((req, res) => {
    route(runtime(), req, res).catch(error => { failure = error; res.writeHead(599).end(); });
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  const [response] = await once(get({ host: '127.0.0.1', port: bound.port, path: '//[::1' }), 'response');
  assert.equal(failure, undefined);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(JSON.parse(await text(response)), { ok: false, code: 'invalid_input', message: 'Send a valid request path.' });
});
