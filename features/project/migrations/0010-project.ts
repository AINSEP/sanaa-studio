import type { Migration } from '@sanaa/contracts';

export const migrations = [
  {
    "id": "0010_project",
    "sql": "CREATE TABLE projects (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL)",
    "checksum": "70c1e33b8dbc04be7b99c7cb9f73740aa5bd63f984346e4e2b9694af1b60de9a"
  },
  { id: '0012_project_history', sql: 'ALTER TABLE projects ADD COLUMN history TEXT',
    checksum: '1944c20bbcd039e0282748743c25d78c1fa711310be80322c4d219712f446e87' },
  { id: '0014_project_versions', sql: `CREATE TABLE project_versions (
    project_id TEXT NOT NULL, version_id TEXT PRIMARY KEY NOT NULL,
    summary TEXT NOT NULL, format INTEGER NOT NULL, document TEXT NOT NULL
  );
  CREATE INDEX versions_by_project ON project_versions(project_id);
  CREATE TRIGGER remove_project_versions AFTER DELETE ON projects BEGIN
    DELETE FROM project_versions WHERE project_id = OLD.id;
  END;`,
    checksum: '914513eb8144a78af86f2d177f4e55528df620eb313f6a31e1023c0c3ac5f432' },
] satisfies Migration[];
