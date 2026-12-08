import type { Migration } from '@sanaa/contracts';
export const migrations = [
  { id: '0003_canvas_documents', sql: 'CREATE TABLE canvas_documents (id TEXT PRIMARY KEY NOT NULL, slug TEXT NOT NULL UNIQUE, payload TEXT NOT NULL, previous TEXT)', checksum: '3043c4172aca995771b9c49677a8fa4360357f6ac018f7044a8ae578902a3f13' },
  { id: '0009_canvas_history', sql: "ALTER TABLE canvas_documents ADD COLUMN revision INTEGER NOT NULL DEFAULT 0; ALTER TABLE canvas_documents ADD COLUMN history TEXT; UPDATE canvas_documents SET revision = json_extract(payload, '$.revision');", checksum: '216373d55dc5e46351d7a8ee5775f29bb616d1523926a7064c5bc6788473811f' },
] satisfies Migration[];
