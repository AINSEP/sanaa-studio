import { defineTool, exampleId, Refusal, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { concatInput, exportInput, inspectInput, runCommandInput, transcodeInput, trimInput, type FilmFormat, type FilmInput, type FilmInspection } from '../contracts.js';

type FilmPlan = DocumentPlan<FilmInput, FilmFormat>;
type Runtime = DocumentRuntime<FilmInput, undefined, FilmInspection, FilmFormat>;
const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const edit = { risk: 'write', usageNotes: 'Creates a new Library video. Follow the job with film.job.get.' } as const;

export function filmTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'film.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Inspect the media properties of a Library video through FilmCraft without modifying it.\nUse when: Checking a video\'s codec, duration, frame rate, resolution, or stream details before trimming, joining, transcoding, or running commands.\nDon\'t use when: Polling a FilmCraft edit job (use film.job.get instead) or listing available FilmCraft commands (use film.list_commands instead).\nArguments: assetId (UUID of an existing Library video asset).\nReturns: FilmInspection object with assetId, mime, and details (engine media properties text).\nSide effects: None; read-only inspection that leaves the Library asset unchanged.\nFails when: invalid_input if assetId is not a UUID or the asset is not a supported source; not_found if assetId is missing from the Library; busy if 2 FilmCraft inspections are already running; unavailable if FilmCraft is not ready or the module was removed.\nExample requests: "inspect this video\'s resolution and frame rate"; "check the media details of this clip".',
      keywords: ['inspect video', 'video metadata', 'media properties', 'check clip specs'],
      run: (input, context) => runtime.inspect({ assetIds: [input.assetId], input: undefined }, context) }),
    ...videoTools(runtime),
    defineTool({ ...edit, id: 'film.export', input: exportInput,
      example: { ...target, format: 'h264' },
      description: 'Queue a FilmCraft job that exports a self-contained FilmCraft project or an OpenTimelineIO project with Library-linked clips to a new video.\nUse when: Rendering a FilmCraft or OpenTimelineIO project timeline (optionally choosing sequence index, export range, format, dimensions, fps, bitrate, quality, or audio) into a Library MP4 or MOV video.\nDon\'t use when: Re-encoding a single video file (use film.transcode instead), cutting a single video clip (use film.trim instead), or joining multiple standalone videos (use film.concat instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of the Library project asset), format (h264 -> mp4, or prores/dnxhr/mjpeg -> mov), optional width and height (integers 1–8192), optional fps (> 0), optional bitrateKbps (positive uint32), optional quality (integer 0–100), optional audio (boolean), optional sequence (positive integer), optional range ("entire", "inOut", "workArea", or "custom" with startSeconds >= 0 and endSeconds > startSeconds), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with film.job.get.\nSide effects: Queues an asynchronous job that creates a new Library video and never modifies the source project or linked clips.\nFails when: invalid_input if format/encoding/range parameters are invalid, endSeconds <= startSeconds, id matches a source assetId, or over 100 linked Library assets are referenced; not_found if assetId or a linked clip is missing; conflict if id was already used for a different job; busy if 8 FilmCraft jobs are active; unavailable if FilmCraft is unavailable or removed.\nExample requests: "export this FilmCraft project as H.264 MP4"; "render the work area of my timeline to ProRes".',
      keywords: ['export timeline', 'render filmcraft project', 'export otio sequence', 'render video project'],
      run: (input, context) => runtime.queue(planFor(input, 'film.export', 'project'), context) }),
    defineTool({ ...edit, id: 'film.run_command', input: runCommandInput,
      example: { ...target, steps: [{ command: 'sequence.settings', params: { name: 'Edit' } }] },
      description: 'Queue a FilmCraft job that runs 1 to 8 catalog commands on a temporary sequence created from a Library video and exports a new video.\nUse when: Applying advanced FilmCraft sequence or clip commands discovered via film.list_commands and film.describe_command.\nDon\'t use when: Searching for commands (use film.list_commands instead), reading a command\'s parameter docs (use film.describe_command instead), or doing standard trimming, concatenation, transcoding, or project export (use film.trim, film.concat, film.transcode, or film.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library video), steps (1–8 objects of { command, params }), optional format (h264/prores/dnxhr/mjpeg, default h264), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput (step text output once finished), resultAssetIds, notices, message, errorId, and updatedAt; poll id with film.job.get.\nSide effects: Queues an asynchronous job that saves a new exported Library video (MP4 for h264, MOV otherwise) without modifying the source video.\nFails when: invalid_input if steps fail hygiene checks, exceed 8 steps, id equals assetId, or inputs fail validation; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 FilmCraft jobs are active; unavailable if FilmCraft is unavailable or removed.\nExample requests: "run a FilmCraft sequence command on this video"; "apply a chain of FilmCraft catalog steps and export".',
      keywords: ['run filmcraft command', 'video catalog steps', 'advanced video edit', 'sequence command'],
      run: (input, context) => runtime.queue(planFor(input, 'film.run_command', 'video'), context) }),
    ...runtime.jobTools(), ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function videoTools(runtime: Runtime) {
  return [
    defineTool({ ...edit, id: 'film.trim', input: trimInput,
      example: { ...target, startSeconds: 0, endSeconds: 1 },
      description: 'Queue a FilmCraft job that exports a time range from a Library video as a new video.\nUse when: Cutting a clip down to a start and end timestamp in seconds.\nDon\'t use when: Joining multiple clips together (use film.concat instead), changing resolution/fps/bitrate/audio without trimming (use film.transcode instead), or exporting a custom range from a FilmCraft project file (use film.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library video), startSeconds (number >= 0), endSeconds (number strictly greater than startSeconds), optional format (h264/prores/dnxhr/mjpeg, default h264), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with film.job.get.\nSide effects: Queues an asynchronous job that saves a new trimmed Library video (MP4 for h264, MOV otherwise) and never modifies the source video.\nFails when: invalid_input if endSeconds <= startSeconds, startSeconds < 0, id equals assetId, or format is invalid; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 FilmCraft jobs are active; unavailable if FilmCraft is unavailable or removed.\nExample requests: "trim this video from 5 seconds to 20 seconds"; "cut out the first minute of my clip".',
      keywords: ['trim video', 'cut video clip', 'slice video range', 'shorten video'],
      run: (input, context) => runtime.queue(planFor(input, 'film.trim', 'video'), context) }),
    defineTool({ ...edit, id: 'film.concat', input: concatInput,
      example: { id: target.id, assetIds: [exampleId, '00000000-0000-4000-8000-000000000003'] },
      description: 'Queue a FilmCraft job that joins 2 to 32 Library videos end-to-end in order and exports a new video.\nUse when: Concatenating multiple standalone video clips into a single continuous video.\nDon\'t use when: Cutting a time range from one clip (use film.trim instead), re-encoding one clip (use film.transcode instead), or exporting an existing project timeline (use film.export instead).\nArguments: id (fresh UUID distinct from every assetId), assetIds (array of 2–64 (default limit) Library video UUIDs in playback order), optional format (h264/prores/dnxhr/mjpeg, default h264), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with film.job.get.\nSide effects: Queues an asynchronous job that saves a new joined Library video (MP4 for h264, MOV otherwise) and never modifies the source clips.\nFails when: invalid_input if assetIds has fewer than 2 or more than 64 entries (default limit), id matches any assetId, or format is invalid; not_found if any source assetId is missing; conflict if id was already used for a different job; busy if 8 FilmCraft jobs are active; unavailable if FilmCraft is unavailable or removed.\nExample requests: "stitch these three video clips together in order"; "combine two videos into one MP4".',
      keywords: ['join videos', 'concat clips', 'stitch videos', 'merge video files'],
      run: (input, context) => runtime.queue(planFor(input, 'film.concat', 'video'), context) }),
    defineTool({ ...edit, id: 'film.transcode', input: transcodeInput,
      example: { ...target, format: 'h264' },
      description: 'Queue a FilmCraft job that re-encodes a Library video to H.264, ProRes, DNxHR, or Motion JPEG with optional resolution, frame rate, bitrate, quality, and audio settings.\nUse when: Converting a single video\'s codec, container (MP4/MOV), dimensions, fps, bitrate, quality, or stripping audio.\nDon\'t use when: Exporting a FilmCraft or OpenTimelineIO project file (use film.export instead), cutting a time range (use film.trim instead), or joining multiple clips (use film.concat instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library video), format (h264 -> mp4, or prores/dnxhr/mjpeg -> mov), optional width and height (integers 1–8192), optional fps (> 0), optional bitrateKbps (positive uint32), optional quality (integer 0–100), optional audio (boolean), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with film.job.get.\nSide effects: Queues an asynchronous job that creates a new re-encoded Library video and leaves the source video unchanged.\nFails when: invalid_input if format or encoding parameters are out of range or id equals assetId; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 FilmCraft jobs are active; unavailable if FilmCraft is unavailable or removed.\nExample requests: "convert this video to ProRes"; "re-encode my clip as 1080p H.264 without audio".',
      keywords: ['transcode video', 'convert video codec', 're-encode clip', 'h264 prores'],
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
