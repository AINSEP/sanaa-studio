import { defineTool, exampleId, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { anyCommandInput, exportInput, inspectInput, type AnimationFormat, type AnimationInput, type AnimationInspection } from '../contracts.js';

type AnimationPlan = DocumentPlan<AnimationInput, AnimationFormat>;
type Runtime = DocumentRuntime<AnimationInput, undefined, AnimationInspection, AnimationFormat>;
const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const edit = { risk: 'write', usageNotes: 'Creates a new Library item. Follow the job with anim.job.get.' } as const;
// Task words a catalog search does not lead to the right command. Names are from the pinned catalog.
const stageNotes = 'Canvas size, frame rate and background are set by doc.set_stage (Document Settings). '
  + 'timeline.insert_frame adds frames and timeline.insert_keyframe adds keyframes.';

export function animationTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'anim.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Inspect the document properties, canvas size, layers, and frame info of a Library AniCraft document without modifying it.\nUse when: Checking frame count, dimensions, layers, or metadata of an AniCraft project before exporting frames/animations or running catalog commands.\nDon\'t use when: Polling an AniCraft job (use anim.job.get instead) or searching available AniCraft commands (use anim.list_commands instead).\nArguments: assetId (UUID of an existing Library AniCraft document).\nReturns: AnimationInspection object with assetId, mime, and details (untrusted engine inspection output from doc.info).\nSide effects: None; read-only inspection that leaves the Library document unchanged.\nFails when: invalid_input if assetId is not a UUID or the asset is not a supported AniCraft document; not_found if assetId is missing from the Library; busy if 2 AniCraft inspections are already running; unavailable if AniCraft is not ready or the module was removed.\nExample requests: "how many frames are in this animation file?"; "inspect the canvas size and layers of my AniCraft document".',
      keywords: ['inspect animation', 'anicraft info', 'frame count', 'check sprite animation'],
      run: (input, context) => runtime.inspect({ assetIds: [input.assetId], input: undefined }, context) }),
    defineTool({ ...edit, id: 'anim.export', input: exportInput,
      example: { ...target, format: 'png', frame: 0 },
      description: 'Queue an AniCraft job that exports a single PNG frame or an animated GIF, APNG, or WebP from a Library AniCraft document.\nUse when: Rendering a still frame as PNG or exporting an animated frame range as GIF, APNG, or WebP with optional scale, loop count, and background visibility.\nDon\'t use when: Modifying frames, layers, or animation data inside an editable AniCraft file (use anim.run_command instead) or checking frame numbers first (use anim.inspect instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library AniCraft document), format ("png", "gif", "apng", or "webp"), optional stripMetadata (boolean), optional scale (> 0 and <= 4); for "png" optional frame (0-based integer) and background (boolean); for "gif" optional from/to (0-based integers, from <= to) and loop (boolean); for "apng"/"webp" optional from/to (from <= to), loop (boolean or integer 0–65535), and background (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with anim.job.get.\nSide effects: Queues an asynchronous job that saves a new PNG, GIF, or WebP Library asset and never modifies the source AniCraft document.\nFails when: invalid_input if to < from, scale is outside (0, 4], format-specific fields do not match the chosen format, or id equals assetId; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 AniCraft jobs are active; unavailable if AniCraft is unavailable or removed.\nExample requests: "export frame 0 of this animation as a 2x PNG"; "save frames 0 to 15 of my AniCraft file as a looping GIF".',
      keywords: ['export animation', 'render gif apng', 'export sprite frame', 'anicraft to webp'],
      run: (input, context) => runtime.queue(exportPlan(input), context) }),
    defineTool({ ...edit, id: 'anim.run_command', input: anyCommandInput, usageNotes: edit.usageNotes + ' ' + stageNotes,
      example: { ...target, steps: [{ command: 'doc.info', params: {} }] },
      description: 'Queue an AniCraft job that runs 1 to 8 ordered catalog commands on a Library AniCraft document and saves a new editable .anicraft copy.\nUse when: Editing frames, layers, cels, or drawing operations discovered via anim.list_commands and anim.describe_command.\nDon\'t use when: Searching for command IDs (use anim.list_commands instead), reading parameter docs (use anim.describe_command instead), inspecting read-only document info (use anim.inspect instead), or rendering PNG/GIF/APNG/WebP output (use anim.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library AniCraft document), steps (1–8 objects of { command, params } where command is a dot-separated lowercase ID matching ^[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)+$; only exact text keys accept literal paths/links), optional videoAssetId (UUID of a Library MP4, MOV or WebM video; required for file.import_video and file.video_info, which then take no path, and refused without them), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput (step text output once finished), resultAssetIds, notices, message, errorId, and updatedAt; poll id with anim.job.get.\nSide effects: Queues an asynchronous job that saves a new editable .anicraft Library document and never modifies the source document.\nFails when: invalid_input if command IDs are malformed, steps fail hygiene checks, exceed 8 steps, or id equals assetId; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 AniCraft jobs are active; unavailable if AniCraft is unavailable or removed. A video import also needs FFmpeg installed (media.ffmpeg.install) on macOS; file.export_video is not available yet, and an ffmpeg parameter is always refused.\nExample requests: "add a new animation frame using an AniCraft command"; "run a sequence of AniCraft catalog edits on this sprite".',
      keywords: ['run anicraft command', 'edit animation frames', 'sprite catalog steps', 'modify anicraft'],
      run: ({ id, assetId, videoAssetId, steps, stripMetadata }, context) => runtime.queue({ id, assetId,
        sourceIds: videoAssetId ? [assetId, videoAssetId] : [assetId], operation: 'anim.run_command',
        suffix: 'edit', format: 'anicraft', input: { kind: 'project', extension: 'anicraft' }, steps, stripMetadata, request: {} }, context) }),
    ...runtime.jobTools(), ...runtime.catalogTools({ hint: stageNotes }),
  ];
  return { tools, derived: toolRisks(tools) };
}

function exportPlan({ id, assetId, format, stripMetadata, ...request }: z.output<typeof exportInput>): AnimationPlan {
  return { id, assetId, sourceIds: [assetId], operation: 'anim.export', suffix: 'export', format,
    input: { kind: 'project', extension: format === 'apng' ? 'png' : format }, steps: [], stripMetadata, request };
}
