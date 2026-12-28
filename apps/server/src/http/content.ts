import { open, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { sendFileResponse } from '@jini-ai/http-kit/node-bridge';
import { acceptedMime, id, isModulePath, mediaKindOf, Refusal, type FileRef, type RouteTable } from '@sanaa/contracts';

const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.json': 'application/json' };
const csp = "default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const svgCsp = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'";
function download(mime: string): boolean {
  const parsed = acceptedMime.safeParse(mime);
  if (!parsed.success) return false;
  const kind = mediaKindOf(parsed.data);
  return kind === 'document' || kind === 'project';
}

export async function availableAssetFile(file: FileRef): Promise<FileRef> {
  try {
    const entry = await stat(file.path);
    if (entry.isFile() && entry.size === file.bytes) return file;
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
  throw new Refusal('not_found', 'The library asset file is missing.');
}

/** `contentHashed` marks a build file whose name changes with its bytes, so a browser may keep it for good. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, file: FileRef & { contentHashed?: boolean }): Promise<void> {
  const handle = await open(file.path, 'r');
  try {
    await sendFileResponse({
      request: req,
      response: res,
      file: handle,
      admittedByteLength: file.bytes,
      contentType: file.mime,
      contentSecurityPolicy: file.mime === 'image/svg+xml' ? svgCsp : csp,
      disposition: download(file.mime) ? 'attachment' : undefined,
    }, { rangeRefusalHeaders: {}, builtAsset: file.contentHashed ? { contentHashed: true } : undefined });
  } catch (error) {
    if (!req.destroyed && !res.destroyed) throw error;
  }
}

/** What a Studio address matches: its route pattern, and whether the app shell answers it. */
export function studioRoute(path: string, routes: Pick<RouteTable, 'match'>): { pattern: string; page: boolean } | undefined {
  if (path === '/') return { pattern: '/', page: true };
  const match = routes.match(path);
  if (match) return { pattern: match.route.path + Object.keys(match.params).map(name => '/:' + name).join(''), page: true };
  if (modulePage(path)) return { pattern: '/modules/:module/:page', page: true };
  return staticAsset(path.slice(1)) ? { pattern: '/assets/:file', page: false } : undefined;
}

/**
 * History routes serve the app shell when a registered route descriptor matches; anything else must be a built asset.
 * A well-formed module page always serves the shell, so a page that was just removed (or not yet restored) reaches
 * Studio, which falls back to the Library instead of showing a raw error.
 */
export async function studioFile(input: { root: string; path: string; routes: Pick<RouteTable, 'match'> }) {
  const found = studioRoute(input.path, input.routes);
  if (!found) throw new Refusal('not_found', 'Page not found.');
  const relative = found.page ? 'index.html' : input.path.slice(1);
  const path = join(input.root, relative);
  try {
    const info = await stat(path);
    if (!info.isFile()) throw new Refusal('not_found', 'Page not found.');
    return { path, bytes: info.size, mime: types[extname(path)] ?? 'application/octet-stream',
      contentHashed: !found.page && hashedAsset.test(relative) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Refusal('not_found', 'Studio files are missing. Build the studio before starting it.');
    throw error;
  }
}
export const assetPathId = (path: string) => {
  const parsed = id.safeParse(path.split('/').at(-1));
  if (!parsed.success) throw new Refusal('invalid_input', 'Provide a valid asset ID.');
  return parsed.data;
};

/**
 * The names the Studio build hashes: hex, as `apps/studio/vite.config.ts` asks, directly under `assets/`. Fixed names
 * such as `theme-template.css` and the sketch library's fonts, named by their publisher, do not match.
 */
const hashedAsset = /^assets\/[A-Za-z0-9_.-]+-[0-9a-f]{8}\.[a-z0-9]+$/;

function modulePage(path: string) { return isModulePath(path) && path.split('/').length === 4; }

function staticAsset(path: string) {
  return /^assets\/[A-Za-z0-9_.-]+$/.test(path)
    || /^assets\/excalidraw\/fonts\/[a-zA-Z]+\/[A-Za-z0-9_-]+\.woff2$/.test(path);
}
