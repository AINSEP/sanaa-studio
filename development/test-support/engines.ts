import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { CraftRelease } from '@sanaa/contracts';
import type { ZipEntry } from './zip.js';

/** A tiny engine: a shell program that prints its name and version, plus notice files, in one top folder. */
export const probe = { id: 'probe-engine', version: '1.2.3', root: 'probe-engine-1.2.3', executable: 'probe-engine' } as const;
export const program = (output = probe.executable + ' ' + probe.version) => '#!/bin/sh\necho "' + output + '"\n';
export const goodEntries: ZipEntry[] = [
  { name: probe.root + '/' },
  { name: probe.root + '/' + probe.executable, data: program(), mode: 0o100777 },
  { name: probe.root + '/NOTICE', data: 'notice', mode: 0o100777 },
  { name: probe.root + '/licenses/OFL.txt', data: 'licence' },
];
/** Test downloads use plain HTTP on the loopback address; production allows HTTPS only. */
export const loopback = (url: URL) => url.protocol === 'http:' && url.hostname === '127.0.0.1';

type Route = (req: IncomingMessage, res: ServerResponse) => void;

/** A local HTTP server whose routes each test sets; `url(path)` names one of them. */
export async function archiveServer() {
  const routes = new Map<string, Route>();
  const server = createServer((req, res) => {
    const route = routes.get(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    if (route) route(req, res);
    else res.writeHead(404).end();
  });
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  const port = (server.address() as { port: number }).port;
  return {
    port,
    url: (path: string) => 'http://127.0.0.1:' + port + path,
    serve(path: string, body: Buffer) { routes.set(path, (_, res) => { res.writeHead(200, { 'content-length': body.length }).end(body); }); },
    route(path: string, route: Route) { routes.set(path, route); },
    async close() {
      server.closeAllConnections();
      await new Promise(done => { server.close(done); });
    },
  };
}
export type ArchiveServer = Awaited<ReturnType<typeof archiveServer>>;

/** An artifact whose linux-x64 build is `body`, published at `path` on the test server. */
export function artifactFor(server: ArchiveServer, body: Buffer, overrides: { path?: string; size?: number; sha256?: string } = {}): CraftRelease {
  return {
    id: probe.id, version: probe.version, platforms: ['linux'], artifacts: {
      'linux-x64': {
        url: server.url(overrides.path ?? '/engine.zip'), sha256: overrides.sha256 ?? createHash('sha256').update(body).digest('hex'),
        size: overrides.size ?? body.length, unpackedSize: 4096, root: probe.root, executable: probe.executable,
      },
    },
  };
}
