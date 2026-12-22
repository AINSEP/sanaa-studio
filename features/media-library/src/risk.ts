import type { Risk } from '@sanaa/contracts';
export const libraryRisk = {
  'library.list': 'read', 'library.counts': 'read', 'library.find': 'read', 'library.trash.list': 'read', 'asset.get': 'read', 'asset.look': 'read', 'folder.list': 'read',
  'asset.import': 'write', 'asset.rename': 'write', 'asset.move': 'write', 'asset.trash': 'irreversible', 'asset.restore': 'write',
  'folder.create': 'write', 'folder.rename': 'write', 'folder.move': 'write',
} satisfies Record<string, Risk>;
