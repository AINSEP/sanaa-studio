import assert from 'node:assert/strict';
import { exampleId, type Asset, type Folder } from '@sanaa/contracts';
import { memoryRecords, recordsContract } from '../../../development/test-support/memory.js';
import { bindLibrary } from '../src/bind.js';
import type { LibraryDeps } from '../src/ports.js';

const second = exampleId.slice(0, -1) + '2';
export function createMemoryLibrary(): Pick<LibraryDeps, 'assets' | 'folders'> {
  return { assets: memoryRecords<Asset>(), folders: memoryRecords<Folder>() };
}
export const libraryFiles: LibraryDeps['files'] = {
  async accept() { return { blob: 'a'.repeat(64), mime: 'image/png', bytes: 24, probe: { width: 10, height: 5 } }; },
  locate(asset) { return { path: '/fixture/' + asset.blob, mime: asset.mime, bytes: asset.bytes }; },
};

export const libraryImages: LibraryDeps['images'] = {
  async png(file, maxSize) { return Buffer.from(file.path + ' ' + maxSize).toString('base64'); },
  async psdPreview(file) { return Buffer.from('preview ' + file.path); },
};

export async function runLibraryContract(repos: Pick<LibraryDeps, 'assets' | 'folders'>) {
  const initial = { id: exampleId, name: 'Root', parentId: null };
  await recordsContract(repos.folders, initial, { id: second, name: 'Nested', parentId: exampleId });
  const { service } = bindLibrary({ ...repos, files: libraryFiles, images: libraryImages, clock: () => 42 });
  await assert.rejects(service.folders.update({ id: exampleId, parentId: second }), /descendants/, 'Folder moves cannot introduce cycles.');
  const input = { id: exampleId, name: 'Still', uploadId: second, folderId: null };
  const asset = await service.import(input);
  assert.deepEqual(await service.import(input), asset, 'Retrying an import preserves its identity and original.');
  const renamed = await service.update({ id: asset.id, name: 'Cover', folderId: second });
  assert.equal(renamed.blob, asset.blob, 'Material identity survives a rename or move.');
  assert.equal((await service.list({ limit: 10, query: 'COVER' })).items.length, 1, 'Asset find is case-insensitive.');
  assert.equal((await service.trash({ id: asset.id, restore: false })).trashedAt, 42, 'Trash saves a timestamp.');
  assert.deepEqual((await service.list({ limit: 10 })).items, [], 'Trashed assets are hidden from active reads.');
  assert.equal((await service.list({ limit: 10, trash: true })).items.length, 1, 'Trash is recoverable.');
  await service.trash({ id: asset.id, restore: true });
  assert.deepEqual(await service.counts({ folderId: second }), { all: 1, images: 1, audio: 0, videos: 0, trash: 0 });
  assert.deepEqual(await service.counts({ query: 'unknown' }), { all: 0, images: 0, audio: 0, videos: 0, trash: 0 });
  assert.deepEqual(await service.available(asset.id), renamed, 'Restore retains original content and current metadata.');
}
