import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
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

function range(header: string | undefined, size: number) {
  if (!header) return undefined;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end && start < size ? { start, end } : null;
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

export async function sendFile(req: IncomingMessage, res: ServerResponse, file: FileRef) {
  const selected = range(req.headers.range, file.bytes);
  if (selected === null) {
    res.writeHead(416, { 'content-range': `bytes */${file.bytes}` }).end();
    return;
  }
  const headers: Record<string, string | number> = { 'content-type': file.mime, 'accept-ranges': 'bytes',
    'content-length': file.bytes, 'content-security-policy': file.mime === 'image/svg+xml' ? svgCsp : csp,
    'x-content-type-options': 'nosniff' };
  if (download(file.mime)) headers['content-disposition'] = 'attachment';
  if (selected) {
    headers['content-range'] = `bytes ${selected.start}-${selected.end}/${file.bytes}`;
    headers['content-length'] = selected.end - selected.start + 1;
  }
  res.writeHead(selected ? 206 : 200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  try { await pipeline(createReadStream(file.path, selected), res); }
  catch (error) { if (!req.destroyed && !res.destroyed) throw error; }
}

/**
 * History routes serve the app shell when a registered route descriptor matches; anything else must be a built asset.
 * A well-formed module page always serves the shell, so a page that was just removed (or not yet restored) reaches
 * Studio, which falls back to the Library instead of showing a raw error.
 */
export async function studioFile(input: { root: string; path: string; routes: Pick<RouteTable, 'match'> }) {
  const isPage = input.path === '/' || input.routes.match(input.path) !== undefined || modulePage(input.path);
  const relative = isPage ? 'index.html' : input.path.slice(1);
  if (!isPage && !staticAsset(relative)) throw new Refusal('not_found', 'Page not found.');
  const path = join(input.root, relative);
  try { const info = await stat(path); return { path, bytes: info.size, mime: types[extname(path)] ?? 'application/octet-stream' }; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Refusal('not_found', 'Studio files are missing. Build the studio before starting it.');
    throw error;
  }
}
export const assetPathId = (path: string) => {
  const parsed = id.safeParse(path.split('/').at(-1));
  if (!parsed.success) throw new Refusal('invalid_input', 'Provide a valid asset ID.');
  return parsed.data;
};

function modulePage(path: string) { return isModulePath(path) && path.split('/').length === 4; }

function staticAsset(path: string) {
  return /^assets\/[A-Za-z0-9_.-]+$/.test(path)
    || /^assets\/excalidraw\/fonts\/[a-zA-Z]+\/[A-Za-z0-9_-]+\.woff2$/.test(path);
}
