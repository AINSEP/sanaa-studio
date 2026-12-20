import { captionCues, captionKind, captionTextLimit, defineTool, exampleId, id, pagination, projectText, projectTrack, rationalTime, renderPresetId } from '@sanaa/contracts';
import { z } from 'zod';
import type { ProjectService } from './ports.js';

const byId = z.strictObject({ id });
const example = { id: exampleId };
const blank = '{"OTIO_SCHEMA":"Timeline.1","name":"Project","metadata":{},"global_start_time":null,"tracks":{"OTIO_SCHEMA":"Stack.1","name":"","metadata":{},"markers":[],"effects":[],"source_range":null,"children":[]}}';
const change = byId.extend({ revision: z.number().int().nonnegative() });
const atRevision = { id: exampleId, revision: 0 };
const index = z.number().int().nonnegative();
const locator = z.strictObject({ track: index, item: index });
const position = rationalTime.refine(time => time.value >= 0);
const frame = { value: 12, rate: 24 };
const target = { track: 0, item: 0 };
const editNotes = 'Read project.get for its revision and zero-based track and item indices. Timeline positions are project-relative whole frames.';
function captionTools(service: ProjectService['captions']) {
  return [
    defineTool({ id: 'project.caption.import', usageNotes: "Use the current revision from project.get. File import replaces the full caption track and requires replace: true.", risk: 'write',
      input: change.extend({ kind: captionKind, text: z.string().max(captionTextLimit), replace: z.literal(true) }),
      example: { ...atRevision, kind: 'srt', text: '1\n00:00:00,100 --> 00:00:01,150\nOpening\n', replace: true },
      description: 'Replace the entire caption track with plain SRT or WebVTT. Requires the current revision and explicit replacement.', run: service.importFile }),
    defineTool({ id: 'project.caption.export', usageNotes: "Use the project ID returned by project.list.", risk: 'read', input: byId.extend({ kind: captionKind }),
      example: { ...example, kind: 'vtt' }, description: 'Export saved cues as SRT or WebVTT text.', run: service.exportFile }),
    defineTool({ id: 'project.caption.update', usageNotes: "Use the current revision from project.get. Supply the complete replacement caption track.", risk: 'write', input: change.extend({ cues: captionCues }),
      example: { ...atRevision, cues: [{ startMs: 100, endMs: 1150, text: 'Opening' }] },
      description: 'Save the entire caption cue list at the current project revision.', run: service.update }),
  ];
}
function clipTools(timeline: ProjectService['timeline']) {
  return [
    defineTool({ id: 'project.clip.add', risk: 'write', usageNotes: editNotes,
      input: change.extend({ track: index, at: position, assetId: id, sourceStart: position, duration: rationalTime.refine(time => time.value > 0) }),
      example: { ...atRevision, track: 0, at: frame, assetId: exampleId, sourceStart: { value: 0, rate: 24 }, duration: frame },
      description: 'Place part of a Library video in a gap or at the end of a track.', run: timeline.addClip }),
    defineTool({ id: 'project.clip.move', risk: 'write', usageNotes: editNotes,
      input: change.extend({ from: locator, to: z.strictObject({ track: index, at: position }) }),
      example: { ...atRevision, from: target, to: { track: 0, at: frame } },
      description: 'Move a clip into empty space on a track of the same kind and leave a gap at the source.', run: timeline.moveClip }),
    defineTool({ id: 'project.clip.trim', risk: 'write', usageNotes: editNotes,
      input: change.extend({ ...locator.shape, edge: z.enum(['start', 'end']), at: position }),
      example: { ...atRevision, ...target, edge: 'end', at: frame },
      description: 'Move a clip edge, adjusting the adjacent gap so other clips keep their positions.', run: timeline.trimClip }),
    defineTool({ id: 'project.clip.split', risk: 'write', usageNotes: editNotes,
      input: change.extend({ ...locator.shape, at: position }), example: { ...atRevision, ...target, at: frame },
      description: 'Split a clip at a whole frame strictly inside its timeline range.', run: timeline.splitClip }),
    defineTool({ id: 'project.clip.delete', risk: 'write', approval: 'agent', usageNotes: editNotes,
      input: change.extend({ ...locator.shape, mode: z.enum(['ripple', 'gap']) }), example: { ...atRevision, ...target, mode: 'gap' },
      description: 'Remove a clip and either leave a gap or close the space on its track.', run: timeline.deleteClip }),
  ];
}

