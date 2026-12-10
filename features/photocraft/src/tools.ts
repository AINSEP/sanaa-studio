import { defineTool, exampleId, Refusal, type Contributor, type ModuleImage, type ModuleServices } from '@sanaa/contracts';
import { z } from 'zod';
import {
  adjustInput, commandIds, commandLabels, commandParams, cropInput, exportInput, inspectInput, jobRequest, resizeInput, runCommandInput,
} from '../contracts.js';
import { adjustPlan, commandPlan, cropPlan, exportPlan, resizePlan, type Plan } from './plan.js';
import type { PhotoEngine } from './ports.js';
import type { createPhotoRunner } from './runner.js';

type Deps = { engine: PhotoEngine; services: ModuleServices; runner: ReturnType<typeof createPhotoRunner> };
const otherId = '00000000-0000-4000-8000-000000000002';
const target = { id: otherId, assetId: exampleId };
const editNotes = 'Creates a new Library image and never changes the source. Returns a queued job; follow it with photo.job.get. '
  + 'Agent requests wait for the owner to approve them.';

/**
 * PhotoCraft's tools. Writes validate against the source image, check that the engine is ready, queue a job and return
 * it at once; the engine runs outside the dispatcher's write lane. Agents need the owner's approval for every write,
 * while the owner's own Apply click in Studio runs directly.
 */
export function photoTools(deps: Deps): Contributor {
  return {
    derived: {
      'photo.list_commands': 'read', 'photo.inspect': 'read', 'photo.job.get': 'read', 'photo.job.cancel': 'write',
      'photo.adjust': 'write', 'photo.crop': 'write', 'photo.resize': 'write', 'photo.export': 'write', 'photo.run_command': 'write',
    },
    tools: [...readTools(deps), ...editTools(deps)],
  };
}

function readTools({ engine, services, runner }: Deps) {
  return [
    defineTool({ id: 'photo.list_commands', risk: 'read', description: 'List the PhotoCraft commands photo.run_command accepts, with parameter schemas and whether the engine is ready.',
      input: z.strictObject({}), example: {}, run: async (_, context) => ({
        status: await engine.status(signalOf(context)),
        commands: commandIds.map(id => ({ id, label: commandLabels[id], params: z.toJSONSchema(commandParams[id], { io: 'input' }) })),
      }) }),
    defineTool({ id: 'photo.inspect', risk: 'read', description: 'Read a Library image\'s pixel size through PhotoCraft without changing it.',
      input: inspectInput, example: { assetId: exampleId }, run: async (input, context) => {
        const image = await ready(engine, services, { assetId: input.assetId, signal: signalOf(context) });
        const size = await engine.inspect({ source: { path: image.path, mime: image.mime }, signal: signalOf(context) });
        return { assetId: image.assetId, mime: image.mime, ...size };
      } }),
    defineTool({ id: 'photo.job.get', risk: 'read', description: 'Get a PhotoCraft edit job and the new asset it created.',
      input: jobRequest, example: { id: otherId }, run: input => runner.get(input.id) }),
    defineTool({ id: 'photo.job.cancel', risk: 'write', description: 'Cancel a queued or running PhotoCraft edit.',
      input: jobRequest, example: { id: otherId }, run: input => runner.cancel(input.id) }),
  ];
}

function editTools(deps: Deps) {
  /** `measured` plans check coordinates, so they get the size the engine sees, which may differ from the stored one for EXIF-rotated photos. */
  const queue = async (context: { signal?: AbortSignal }, { assetId, measured = false }: { assetId: string; measured?: boolean }, build: (image: ModuleImage) => Plan) => {
    const signal = signalOf(context);
    const stored = await ready(deps.engine, deps.services, { assetId, signal });
    const image = measured ? { ...stored, ...await deps.engine.inspect({ source: { path: stored.path, mime: stored.mime }, signal }) } : stored;
    return deps.runner.start(build(image), image);
  };
  return [
    defineTool({ id: 'photo.adjust', risk: 'write', approval: 'agent', approvalLabel: 'Apply photo adjustments', usageNotes: editNotes,
      description: 'Apply brightness, contrast and saturation to a Library image as one edit.',
      input: adjustInput, example: { ...target, brightness: 10, contrast: 5, saturation: -20 },
      run: (input, context) => queue(context, { assetId: input.assetId }, image => adjustPlan(input, image)) }),
    defineTool({ id: 'photo.crop', risk: 'write', approval: 'agent', approvalLabel: 'Crop a photo', usageNotes: editNotes,
      description: 'Crop a Library image to a rectangle in its source pixel coordinates.',
      input: cropInput, example: { ...target, x: 0, y: 0, width: 640, height: 480 },
      run: (input, context) => queue(context, { assetId: input.assetId, measured: true }, image => cropPlan(input, image)) }),
    defineTool({ id: 'photo.resize', risk: 'write', approval: 'agent', approvalLabel: 'Resize a photo', usageNotes: editNotes,
      description: 'Resize a Library image to exact pixel dimensions, up to 8192 pixels a side.',
      input: resizeInput, example: { ...target, width: 1280, height: 720 },
      run: (input, context) => queue(context, { assetId: input.assetId }, image => resizePlan(input, image)) }),
    defineTool({ id: 'photo.export', risk: 'write', approval: 'agent', approvalLabel: 'Export a photo', usageNotes: editNotes,
      description: 'Save a Library image as a new PNG, JPEG or WebP image.',
      input: exportInput, example: { ...target, format: 'webp', quality: 85 },
      run: (input, context) => queue(context, { assetId: input.assetId }, () => exportPlan(input)) }),
    defineTool({ id: 'photo.run_command', risk: 'write', approval: 'agent', approvalLabel: 'Run a PhotoCraft command', usageNotes: editNotes
      + ' Only commands from photo.list_commands are accepted, each with its own parameters.',
      description: 'Run one allowed PhotoCraft command on a Library image.',
      input: runCommandInput, example: { ...target, command: 'image.adjustments.exposure', params: { exposure: 0.5 } },
      run: (input, context) => queue(context, { assetId: input.assetId, measured: input.command === 'image.crop' }, image => commandPlan(input, image)) }),
  ];
}

/** The engine must be ready and the source an available Library image before anything is queued. */
async function ready(engine: PhotoEngine, services: ModuleServices, required: { assetId: string; signal: AbortSignal }) {
  const status = await engine.status(required.signal);
  if (!status.ready) throw new Refusal('unavailable', status.message);
  return services.library.image(required.assetId);
}

function signalOf(context: { signal?: AbortSignal }) { return context.signal ?? new AbortController().signal; }
