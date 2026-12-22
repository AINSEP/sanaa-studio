import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { Refusal, type CraftEditorSite } from '@sanaa/contracts';
import { editorFile, sendEditorFile } from '../src/http/editor-files.js';

const script = "import init from './boot.js'; init();";
const page = '<!doctype html><script type="module">' + script + '</script><script src="./other.js"></script>';
const site: CraftEditorSite = {
  moduleId: 'sketch', version: '1.0.0', entry: 'index.html', aliases: [{ from: 'app/snippets/', to: 'snippets/' }],
  panel: { width: 290, top: 34 }, files: { id: 'sketch-web', version: '1.0.0', kind: 'files', artifacts: {} },
};
const base = '/editors/sketch/1.0.0/';

async function withSite(work: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-editor-files-'));
  const folder = join(root, 'engines', 'sketch-web', '1.0.0');
  const files = { 'index.html': page, 'app/core_bg.wasm': 'wasm', 'snippets/glue.js': 'export {};', 'fonts/arabic.ttf': 'font', 'favicon.svg': '<svg/>' };
  try {
    for (const [name, body] of Object.entries(files)) {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), body);
    }
    await writeFile(join(root, 'secret.txt'), 'secret');
    await symlink(join(root, 'secret.txt'), join(folder, 'link.txt'));
    await work(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}
const missing = (error: unknown) => error instanceof Refusal && error.code === 'not_found';

test('only plain files inside the installed version folder are found, with the declared alias', () => withSite(async root => {
  const find = (path: string) => editorFile({ root, sites: [site], path });
  assert.equal((await find(base + 'index.html')).page, true);
  assert.equal((await find(base + 'app/snippets/glue.js')).page, false);
  const refused = ['../secret.txt', 'app/../../secret.txt', '..%2f..%2fsecret.txt', 'link.txt', 'app', '', 'absent.js', '.hidden'];
  for (const name of refused) await assert.rejects(find(base + name), missing, name);
  await assert.rejects(find('/editors/sketch/9.9.9/index.html'), missing);
}));

async function serving(root: string, work: (url: string) => Promise<void>) {
  const server = createServer((req, res) => {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    void sendEditorFile(req, res, { root, sites: [site], path: req.url!, origin }).catch(() => res.writeHead(404).end());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await work('http://127.0.0.1:' + (server.address() as AddressInfo).port); }
  finally { server.close(); }
}

test('the page is framed only by Studio, runs its inline script by hash and reaches only its own folder', () => withSite(root => serving(root, async url => {
  const response = await fetch(url + base + 'index.html');
  assert.equal(await response.text(), page);
  const policy = response.headers.get('content-security-policy')!;
  const hash = "'sha256-" + createHash('sha256').update(script).digest('base64') + "'";
  const own = url + base + ' sanaa://studio' + base;
  assert.ok(policy.includes("script-src " + own + " 'wasm-unsafe-eval' " + hash + ';'), policy);
  assert.ok(policy.includes('connect-src ' + own + ' data: blob:;'), policy);
  assert.ok(policy.includes("frame-ancestors 'self'"), policy);
  assert.ok(policy.includes('worker-src blob: ' + own + ';'), policy);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
  const wasm = await fetch(url + base + 'app/core_bg.wasm');
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  // Builds fetch fonts beside the page and show an icon while they load, and browsers check both types.
  for (const [name, type] of [['fonts/arabic.ttf', 'font/ttf'], ['favicon.svg', 'image/svg+xml']] as const) {
    assert.equal((await fetch(url + base + name)).headers.get('content-type'), type);
  }
  assert.match(wasm.headers.get('cache-control')!, /immutable/);
})));
