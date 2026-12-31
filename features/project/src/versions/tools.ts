import { defineTool, exampleId, id, label, lookUp, project, unread, versionTarget, type VersionTarget } from '@sanaa/contracts';
import { z } from 'zod';
import type { projectVersions } from './service.js';

type Versions = ReturnType<typeof projectVersions>;
const target = { id: exampleId, versionId: '00000000-0000-4000-8000-000000000002' };
const revision = project.shape.revision;
const usageNotes = 'Use project.list for id, project.get for the current revision and project.version.list for versionId.';

async function subject(versions: Versions, input: VersionTarget) {
  const points = await lookUp(() => versions.list(input));
  const point = points?.find(item => item.versionId === input.versionId);
  if (!point) return unread('Delete a restore point that could not be looked up (ID {id})?', input.versionId);
  return { sentence: 'Delete restore point {version} from project {project}?', values: { version: point.name, project: input.id }, covers: ['id', 'versionId'] };
}

export function versionTools(versions: Versions) {
  return [
    defineTool({ id: 'project.version.save', risk: 'write', usageNotes, keywords: ['save version', 'create restore point', 'snapshot timeline'],
      input: z.strictObject({ id, revision, name: label }), example: { id: exampleId, revision: 0, name: 'First cut' },
      description: `Save a named restore point for a video project.
Use when: Keeping a cut before editing.
Don't use when: Exporting an OTIO file (use project.export).
Arguments: Project id, current revision and name (1–160 characters).
Returns: Summary including versionId, revision, name, createdAt in milliseconds, tracks and bytes.
Side effects: Stores the document and Library links without changing the timeline.
Fails when: Missing project, stale revision, invalid name or insufficient version capacity.
Example requests: "save this cut as Review"`, run: versions.save }),
    defineTool({ id: 'project.version.list', risk: 'read', usageNotes, keywords: ['list restore points', 'saved versions'],
      input: z.strictObject({ id }), example: { id: exampleId },
      description: `List a video project's saved restore points, newest first.
Use when: Finding a version to inspect or restore.
Don't use when: Listing undo steps (use project.history.list).
Arguments: Project id.
Returns: Up to 50 summaries including names, version IDs, creation times and source revisions.
Side effects: None.
Fails when: Invalid project ID.
Example requests: "show my saved cuts"`, run: versions.list }),
    defineTool({ id: 'project.version.get', risk: 'read', usageNotes, keywords: ['inspect version', 'preview restore point'],
      input: versionTarget, example: target,
      description: `Inspect a saved video project without restoring it.
Use when: Checking saved tracks, captions and Library links.
Don't use when: Reading the live timeline (use project.get).
Arguments: Project id and versionId.
Returns: Summary and saved project document.
Side effects: None.
Fails when: The version is missing, damaged or belongs to another project.
Example requests: "what tracks are in that saved cut?"`, run: versions.get }),
    defineTool({ id: 'project.version.restore', risk: 'write', usageNotes, keywords: ['restore project', 'revert to version', 'recover cut'],
      input: versionTarget.extend({ revision }), example: { ...target, revision: 1 },
      description: `Restore a video project after saving the current cut.
Use when: Returning to a named restore point or reversing a restore.
Don't use when: Undoing one edit (use project.history.step).
Arguments: Project id, current revision and versionId.
Returns: Updated project and backup summary.
Side effects: Saves a restore point, advances the revision and clears undo and redo. Library files stay unchanged.
Fails when: Missing or damaged version, stale revision or no space for the backup.
Example requests: "bring back the first cut"`, run: versions.restore }),
    deleteVersionTool(versions),
  ];
}

function deleteVersionTool(versions: Versions) {
  return defineTool({ id: 'project.version.delete', risk: 'irreversible', approval: 'always', approvalLabel: 'Delete a restore point',
      approvalSubject: input => subject(versions, input), usageNotes, keywords: ['delete version', 'remove restore point'],
      input: versionTarget, example: target,
      description: `Permanently delete one saved project version with owner approval.
Use when: Removing an unwanted restore point.
Don't use when: Deleting the project itself (use project.delete).
Arguments: Project id and versionId.
Returns: Project id and deleted versionId.
Side effects: Removes only that point. Live timeline and Library files stay unchanged.
Fails when: Owner approval is required or the point does not exist in this project.
Example requests: "delete the First cut restore point"`, run: versions.remove });
}
