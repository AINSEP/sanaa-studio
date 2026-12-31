import { z } from 'zod';
import { project, projectDocument } from './project.js';
import { id, label } from './tools.js';

export const versionTarget = z.strictObject({ id, versionId: id });
export const versionSummary = versionTarget.extend({
  name: label, revision: project.shape.revision, createdAt: z.int().nonnegative(),
  tracks: z.int().nonnegative(), bytes: z.int().positive(),
});
export const versionList = z.array(versionSummary);
export const projectVersion = versionSummary.extend({ document: projectDocument });
export const versionRestore = z.strictObject({ project, backup: versionSummary });
export type VersionSummary = z.infer<typeof versionSummary>;
export type VersionTarget = z.infer<typeof versionTarget>;
