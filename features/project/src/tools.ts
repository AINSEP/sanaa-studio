import { captionCues, captionKind, captionTextLimit, defineTool, exampleId, id, pagination, projectText } from '@sanaa/contracts';
import { z } from 'zod';
import type { createProjects } from './service.js';

const byId = z.strictObject({ id });
const example = { id: exampleId };
const blank = '{"OTIO_SCHEMA":"Timeline.1","name":"Project","metadata":{},"global_start_time":null,"tracks":{"OTIO_SCHEMA":"Stack.1","name":"","metadata":{},"markers":[],"effects":[],"source_range":null,"children":[]}}';
const change = byId.extend({ revision: z.number().int().nonnegative() });
const captionChange = { id: exampleId, revision: 0 };
function captionTools(service: ReturnType<typeof createProjects>['captions']) {
  return [
    defineTool({ id: 'project.caption.import', risk: 'write',
      input: change.extend({ kind: captionKind, text: z.string().max(captionTextLimit), replace: z.literal(true) }),
      example: { ...captionChange, kind: 'srt', text: '1\n00:00:00,100 --> 00:00:01,150\nOpening\n', replace: true },
      description: 'Replace the entire caption track with plain SRT or WebVTT. Requires the current revision and explicit replacement.', run: service.importFile }),
    defineTool({ id: 'project.caption.export', risk: 'read', input: byId.extend({ kind: captionKind }),
      example: { ...example, kind: 'vtt' }, description: 'Export saved cues as SRT or WebVTT text.', run: service.exportFile }),
    defineTool({ id: 'project.caption.update', risk: 'write', input: change.extend({ cues: captionCues }),
      example: { ...captionChange, cues: [{ startMs: 100, endMs: 1150, text: 'Opening' }] },
      description: 'Save the entire caption cue list at the current project revision.', run: service.update }),
  ];
}
export function projectTools(service: ReturnType<typeof createProjects>) {
  return [
    ...captionTools(service.captions),
    defineTool({ id: 'project.list', risk: 'read', input: z.strictObject(pagination), example: {}, description: 'List saved video projects.', run: service.list }),
    defineTool({ id: 'project.get', risk: 'read', input: byId, example, description: 'Read a project with its current revision and tracks.', run: service.get }),
    defineTool({ id: 'project.import', risk: 'write', input: byId.extend({ text: projectText }), example: { ...example, text: blank },
      description: 'Import a supported OpenTimelineIO document without opening its media references.', run: service.importProject }),
    defineTool({ id: 'project.export', risk: 'read', input: byId, example, description: 'Write the project as OpenTimelineIO text.', run: service.exportProject }),
    defineTool({ id: 'project.clip.link', risk: 'write', input: byId.extend({ revision: z.number().int().nonnegative(),
      track: z.number().int().nonnegative(), item: z.number().int().nonnegative(), assetId: id.nullable() }),
      example: { ...example, revision: 0, track: 0, item: 0, assetId: null },
      description: 'Link a project clip to an existing Library video. Pass null to unlink. Track and item indexes start at zero.', run: service.link }),
  ];
}
