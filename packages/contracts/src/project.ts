import { studioLimits } from './studio-limits.js';
import { z } from 'zod';
import { id, json } from './tools.js';

export const projectText = z.string().min(1).max(studioLimits.projectTextBytes);
export const projectName = z.string().max(160);
export const projectMetadata = z.record(z.string(), json);
export const rationalTime = z.strictObject({ value: z.number().min(-1e12).max(1e12), rate: z.number().min(.001).max(1e9) });
export const projectRange = z.strictObject({
  start: rationalTime, duration: rationalTime.refine(time => time.value >= 0),
});
export const projectMarker = z.strictObject({ name: projectName, range: projectRange, color: z.string().max(24), metadata: projectMetadata });
export const projectNode = z.strictObject({ name: projectName, metadata: projectMetadata, markers: z.array(projectMarker).max(studioLimits.projectMarkers) });
const reference = z.strictObject({
  key: z.string().min(1).max(120), name: projectName, targetUrl: z.string().max(2048).nullable(), availableRange: projectRange.nullable(), metadata: projectMetadata,
});
export const projectItem = z.discriminatedUnion('kind', [
  projectNode.extend({ kind: z.literal('clip'), range: projectRange, reference }),
  projectNode.extend({ kind: z.literal('gap'), range: projectRange }),
]);
export const projectTrack = projectNode.extend({
  kind: z.enum(['Video', 'Audio']), items: z.array(projectItem).max(studioLimits.projectItems),
});
export const projectDocument = z.strictObject({
  name: projectName, metadata: projectMetadata, globalStart: rationalTime.nullable(),
  stack: projectNode, tracks: z.array(projectTrack).max(studioLimits.projectTracks),
});
export const project = z.strictObject({ id, revision: z.number().int().nonnegative(), document: projectDocument });
export const projectSummary = project.pick({ id: true, revision: true }).extend({ name: projectName });
export type Project = z.infer<typeof project>;
export type ProjectDocument = z.infer<typeof projectDocument>;
export type ProjectMetadata = z.infer<typeof projectMetadata>;
export type ProjectItem = z.infer<typeof projectItem>;
export type ProjectTrack = z.infer<typeof projectTrack>;
export type ProjectMarker = z.infer<typeof projectMarker>;
export type ProjectRange = z.infer<typeof projectRange>;
export type RationalTime = z.infer<typeof rationalTime>;
export type ProjectSummary = z.infer<typeof projectSummary>;

export function sanaaMetadata(metadata: ProjectMetadata): ProjectMetadata {
  const local = metadata.sanaa;
  return local && typeof local === 'object' && !Array.isArray(local) ? local : {};
}

export function linkedAsset(metadata: ProjectMetadata) { return id.safeParse(sanaaMetadata(metadata).assetId).data; }

export const projectTimelineEdits = [
  'project.clip.add', 'project.clip.move', 'project.clip.trim', 'project.clip.split', 'project.clip.delete',
  'project.track.add', 'project.track.remove',
] as const;
export type ProjectTimelineEdit = typeof projectTimelineEdits[number];
export const projectHistorySummary = z.strictObject({
  undo: z.array(z.object({ command: z.string(), revision: z.number().int().nonnegative() })),
  redo: z.array(z.object({ command: z.string(), revision: z.number().int().nonnegative() })),
  limit: z.number().int().positive(),
});

export const projectMediaLink = z.strictObject({
  track: z.int().nonnegative(), item: z.int().nonnegative(), name: projectName, assetId: id.nullable(),
  mediaKind: z.enum(['video', 'audio']), state: z.enum(['available', 'missing']),
});
export type ProjectMediaLink = z.infer<typeof projectMediaLink>;

export const projectList = z.array(projectSummary);
export const projectMediaLinkList = z.array(projectMediaLink);
export const projectTextExport = z.object({ text: z.string() });
export type ProjectTextExport = z.output<typeof projectTextExport>;
export const projectRenderStart = z.object({ jobId: id });
export type ProjectRenderStart = z.output<typeof projectRenderStart>;
