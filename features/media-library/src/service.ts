import { mediaKindOf, psdMime, Refusal, requireFound, type Asset, type Folder, type FolderPage, type LibraryPage, type LibraryCounts, type MediaKind, type Records } from '@sanaa/contracts';
import type { DerivedAsset, LibraryDeps } from './ports.js';

type Scope = { query?: string; folderId?: string | null };
type ListInput = Scope & { after?: string; limit: number; trash?: boolean; kind?: MediaKind; includePsd?: boolean };

async function listMatching<T extends { id: string }>(required: {
  repo: Records<T>; match(value: T): boolean; after?: string; limit: number;
}) {
  const output: T[] = [];
  let after = required.after;
  while (output.length <= required.limit) {
    const rows = await required.repo.list({ after, limit: 100 });
    output.push(...rows.filter(required.match));
    if (rows.length < 100) break;
    after = rows.at(-1)?.id;
  }
  const items = output.slice(0, required.limit);
  return { items, next: output.length > required.limit ? items.at(-1)?.id : undefined };
}

async function insertOnce<T extends { id: string }>(required: { repo: Records<T>; value: T; same(a: T, b: T): boolean }) {
  if (await required.repo.insert(required.value)) return required.value;
  const current = requireFound(await required.repo.get(required.value.id), 'The item no longer exists.');
  if (!required.same(current, required.value)) throw new Refusal('conflict', 'This request ID was already used for a different item.');
  return current;
}

function bindFolders({ folders }: LibraryDeps) {
  const get = async (folderId: string) => requireFound(await folders.get(folderId), 'Folder not found.');
  const checkParent = async ({ id, parentId }: { id: string; parentId: string | null }) => {
    const visited = new Set([id]);
    let cursor = parentId;
    while (cursor !== null) {
      if (visited.has(cursor)) throw new Refusal('conflict', 'A folder cannot be moved into itself or one of its descendants.');
      visited.add(cursor);
      cursor = (await get(cursor)).parentId;
    }
  };
  return {
    list: (input: { after?: string; limit: number; parentId?: string | null }): Promise<FolderPage> => listMatching({
      ...input, repo: folders, match: value => input.parentId === undefined || value.parentId === input.parentId,
    }),
    async create(value: Folder) {
      await checkParent(value);
      return insertOnce({ repo: folders, value, same: (a, b) => a.name === b.name && a.parentId === b.parentId });
    },
    async update(input: { id: string; name?: string; parentId?: string | null }) {
      const value = { ...await get(input.id), ...input };
      await checkParent(value);
      await folders.replace(value);
      return value;
    },
  };
}

const unviewable: Partial<Record<MediaKind, string>> = {
  video: 'Save a still with video.poster, then use asset.look on the still.',
  audio: 'A sound has nothing to see.',
};
function checkViewable({ mime }: Asset) {
  const kind = mediaKindOf(mime);
  if (kind === 'image' || kind === 'vector') return;
  if (mime === psdMime) throw new Refusal('invalid_input', 'To see a PSD, save a PNG of it with photo.export (format png), then use asset.look on the PNG.');
  if (mime === 'application/pdf') throw new Refusal('invalid_input', 'Use pdf.look to see the pages of a PDF.');
  throw new Refusal('invalid_input', unviewable[kind] ?? 'asset.look shows only images and SVG, not this kind of file.');
}

function bindAssets(deps: LibraryDeps) {
  const { assets, folders, files, clock } = deps;
  const get = async (id: string): Promise<Asset> => requireFound(await assets.get(id), 'Asset not found.');
  const available = async (id: string): Promise<Asset> => {
    const asset = await get(id);
    if (asset.trashedAt !== null) throw new Refusal('not_found', 'Restore this asset before using it.');
    return asset;
  };
  const checkFolder = async (folderId: string | null | undefined) => {
    if (folderId) requireFound(await folders.get(folderId), 'Folder not found.');
  };
  return {
    get, available, locate: files.locate,
    async look({ id, maxSize }: { id: string; maxSize: number }) {
      const asset = await available(id);
      checkViewable(asset);
      const data = await deps.images.png(files.locate(asset), maxSize);
      return { content: [{ type: 'image', mimeType: 'image/png', data }] };
    },
    async preview(id: string) {
      const asset = await available(id);
      return asset.mime === psdMime ? deps.images.psdPreview(files.locate(asset)) : undefined;
    },
    import: (input: ImportInput) => importOnce(deps, input, { checkFolder }),
    derived(input: DerivedAsset): Promise<Asset> {
      const value = { ...input, createdAt: clock(), trashedAt: null, folderId: null };
      return insertOnce({ repo: assets, value, same: (a, b) => JSON.stringify(a.provenance) === JSON.stringify(b.provenance) });
    },
    async update(input: { id: string; name?: string; folderId?: string | null }): Promise<Asset> {
      await checkFolder(input.folderId);
      const value = { ...await available(input.id), ...input };
      await assets.replace(value);
      return value;
    },
    async trash(input: { id: string; restore: boolean }): Promise<Asset> {
      const item = await get(input.id);
      const value = { ...item, trashedAt: input.restore ? null : item.trashedAt ?? clock() };
      await assets.replace(value);
      return value;
    },
  };
}

