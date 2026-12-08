import type { Migration } from '@sanaa/contracts';

export const migrations = [
  { id: '0008_brand', sql: 'CREATE TABLE brand_kits (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL); CREATE TABLE brand_selection (slot INTEGER PRIMARY KEY CHECK (slot = 1), brand_id TEXT REFERENCES brand_kits(id) ON DELETE SET NULL)', checksum: '40613b72fc6e77abb86ba43c021dbcfb434dfe2b462857576fd521ba02651734' },
] satisfies Migration[];
