import { defineTool, exampleId, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { anyCommandInput, applyInput, exportInput, inspectInput, type LightFormat, type LightInspection } from '../contracts.js';

const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const values = { 'light.exposure': 0.5 };
const jobNotes = 'Saves a new Library image. Follow the returned job with light.job.get.';
type Runtime = DocumentRuntime<null, string, LightInspection, LightFormat>;

export function lightTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'light.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Read the oriented pixel dimensions and MIME type of a Library photo through LightCraft without modifying it.\nUse when: Checking a photo\'s oriented width and height before developing, exporting with a long-edge cap, or running LightCraft commands.\nDon\'t use when: Polling a LightCraft job (use light.job.get instead) or searching available LightCraft commands (use light.list_commands instead).\nArguments: assetId (UUID of an existing Library photo asset).\nReturns: LightInspection object with assetId, mime, width, and height (oriented pixel dimensions).\nSide effects: None; read-only inspection that leaves the Library photo unchanged.\nFails when: invalid_input if assetId is not a UUID or the asset is not a supported photo; not_found if assetId is missing from the Library; busy if 2 LightCraft inspections are already running; unavailable if LightCraft is not ready or the module was removed.\nExample requests: "check the oriented size of this photo in LightCraft"; "how many pixels wide and tall is this photo?".',
      keywords: ['inspect photo lightcraft', 'oriented dimensions', 'photo size', 'check image resolution'],
      run: ({ assetId }, context) => runtime.inspect({ assetIds: [assetId], input: assetId }, context) }),
    ...writeTools(runtime),
    ...runtime.jobTools(),
    ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function writeTools(runtime: Runtime) {
  return [
    defineTool({ id: 'light.apply', risk: 'write',
      input: applyInput, example: { ...target, values },
      description: 'Queue a LightCraft job that develops a Library photo with tone and color controls and saves a new PNG copy.\nUse when: Adjusting exposure, contrast, highlights, shadows, whites, blacks, vibrance, or saturation using LightCraft\'s develop pipeline.\nDon\'t use when: Exporting to JPEG/WebP or resizing by long edge without developing (use light.export instead), running other LightCraft catalog commands (use light.run_command instead), or applying quick PhotoCraft brightness/contrast/saturation (use photo.adjust instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library photo), values (object with at least one control: light.exposure from -5 to 5; light.contrast, light.highlights, light.shadows, light.whites, light.blacks, color.vibrance, color.saturation each from -100 to 100), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with light.job.get.\nSide effects: Queues an asynchronous job that saves a new developed PNG in the Library and never modifies the source photo.\nFails when: invalid_input if no develop control is set, any value is out of range, unknown keys are supplied, or id equals assetId; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 LightCraft jobs are active; unavailable if LightCraft is unavailable or removed.\nExample requests: "raise the exposure by 0.5 and recover highlights on this photo"; "boost shadows and vibrance in LightCraft".',
      keywords: ['develop photo', 'exposure highlights shadows', 'lightcraft tone', 'color grade photo'],
      usageNotes: jobNotes, run: ({ id, assetId, values: controls, stripMetadata }, context) => runtime.queue({
        id, assetId, operation: 'light.apply', suffix: 'developed', format: 'png', input: null, stripMetadata,
        steps: [{ command: 'develop.set', params: { values: controls } }], request: { values: controls },
      }, context) }),
    defineTool({ id: 'light.export', risk: 'write',
      input: exportInput, example: { ...target, format: 'png', longEdge: 800 },
      description: 'Queue a LightCraft job that exports a Library photo as a new PNG, JPEG, or WebP image with optional long-edge scaling and quality.\nUse when: Saving a photo through LightCraft in png, jpeg, or webp format, optionally constraining its longest side in pixels or setting JPEG/WebP quality.\nDon\'t use when: Adjusting exposure, highlights, shadows, or color controls (use light.apply instead), resizing to exact width and height regardless of aspect ratio (use photo.resize instead), or running custom LightCraft commands (use light.run_command instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library photo), format ("png", "jpeg", or "webp"), optional quality (integer 1–100; defaults to 90 for jpeg/webp and omitted for png), optional longEdge (integer 0–8192 pixels; 0 keeps full size, default 0), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with light.job.get.\nSide effects: Queues an asynchronous job that saves a new exported Library image and never modifies the source photo.\nFails when: invalid_input if format, quality, or longEdge is out of range or id equals assetId; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 LightCraft jobs are active; unavailable if LightCraft is unavailable or removed.\nExample requests: "export this photo as an 800px PNG in LightCraft"; "save my photo as a WebP at 90 quality".',
      keywords: ['export lightcraft photo', 'resize long edge', 'save photo webp jpeg', 'lightcraft export'],
      usageNotes: jobNotes, run: (input, context) => runtime.queue(exportPlan(input), context) }),
    defineTool({ id: 'light.run_command', risk: 'write',
      input: anyCommandInput, example: { ...target, steps: [{ command: 'develop.set', params: { values } }] },
      description: 'Queue a LightCraft job that runs 1 to 8 ordered LightCraft catalog commands on a Library photo and renders a new Library image.\nUse when: Executing LightCraft presets, curves, white balance, sharpening, or multi-step develop pipelines discovered via light.list_commands and light.describe_command.\nDon\'t use when: Searching for command IDs (use light.list_commands instead), reading parameter docs (use light.describe_command instead), or applying standard exposure/tone controls or plain format exports (use light.apply or light.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library photo), steps (1–8 objects of { command, params }; only exact text keys accept literal paths/links, and size keys including edge are bounded), optional format ("png", "jpeg", or "webp"; default "png"), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput (step text output once finished), resultAssetIds, notices, message, errorId, and updatedAt; poll id with light.job.get.\nSide effects: Queues an asynchronous job that saves a new rendered Library image and never modifies the source photo.\nFails when: invalid_input if steps fail hygiene checks, exceed 8 steps, id equals assetId, or format is invalid; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 LightCraft jobs are active; unavailable if LightCraft is unavailable or removed.\nExample requests: "run a LightCraft command sequence to adjust white balance and export JPEG"; "apply custom LightCraft develop steps to this photo".',
      keywords: ['run lightcraft command', 'photo develop pipeline', 'lightcraft catalog steps', 'advanced photo develop'],
      usageNotes: jobNotes + ' Use light.describe_command for parameters. Only the exact text key accepts literal paths or links.',
      run: ({ id, assetId, steps, format = 'png', stripMetadata }, context) => runtime.queue({
        id, assetId, operation: 'light.run_command', suffix: 'lightcraft', format, steps, request: { steps, format }, input: null, stripMetadata,
      }, context) }),
  ];
}

function exportPlan({ id, assetId, format, longEdge = 0, quality, stripMetadata }: z.output<typeof exportInput>): DocumentPlan<null, LightFormat> {
  const params = { format, longEdge, ...(format === 'png' ? {} : { quality: quality ?? 90 }) };
  return { id, assetId, format, operation: 'light.export', suffix: 'exported', input: null, stripMetadata,
    steps: [{ command: 'app.export', params }], request: params };
}
