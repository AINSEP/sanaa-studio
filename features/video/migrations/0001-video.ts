import type { Migration } from '@sanaa/contracts';
export const migrations = [
  { id: '0004_video_jobs', sql: 'CREATE TABLE video_jobs (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)', checksum: 'ac8f3f22d650b04bf7f79a7d70feb22227e121e9c81e8eddeecca75f4722823d' },
] satisfies Migration[];
