import { Refusal, type CatalogResult } from '@sanaa/contracts';
import { buildIndex, metadata, type CatalogEntry, type CatalogIndex } from './catalog-index.js';
import { catalogUnavailable, fetchBytes } from './http.js';

const root = 'https://api.github.com/repos/google/fonts/git/trees/main?recursive=1';
const namesUrl = 'https://fonts.google.com/metadata/fonts';
const raw = 'https://raw.githubusercontent.com/google/fonts/';
type CatalogDeps = { fetch: typeof fetch; now(): number };

export function createGoogleFontCatalog(deps: CatalogDeps) {
  let cache: CatalogIndex | undefined;
  let validUntil = 0;
  let retryAfter = 0;
  let loading: Promise<void> | undefined;
  async function snapshot() {
    const now = deps.now();
    if (now >= validUntil && now >= retryAfter) {
      loading ??= load(deps.fetch).then(index => {
        cache = index;
        validUntil = deps.now() + 24 * 60 * 60_000;
      }, () => { retryAfter = deps.now() + 30_000; }).finally(() => { loading = undefined; });
      await loading;
    }
    const status: CatalogResult['status'] = !cache ? 'offline' : deps.now() < validUntil ? 'online' : 'cached';
    return { cache, status };
  }
  return {
    async browse() {
      const { cache, status } = await snapshot();
      return { status, items: cache?.entries.map(entry => entry.family) ?? [] };
    },
    async download(key: string, cancel?: AbortSignal) {
      // The index is shared with other callers, so cancelling stops only this family's files.
      const { cache } = await snapshot();
      if (!cache) throw catalogUnavailable();
      const entry = cache.entries.find(item => item.family.key === key);
      if (!entry) throw new Refusal('not_found', 'No downloadable family matches this catalog key.');
      return download(deps.fetch, { entry, commit: cache.commit, cancel });
    },
  };
}
async function load(fetcher: typeof fetch) {
  const signal = AbortSignal.timeout(10_000);
  const [source, names] = await Promise.all([
    fetchBytes(fetcher, { url: root, limit: 12 * 1024 * 1024, signal }),
    fetchBytes(fetcher, { url: namesUrl, limit: 5 * 1024 * 1024, signal })
      .then(bytes => metadata(JSON.parse(bytes.toString('utf8')))).catch(() => []),
  ]);
  // The public tree is authoritative for availability and licensing. Pretty names are optional.
  return buildIndex(JSON.parse(source.toString('utf8')), { names });
}

async function download(fetcher: typeof fetch, { entry, commit, cancel }: { entry: CatalogEntry; commit: string; cancel?: AbortSignal }) {
  const timeout = AbortSignal.timeout(30_000);
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout;
  const read = async <T extends { name: string; size: number }>(file: T) => {
    const url = raw + commit + '/' + entry.directory + '/' + encodeURIComponent(file.name);
    const bytes = await fetchBytes(fetcher, { url, limit: file.size, signal });
    if (bytes.length !== file.size) throw catalogUnavailable();
    return { name: file.name as T['name'], bytes };
  };
  try {
    const notice = await read(entry.notice);
    const files = [];
    for (const file of entry.files) files.push(await read(file));
    return { family: entry.family, files, notice };
  } catch (error) {
    cancel?.throwIfAborted();
    if (error instanceof Refusal) throw error;
    throw catalogUnavailable();
  }
}
