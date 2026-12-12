import { captionCues, captionKind, captionTextLimit, defineTool, exampleId, id, pagination, projectText, renderPresetId } from '@sanaa/contracts';
import { z } from 'zod';
import type { ProjectService } from './ports.js';

const byId = z.strictObject({ id });
const example = { id: exampleId };
const blank = '{"OTIO_SCHEMA":"Timeline.1","name":"Project","metadata":{},"global_start_time":null,"tracks":{"OTIO_SCHEMA":"Stack.1","name":"","metadata":{},"markers":[],"effects":[],"source_range":null,"children":[]}}';
const change = byId.extend({ revision: z.number().int().nonnegative() });
const captionChange = { id: exampleId, revision: 0 };
function captionTools(service: ProjectService['captions']) {
  return [
    defineTool({ id: 'project.caption.import', usageNotes: "Use the current revision from project.get. File import replaces the full caption track and requires replace: true.", risk: 'write',
      input: change.extend({ kind: captionKind, text: z.string().max(captionTextLimit), replace: z.literal(true) }),
      example: { ...captionChange, kind: 'srt', text: '1\n00:00:00,100 --> 00:00:01,150\nOpening\n', replace: true },
      description: 'Replace the entire caption track with plain SRT or WebVTT. Requires the current revision and explicit replacement.', run: service.importFile }),
    defineTool({ id: 'project.caption.export', usageNotes: "Use the project ID returned by project.list.", risk: 'read', input: byId.extend({ kind: captionKind }),
      example: { ...example, kind: 'vtt' }, description: 'Export saved cues as SRT or WebVTT text.', run: service.exportFile }),
    defineTool({ id: 'project.caption.update', usageNotes: "Use the current revision from project.get. Supply the complete replacement caption track.", risk: 'write', input: change.extend({ cues: captionCues }),
      example: { ...captionChange, cues: [{ startMs: 100, endMs: 1150, text: 'Opening' }] },
      description: 'Save the entire caption cue list at the current project revision.', run: service.update }),
  ];
}
export function projectTools(service: ProjectService) {
  return [
    ...captionTools(service.captions),
    defineTool({ id: 'project.render', risk: 'write', description: 'Render a saved project revision to MP4 with audio from Audio tracks only.',
      usageNotes: 'Use the current revision. Poll video.job.get with the returned jobId. Captions are saved as a separate SRT asset.',
      input: change.extend({ preset: renderPresetId, burnCaptions: z.boolean().default(false) }),
      example: { ...captionChange, preset: 'landscape-720p', burnCaptions: false }, run: service.render }),
    defineTool({ id: 'project.list', usageNotes: "For the next page, use the last returned item’s ID as after.", risk: 'read', input: z.strictObject(pagination), example: {}, description: 'List saved video projects.', run: service.list }),
    defineTool({ id: 'project.get', usageNotes: "Use the project ID returned by project.list.", risk: 'read', input: byId, example, description: 'Read a project with its current revision and tracks.', run: service.get }),
    defineTool({ id: 'project.import', usageNotes: "Choose a fresh project ID. Send OTIO document text, not a pathname or URL.", risk: 'write', input: byId.extend({ text: projectText }), example: { ...example, text: blank },
      description: 'Import a supported OpenTimelineIO document without opening its media references.', run: service.importProject }),
    defineTool({ id: 'project.export', usageNotes: "Use the project ID returned by project.list.", risk: 'read', input: byId, example, description: 'Write the project as OpenTimelineIO text.', run: service.exportProject }),
    defineTool({ id: 'project.clip.link', usageNotes: "Use the current revision and zero-based track and item indexes from project.get. Link a Library video ID or use null to unlink.", risk: 'write', input: byId.extend({ revision: z.number().int().nonnegative(),
      track: z.number().int().nonnegative(), item: z.number().int().nonnegative(), assetId: id.nullable() }),
      example: { ...example, revision: 0, track: 0, item: 0, assetId: null },
      description: 'Link a project clip to an existing Library video. Pass null to unlink. Track and item indexes start at zero.', run: service.link }),
  ];
}