function trackAndHistoryTools({ timeline, history }: ProjectService) {
  return [
    defineTool({ id: 'project.track.add', risk: 'write', usageNotes: editNotes,
      input: change.extend({ kind: projectTrack.shape.kind, at: index.optional() }), example: { ...atRevision, kind: 'Audio' },
      description: 'Append a Video or Audio track, or insert it at a zero-based track index.', run: timeline.addTrack }),
    defineTool({ id: 'project.track.remove', risk: 'write', approval: 'agent', usageNotes: editNotes,
      input: change.extend({ track: index }), example: { ...atRevision, track: 0 },
      description: 'Remove a track and all its contents. This edit can be undone.', run: timeline.removeTrack }),
    defineTool({ id: 'project.history.list', risk: 'read', input: byId, example,
      description: 'List saved project edits available to undo or redo, most recent first.', run: history.list }),
    defineTool({ id: 'project.history.step', risk: 'write', usageNotes: 'Use the current revision from project.get.',
      input: change.extend({ direction: z.enum(['undo', 'redo']) }), example: { ...atRevision, direction: 'undo' },
      description: 'Undo or redo one saved edit as a new project revision.', run: history.step }),
  ];
}

export function projectTools(service: ProjectService) {
  return [
    ...captionTools(service.captions),
    ...clipTools(service.timeline),
    ...trackAndHistoryTools(service),
    defineTool({ id: 'project.render', risk: 'write', description: 'Render a saved project revision to MP4 with audio from Audio tracks only.',
      usageNotes: 'Use the current revision. Poll video.job.get with the returned jobId. Captions are saved as a separate SRT asset.',
      input: change.extend({ preset: renderPresetId, burnCaptions: z.boolean().default(false) }),
      example: { ...atRevision, preset: 'landscape-720p', burnCaptions: false }, run: service.render }),
    defineTool({ id: 'project.list', usageNotes: "For the next page, use the last returned item’s ID as after.", risk: 'read', input: z.strictObject(pagination), example: {}, description: 'List saved video projects.', run: service.list }),
    defineTool({ id: 'project.media.links', risk: 'read', input: byId, example,
      description: 'Check which Video and Audio track clips have available Library media.', run: async input => service.mediaLinks(await service.get(input)) }),
    defineTool({ id: 'project.get', usageNotes: "Use the project ID returned by project.list.", risk: 'read', input: byId, example, description: 'Read a project with its current revision and tracks.', run: service.get }),
    defineTool({ id: 'project.import', usageNotes: "Choose a fresh project ID. Send OTIO document text, not a pathname or URL.", risk: 'write', input: byId.extend({ text: projectText }), example: { ...example, text: blank },
      description: 'Import a supported OpenTimelineIO document without opening its media references.', run: service.importProject }),
    defineTool({ id: 'project.export', usageNotes: "Use the project ID returned by project.list.", risk: 'read', input: byId, example, description: 'Write the project as OpenTimelineIO text.', run: service.exportProject }),
    defineTool({ id: 'project.clip.link', usageNotes: "Use the current revision and zero-based track and item indexes from project.get. Link a compatible Library asset ID or use null to unlink.", risk: 'write', input: byId.extend({ revision: z.number().int().nonnegative(),
      track: z.number().int().nonnegative(), item: z.number().int().nonnegative(), assetId: id.nullable() }),
      example: { ...example, revision: 0, track: 0, item: 0, assetId: null },
      description: 'Link a clip to compatible Library media on a Video or Audio track. Pass null to unlink. Track and item indexes start at zero.', run: service.link }),
  ];
}