export interface LibraryService {
  get(id: string): Promise<Asset>;
  available(id: string): Promise<Asset>;
  locate: LibraryDeps['files']['locate'];
  look(input: { id: string; maxSize: number }): Promise<{ content: { type: string; mimeType: string; data: string }[] }>;
  /** A JPEG card picture for a file a browser cannot draw itself (PSD), when the file holds one. */
  preview(id: string): Promise<Buffer | undefined>;
  import(input: ImportInput): Promise<Asset>;
  derived(input: DerivedAsset): Promise<Asset>;
  update(input: { id: string; name?: string; folderId?: string | null }): Promise<Asset>;
  trash(input: { id: string; restore: boolean }): Promise<Asset>;
  list(input: ListInput): Promise<LibraryPage>;
  counts(input: Scope): Promise<LibraryCounts>;
  folders: {
    list(input: { after?: string; limit: number; parentId?: string | null }): Promise<FolderPage>;
    create(folder: Folder): Promise<Folder>;
    update(input: { id: string; name?: string; parentId?: string | null }): Promise<Folder>;
  };
}

export function createLibrary(deps: LibraryDeps): LibraryService {
  return {
    ...bindAssets(deps), folders: bindFolders(deps),
    list: input => listMatching({
      ...input, repo: deps.assets, match: asset =>
        (asset.trashedAt !== null) === (input.trash ?? false) && inScope(asset, input)
        && ofKind(asset, input),
    }),
    counts: scope => countAssets(deps.assets, scope),
  };
}

/**
 * A PSD stays a project (editors open it, and no canvas layer or web page can draw the file itself), but it is a
 * picture to its owner: the Images tab asks for it beside the images, and counts it there. The same browsing flag includes SVGs while preserving their vector kind.
 */
function ofKind(asset: Asset, { kind, includePsd }: ListInput) {
  return !kind || mediaKindOf(asset.mime) === kind || (!!includePsd && kind === 'image' && libraryImage(asset));
}

function libraryImage(asset: Asset) {
  return asset.mime === psdMime || asset.mime === 'image/svg+xml';
}

function inScope(asset: Asset, scope: Scope) {
  return (scope.folderId === undefined || scope.folderId === asset.folderId)
    && asset.name.toLocaleLowerCase().includes(scope.query?.toLocaleLowerCase() ?? '');
}

async function countAssets(repo: Records<Asset>, scope: Scope): Promise<LibraryCounts> {
  const counts = { all: 0, images: 0, audio: 0, videos: 0, trash: 0 };
  let after: string | undefined;
  for (;;) {
    const rows = await repo.list({ after, limit: 100 });
    for (const asset of rows) if (inScope(asset, scope)) addCount(counts, asset);
    if (rows.length < 100) return counts;
    after = rows.at(-1)!.id;
  }
}

function addCount(counts: LibraryCounts, asset: Asset) {
  if (asset.trashedAt !== null) { counts.trash++; return; }
  counts.all++;
  const kind = mediaKindOf(asset.mime);
  if (kind === 'image' || libraryImage(asset)) counts.images++;
  else if (kind === 'video') counts.videos++;
  else if (kind === 'audio') counts.audio++;
}

type ImportInput = { id: string; uploadId: string; name: string; folderId: string | null; distinct?: boolean };
async function importOnce(deps: LibraryDeps, input: ImportInput, options: { checkFolder(folderId: string | null): Promise<void> }): Promise<Asset> {
  const { assets, files, clock } = deps;
  const { id, uploadId, name, folderId } = input;
  const importReceipt = { uploadId, name, folderId };
  const same = (a: Asset) => matchesImport(a.importReceipt, importReceipt);
  const prior = await assets.get(id);
  if (prior) {
    if (!same(prior)) throw new Refusal('conflict', 'This import ID belongs to a different request.');
    return prior;
  }
  await options.checkFolder(input.folderId);
  const file = await files.accept(input.uploadId);
  // The receipt keeps the name as asked, so a repeated request finds its item whatever number it was given.
  const stored = input.distinct && deps.freeName ? await deps.freeName(name) : name;
  const value = { id, name: stored, folderId, importReceipt, ...file,
    createdAt: clock(), trashedAt: null, provenance: file.provenance ?? null };
  const saved = await insertOnce({ repo: assets, value, same });
  await files.release?.(input.uploadId);
  return saved;
}

function matchesImport(prior: Asset['importReceipt'], next: NonNullable<Asset['importReceipt']>) {
  return prior?.uploadId === next.uploadId && prior.name === next.name && prior.folderId === next.folderId;
}
