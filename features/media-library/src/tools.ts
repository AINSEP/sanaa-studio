import { z } from 'zod';
import { defineTool, exampleId as sample, id, label, mediaKind, pagination } from '@sanaa/contracts';
import type { createLibrary } from './service.js';

const folderId = id.nullable();
const scope = z.strictObject({ folderId: folderId.optional(), query: label.optional() });
const list = z.strictObject({ ...pagination, folderId: folderId.optional(), kind: mediaKind.optional() });
const byId = z.strictObject({ id });
const rename = byId.extend({ name: label });
const folderMove = byId.extend({ parentId: folderId });
const folderList = z.strictObject({ ...pagination, parentId: folderId.optional() });

export function libraryTools(service: ReturnType<typeof createLibrary>) {
  return [
    defineTool({ id: 'library.list', risk: 'read', description: 'List active library assets, optionally by folder ID. Omit folder to see all assets.', input: list, example: {}, run: service.list }),
    defineTool({ id: 'library.counts', risk: 'read', description: 'Count all, image, video and trashed assets in an optional folder or name search.', input: scope, example: {}, run: service.counts }),
    defineTool({ id: 'library.find', risk: 'read', description: 'Find library assets by part of their name.', keywords: ['search', 'image', 'clip', 'find footage'], input: list.extend({ query: label }), example: { query: 'interview' }, run: service.list }),
    defineTool({ id: 'library.trash.list', risk: 'read', description: 'Review recoverable library assets in Trash.', input: list.extend({ query: label.optional() }), example: {}, run: input => service.list({ ...input, trash: true }) }),
    defineTool({ id: 'asset.get', risk: 'read', description: 'Read one asset, including media probe metadata and derivation provenance.', input: byId, example: { id: sample }, run: ({ id }) => service.get(id) }),
    defineTool({ id: 'asset.import', risk: 'write', description: 'Import an owner-staged upload into the library. Reuse the request ID on retry.', input: rename.extend({ uploadId: id, folderId }), example: { id: sample, uploadId: sample, name: 'Interview', folderId: null }, run: service.import }),
    defineTool({ id: 'asset.rename', risk: 'write', description: 'Rename an asset without changing its original bytes.', input: rename, example: { id: sample, name: 'Interview' }, run: service.update }),
    defineTool({ id: 'asset.move', risk: 'write', description: 'Move an asset to a folder, or to the library root with null.', input: byId.extend({ folderId }), example: { id: sample, folderId: null }, run: service.update }),
    defineTool({ id: 'asset.trash', risk: 'irreversible', description: 'Move an asset to recoverable Trash. The owner must approve agent requests.', input: byId, example: { id: sample }, run: input => service.trash({ ...input, restore: false }) }),
    defineTool({ id: 'asset.restore', risk: 'write', description: 'Restore an asset from Trash.', input: byId, example: { id: sample }, run: input => service.trash({ ...input, restore: true }) }),
    defineTool({ id: 'folder.list', risk: 'read', description: 'List library folders and their parent IDs. Pass null for top-level folders.', input: folderList, example: {}, run: service.folders.list }),
    defineTool({ id: 'folder.create', risk: 'write', description: 'Create a folder. Pass a parent ID to nest it or null to create it at the root.', input: rename.extend({ parentId: folderId }), example: { id: sample, name: 'Footage', parentId: null }, run: service.folders.create }),
    defineTool({ id: 'folder.rename', risk: 'write', description: 'Rename a library folder.', input: rename, example: { id: sample, name: 'Footage' }, run: service.folders.update }),
    defineTool({ id: 'folder.move', risk: 'write', description: 'Reparent a folder. Pass null for the root. Cycles are refused.', input: folderMove, example: { id: sample, parentId: null }, run: service.folders.update }),
  ];
}
