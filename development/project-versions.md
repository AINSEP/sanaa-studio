# Project restore points

A version belongs to one saved video project. It freezes the complete ProjectDocument
(name, timing, tracks, clips, markers, captions, metadata and Library links), the source
revision, a name, UUID and creation time. A summary includes track count and document
bytes. Inspection reads the saved document without applying it.

Canvas drawings have separate IDs and journals in canvas_documents. There is no
project membership relation, so even a drawing with the same name stays independent.
Library records and media files, renders, jobs, chat, editor selection and the bounded
undo/redo stacks stay outside the snapshot. Missing media stays missing. Use the
existing media links and relink calls after restoring.

## Durability and limits

Append a SQLite migration for project_versions and a project removal trigger.
Existing projects start empty. Keep format 1 documents immutable and validate on
read. Introduce a reader for old formats before changing the document schema.
Keep up to 50 points and 128 MiB of UTF-8 document JSON per project, at most
32 MiB each. No expiry or silent eviction. At capacity, explicitly delete a point
with owner approval before saving or restoring. Approved project deletion also
removes its points so reusing an ID cannot expose them.

Save and restore require the live revision. Within one Jini database transaction,
read the target, save the live document as a new point, then commit the target as
the next revision with empty edit stacks. Any failure rolls back the backup and
the edit together. Restore the backup to reverse this operation.

## Automatic checkpoints

Tool invocation supplies caller and cancellation, without a stable turn identifier.
A signal cannot group calls reliably. Once a trusted turn ID reaches project writes
(including deferred caption saves and relinks), record the pre-edit project once per
project and turn inside the first successful edit transaction. Deduplicate retries
by that pair. Reads and rejected edits should create nothing.

## Future design work

Components need stable definition and instance IDs, override references and a
project membership model. Auto layout needs persisted constraints, ordering and a
versioned layout algorithm so older documents can be replayed consistently.

## Client calls

Import `useProjectVersions` from `apps/studio/src/pages/project-versions/index.ts`.
Pass the Studio session and the active project. All calls use the registered tool
route (`POST /api/tools/call`) with the same inputs available to agents.

| Hook member | Tool | Input | Result |
| --- | --- | --- | --- |
| list | project.version.list | id | Newest summaries first |
| inspect(versionId) | project.version.get | id, versionId | Updates detail with summary and document |
| save(name) | project.version.save | id, revision, name | Summary with server-assigned versionId |
| restore(versionId) | project.version.restore | id, revision, versionId | Updated project and backup summary |
| remove(versionId) | project.version.delete | id, versionId | Requests approval, returns IDs on completed deletion |

Both list and detail expose value, loading, error and retry. Clear inspection with
`inspect(undefined)`. Summary fields are id, versionId, name, revision, createdAt
(Unix milliseconds), tracks and bytes. Names allow 1–160 trimmed characters.
Writes return undefined without an open project, on failure or while awaiting
approval. The session refreshes reads after writes. Use the returned project with
the project model's accept function after restore. Reload on revision conflicts
before deciding whether to retry.
