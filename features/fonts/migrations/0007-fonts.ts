import type { Migration } from '@sanaa/contracts';

export const migrations = [
  { id: '0007_fonts', sql: 'CREATE TABLE font_library (id TEXT PRIMARY KEY NOT NULL, catalog_key TEXT UNIQUE, payload TEXT NOT NULL)', checksum: 'e482b4a90ee7f9f83f7ee107c7304fbab4799a91a69ce84e0996461ec1079b93' },
] satisfies Migration[];
