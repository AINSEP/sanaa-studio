import type { Migration } from '@sanaa/contracts';

export const migrations = [
  {
    "id": "0010_project",
    "sql": "CREATE TABLE projects (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL)",
    "checksum": "70c1e33b8dbc04be7b99c7cb9f73740aa5bd63f984346e4e2b9694af1b60de9a"
  }
] satisfies Migration[];
