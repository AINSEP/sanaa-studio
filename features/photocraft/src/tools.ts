import { defineTool, exampleId, Refusal, type Contributor, type ModuleImage, type ModuleServices } from '@sanaa/contracts';
import {
  adjustInput, cropInput, exportInput, inspectInput, jobRequest, resizeInput, type AnyCommandInput,
} from '../contracts.js';
import { catalogFor } from './catalog.js';
import { checkSteps, runCommandRequest } from './command-checks.js';
import { commandTools } from './command-tools.js';
import { adjustPlan, catalogPlan, commandPlan, cropPlan, exportPlan, resizePlan, type Plan } from './plan.js';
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
      'photo.list_commands': 'read', 'photo.describe_command': 'read', 'photo.inspect': 'read', 'photo.job.get': 'read', 'photo.job.cancel': 'write',
      'photo.adjust': 'write', 'photo.crop': 'write', 'photo.resize': 'write', 'photo.export': 'write', 'photo.run_command': 'write',
    },
    tools: [...readTools(deps), ...editTools(deps)],
  };
}

function readTools({ engine, services, runner }: Deps) {
  return [
    ...commandTools(engine, signalOf),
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
    defineTool({ id: 'photo.run_command', risk: 'write', approval: 'agent', approvalLabel: 'Run a PhotoCraft command', usageNotes: editNotes + runNotes,
      description: 'Run one typed PhotoCraft command, or up to 8 catalog commands in order, on a Library image.',
      input: runCommandRequest, example: { ...target, command: 'image.adjustments.exposure', params: { exposure: 0.5 } },
      run: (input, context) => 'steps' in input
        ? queueCatalog(deps, context, input)
        : queue(context, { assetId: input.assetId, measured: input.command === 'image.crop' }, image => commandPlan(input, image)) }),
  ];
}

const runNotes = ' Typed commands take {command, params} with the schema photo.describe_command shows. Any other allowed command from'
  + ' photo.list_commands goes in steps: [{command, params}, …] (1 to 8), with params exactly as photo.describe_command documents them.'
  + ' Blocked commands, parameters that name files, folders or links, profiles other than built-in names, sizes over 8192, scales over'
  + ' 1000, more than 2 duplicate steps, and steps over 16 KB (32 KB together) are refused. PhotoCraft checks each'
  + ' parameter and refuses unknown ones. The result keeps the source format unless format is set.';

/** Check catalog steps against the running engine's catalog before queuing; the job then runs on exactly that version. */
async function queueCatalog(deps: Deps, context: { signal?: AbortSignal }, input: AnyCommandInput) {
  const signal = signalOf(context);
  const status = await deps.engine.status(signal);
  if (!status.ready) throw new Refusal('unavailable', status.message);
  const catalog = catalogFor(status.engine.version);
  if (!catalog) throw new Refusal('unavailable', 'Sanaa has not reviewed the commands of PhotoCraft ' + status.engine.version + '. Only typed commands run.');
  checkSteps(input.steps, catalog);
  const image = await deps.services.library.image(input.assetId);
  return deps.runner.start(catalogPlan(input, image, catalog.version), image);
}

/** The engine must be ready and the source an available Library image before anything is queued. */
async function ready(engine: PhotoEngine, services: ModuleServices, required: { assetId: string; signal: AbortSignal }) {
  const status = await engine.status(required.signal);
  if (!status.ready) throw new Refusal('unavailable', status.message);
  return services.library.image(required.assetId);
}

function signalOf(context: { signal?: AbortSignal }) { return context.signal ?? new AbortController().signal; }
