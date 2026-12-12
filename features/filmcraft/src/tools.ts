import { defineTool, exampleId, Refusal, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { concatInput, exportInput, inspectInput, runCommandInput, transcodeInput, trimInput, type FilmFormat, type FilmInput, type FilmInspection } from '../contracts.js';

type FilmPlan = DocumentPlan<FilmInput, FilmFormat>;
type Runtime = DocumentRuntime<FilmInput, undefined, FilmInspection, FilmFormat>;
const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const edit = { risk: 'write', approval: 'agent', usageNotes: 'Creates a new Library video. Follow the job with film.job.get.' } as const;

export function filmTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'film.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Inspect the media properties of a Library video.',
      run: (input, context) => runtime.inspect({ assetIds: [input.assetId], input: undefined }, context) }),
    ...videoTools(runtime),
    defineTool({ ...edit, id: 'film.export', approvalLabel: 'Export a FilmCraft sequence', input: exportInput,
      example: { ...target, format: 'h264' }, description: 'Export a self-contained FilmCraft project or an OpenTimelineIO project with Library-linked clips.',
      run: (input, context) => runtime.queue(planFor(input, 'film.export', 'project'), context) }),
    defineTool({ ...edit, id: 'film.run_command', approvalLabel: 'Run FilmCraft commands', input: runCommandInput,
      example: { ...target, steps: [{ command: 'sequence.settings', params: { name: 'Edit' } }] },
      description: 'Run up to eight catalog commands on a temporary sequence and export a new video.',
      run: (input, context) => runtime.queue(planFor(input, 'film.run_command', 'video'), context) }),
    ...runtime.jobTools(), ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function videoTools(runtime: Runtime) {
  return [
    defineTool({ ...edit, id: 'film.trim', approvalLabel: 'Trim a video with FilmCraft', input: trimInput,
      example: { ...target, startSeconds: 0, endSeconds: 1 }, description: 'Export a time range from a Library video.',
      run: (input, context) => runtime.queue(planFor(input, 'film.trim', 'video'), context) }),
    defineTool({ ...edit, id: 'film.concat', approvalLabel: 'Join videos with FilmCraft', input: concatInput,
      example: { id: target.id, assetIds: [exampleId, '00000000-0000-4000-8000-000000000003'] },
      description: 'Join Library videos in the requested order and export the sequence.',
      run: (input, context) => runtime.queue(planFor(input, 'film.concat', 'video'), context) }),
    defineTool({ ...edit, id: 'film.transcode', approvalLabel: 'Transcode a video with FilmCraft', input: transcodeInput,
      example: { ...target, format: 'h264' }, description: 'Encode a Library video as H.264, ProRes, DNxHR or Motion JPEG.',
      run: (input, context) => runtime.queue(planFor(input, 'film.transcode', 'video'), context) }),
  ];
}

type Request = z.output<typeof trimInput | typeof concatInput | typeof transcodeInput | typeof exportInput | typeof runCommandInput>;
function planFor(input: Request, operation: string, kind: FilmInput['kind']): FilmPlan {
  const assetIds = 'assetIds' in input ? input.assetIds : [input.assetId];
  const [assetId] = assetIds;
  if (!assetId) throw new Refusal('invalid_input', 'Choose at least one source asset.');
  const { id, format = 'h264', stripMetadata, ...request } = input;
  const steps = 'steps' in input ? input.steps : [];
  return { id, assetId, sourceIds: assetIds, operation, suffix: operation.slice('film.'.length).replace('_', '-'),
    format, input: { kind, extension: format === 'h264' ? 'mp4' : 'mov' }, steps, stripMetadata, request: normalize(request) };
}

function normalize(input: Omit<Request, 'id' | 'format' | 'stripMetadata'>) {
  return Object.fromEntries(Object.entries(input).filter(([key]) => !['assetId', 'steps'].includes(key)));
}
