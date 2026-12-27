import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { checkDesktopFeed } from '../src/desktop-feed.js';

const release = (tag_name: string, assets = ['latest-linux.yml'], flags = {}) => ({
  tag_name, assets: assets.map(name => ({ name })), draft: false, prerelease: false, ...flags,
});

test('the updater selects only stable desktop releases carrying this platform’s metadata', async t => {
  let entries = [release('ffmpeg-99.0.0')];
  const server = createServer((_req, res) => { res.end(JSON.stringify(entries)); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  const origin = 'http://127.0.0.1:' + bound.port;
  const feeds: string[] = [];
  const check = checkDesktopFeed({ platform: 'linux', arch: 'x64', fetcher: fetch, updater: {
    setFeedURL: ({ url }) => feeds.push(url),
    checkForUpdates: async () => ({ downloadPromise: Promise.resolve() }),
  } }, { listing: new URL(origin + '/releases'), assets: new URL(origin + '/download/') });
  assert.equal(await check(), null, 'FFmpeg-only listings do not reach the native provider.');
  assert.deepEqual(feeds, []);
  entries = [
    release('desktop-v4.0.0', ['latest-arm64-mac.yml']),
    release('desktop-v3.0.0', undefined, { draft: true }),
    release('desktop-v2.10.0'),
    release('desktop-v2.9.1'),
    release('desktop-v9.0.0', undefined, { prerelease: true }),
    release('desktop-v99.0.0/../ffmpeg-99.0.0'),
    ...entries,
  ];
  await (await check())?.downloadPromise;
  assert.deepEqual(feeds, [origin + '/download/desktop-v2.10.0/']);
  await new Promise<void>(resolve => server.close(() => resolve()));
  await assert.rejects(check, 'An unreachable feed must be reported as a failed check.');
});
