import { createHash } from 'node:crypto';
import { open, readFile, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, sep } from 'node:path';
import { sendFileResponse } from '@jini-ai/http-kit/node-bridge';
import { editorBasePath, Refusal, type CraftEditorSite } from '@sanaa/contracts';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
/** The desktop shell shows Studio on its own scheme and proxies to this server, so both origins name the files. */
const desktopOrigin = 'sanaa://studio';
const segment = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const missing = () => new Refusal('not_found', 'The editor files are not installed.');

export type EditorFiles = { root: string; sites: readonly CraftEditorSite[] };
type EditorRequest = EditorFiles & { path: string; origin: string };

/**
 * Serve one file of an installed upstream editor build. It is third-party code on Studio's origin, so it has its own
 * policy: framed only by Studio, scripts and requests limited to its own folder, and inline script allowed by hash.
 */
export async function sendEditorFile(req: IncomingMessage, res: ServerResponse, request: EditorRequest) {
  const found = await editorFile(request);
  const bases = [request.origin, desktopOrigin].map(origin => origin + editorBasePath(found.site)).join(' ');
  const policy = editorPolicy(bases, found.page ? await readFile(found.path, 'utf8') : '');
  res.setHeader('cache-control', found.page ? 'no-cache' : 'private, max-age=31536000, immutable');
  const handle = await open(found.path, 'r');
  try {
    await sendFileResponse({ request: req, response: res, file: handle, admittedByteLength: found.bytes,
      contentType: types[extname(found.path)] ?? 'application/octet-stream', contentSecurityPolicy: policy }, { rangeRefusalHeaders: {} });
  } catch (error) {
    if (!req.destroyed && !res.destroyed) throw error;
  }
}

/** Resolve a request inside the site's version folder; anything that is not a plain file there is not found. */
export async function editorFile({ root, sites, path }: Omit<EditorRequest, 'origin'>) {
  const site = sites.find(candidate => path.startsWith(editorBasePath(candidate)));
  if (!site) throw missing();
  const relative = aliased(site, path.slice(editorBasePath(site).length));
  if (!relative.split('/').every(part => segment.test(part))) throw missing();
  const folder = join(root, 'engines', site.files.id, site.files.version);
  try {
    const [base, target] = await Promise.all([realpath(folder), realpath(join(folder, relative))]);
    const info = await stat(target);
    if (!target.startsWith(base + sep) || !info.isFile()) throw missing();
    return { site, path: target, bytes: info.size, page: relative === site.entry };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw missing();
    throw error;
  }
}

function aliased(site: CraftEditorSite, path: string) {
  const alias = site.aliases.find(candidate => path.startsWith(candidate.from));
  return alias ? alias.to + path.slice(alias.from.length) : path;
}

export function editorPolicy(base: string, page: string) {
  const hashes = [...page.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => " 'sha256-" + createHash('sha256').update(match[1]!).digest('base64') + "'").join('');
  return [
    "default-src 'none'", 'script-src ' + base + " 'wasm-unsafe-eval'" + hashes, "style-src 'unsafe-inline'",
    'connect-src ' + base + ' data: blob:', 'img-src ' + base + ' data: blob:', 'font-src ' + base + ' data:',
    'worker-src blob: ' + base, "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
  ].join('; ');
}
