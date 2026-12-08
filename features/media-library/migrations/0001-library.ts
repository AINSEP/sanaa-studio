import type { Migration } from '@sanaa/contracts';

export const migrations = [
  { id: '0001_library_assets', sql: 'CREATE TABLE library_assets (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)', checksum: '89d495ab64b385823514ded14b1e503ae351b0784432b618e16d0e6d5182f186' },
  { id: '0002_library_folders', sql: 'CREATE TABLE library_folders (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)', checksum: 'd2d4e0417c0bfbf241cb1860a7cc4b7661037f896105704244a9f61001892cde' },
] satisfies Migration[];
