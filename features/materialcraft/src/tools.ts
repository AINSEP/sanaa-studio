import { Refusal, type ModuleAsset, defineTool } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import { type MaterialEdit, type MaterialInspect, materialToolContracts } from '../contracts.js';
import catalog from '../catalog/0.5.0.json' with { type: 'json' };
import unavailable from '../catalog/0.5.0.unavailable.json' with { type: 'json' };

export const materialCatalog = createCatalogs('materialcraft-cli', [catalog], [unavailable]).listingFor(catalog.version);
type Work = DocumentRuntime<MaterialEdit, MaterialInspect, { text: string }>;
const editNotes = 'Files new Library assets. Follow the returned job with material.job.get.';

export function materialTools(runtime: Work) {
  const tools = [
    ...runtime.jobTools(),
    ...runtime.catalogTools(),
    defineTool({
      ...materialToolContracts.inspect, id: 'material.inspect',
      description: 'Inspect a MaterialCraft Library package (.mcraft or .sbs), optionally targeting a specific graph by index or name.\nUse when: Listing graphs, nodes, parameters, or bakeable outputs of a MaterialCraft package before baking maps or running catalog commands.\nDon\'t use when: Polling a MaterialCraft job (use material.job.get instead) or searching available MaterialCraft commands (use material.list_commands instead).\nArguments: assetId (UUID of an existing MaterialCraft .mcraft or .sbs Library package), optional graph (0-based graph integer index or selector name up to 256 chars without hidden characters or host paths).\nReturns: Object with text (untrusted engine inspection output from the material package).\nSide effects: None; read-only inspection that leaves the Library package unchanged.\nFails when: invalid_input if assetId is not a UUID, the asset is not a .mcraft/.sbs MaterialCraft package, or graph fails validation; not_found if assetId is missing from the Library; busy if 2 MaterialCraft inspections are already running; unavailable if MaterialCraft is not ready or the module was removed.\nExample requests: "inspect the graphs and outputs in this material package"; "check what texture maps are defined in graph 0".',
      keywords: ['inspect material', 'list material graphs', 'check pbr outputs', 'mcraft sbs info'],
      run: ({ assetId, ...scope }, context) => runtime.inspect({ assetIds: [assetId], input: scope }, context),
    }),
    ...writes(runtime),
  ];
  return { tools, derived: toolRisks(tools) };
}

function writes(runtime: Work) {
  return [
    defineTool({
      ...materialToolContracts.generate, id: 'material.generate', input: materialToolContracts.generate.input,
      usageNotes: editNotes + ' To work on it in the editor page, open the result with material.document.open: unlike a package from the editor’s own New, it can be saved.',
      description: 'Queue a MaterialCraft job that creates a brand-new editable MaterialCraft (.mcraft) package from an empty, PBR, or Atomics template.\nUse when: Starting a new procedural material package from scratch at a power-of-two resolution.\nDon\'t use when: Editing an existing material package (use material.run_command instead) or baking texture maps from an existing package (use material.export instead).\nArguments: id (fresh UUID for the job and new Library asset), template ("empty", "pbr", or "atomics"), optional name (graph selector name up to 256 chars without hidden characters or host paths; also the Library file name, as <name>.mcraft), optional size and height (power-of-two integers from 16 to 8192), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId (null), operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with material.job.get.\nSide effects: Queues an asynchronous job that creates a new .mcraft Library asset.\nFails when: invalid_input if template is invalid, size or height is not a power of two in 16–8192, or name fails hygiene checks; conflict if id was already used for a different job; busy if 8 MaterialCraft jobs are active; unavailable if MaterialCraft is unavailable or removed.\nExample requests: "create a new 1024px PBR material package"; "generate an empty MaterialCraft graph named Brick".',
      keywords: ['create material', 'generate pbr graph', 'new mcraft package', 'procedural texture template'],
      run: ({ id, stripMetadata, ...settings }, context) => runtime.queue(plan('material.generate', { id, assetId: null, stripMetadata }, { kind: 'generate', settings }), context),
    }),
    defineTool({
      ...materialToolContracts.export, id: 'material.export', input: materialToolContracts.export.input,
      usageNotes: editNotes + ' The Library accepts PNG, JPEG and WebP maps.',
      description: 'Queue a MaterialCraft job that bakes graph outputs from a MaterialCraft package (.mcraft or .sbs) into new Library texture images.\nUse when: Exporting baked texture maps (such as baseColor, normal, roughness) as PNG, JPEG, or WebP images at a chosen bit depth, resolution, and color space.\nDon\'t use when: Creating a new editable material package from a template (use material.generate instead), modifying nodes inside a package (use material.run_command instead), or listing available graph output names first (use material.inspect instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source .mcraft/.sbs Library package), optional graph (0-based index or selector name), optional format ("png", "jpg", or "webp", default "png"; tga/bmp/exr/hdr are rejected by the Library), optional depth (8, 16, or 32), optional size (integer 16–8192 or [width, height] tuple), optional outputs (non-empty array of output selector names), optional colorSpaces (map of output selector to "srgb", "linear", or "raw"), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds (IDs of all baked map images), notices, message, errorId, and updatedAt; poll id with material.job.get.\nSide effects: Queues an asynchronous job that saves 1 to 64 baked Library image assets and never modifies the source package.\nFails when: invalid_input if format is not png/jpg/webp, size/depth/outputs/colorSpaces are invalid, id equals assetId, or source is not a .mcraft/.sbs package; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 MaterialCraft jobs are active; unavailable if MaterialCraft is unavailable or removed.\nExample requests: "bake 8-bit PNG texture maps from this material"; "export baseColor and normal maps as WebP at 2048px".',
      keywords: ['bake material maps', 'export pbr textures', 'render material outputs', 'texture maps png'],
      run: ({ id, assetId, stripMetadata, format = 'png', ...options }, context) => {
        if (format !== 'png' && format !== 'jpg' && format !== 'webp') {
          throw new Refusal('invalid_input', 'Choose PNG, JPEG or WebP for Library material maps.');
        }
        return runtime.queue(plan('material.export', { id, assetId, stripMetadata }, { kind: 'bake', settings: { ...options, format } }), context);
      },
    }),
    defineTool({
      ...materialToolContracts.runCommand, id: 'material.run_command', input: materialToolContracts.runCommand.input,
      usageNotes: editNotes + ' Use material.list_commands to find IDs and parameters.',
      description: 'Queue a MaterialCraft job that applies 1 to 8 ordered catalog commands to a MaterialCraft package and saves a new editable .mcraft copy.\nUse when: Adding nodes, connections, comments, or parameter edits to an existing .mcraft or .sbs package using commands found via material.list_commands and material.describe_command.\nDon\'t use when: Searching for command IDs (use material.list_commands instead), reading parameter docs (use material.describe_command instead), creating a brand-new package from a template (use material.generate instead), or baking texture images (use material.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source .mcraft/.sbs Library package), steps (1–8 objects of { command, params }; only exact text keys accept literal paths/links), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput (step text output once finished), resultAssetIds, notices, message, errorId, and updatedAt; poll id with material.job.get.\nSide effects: Queues an asynchronous job that saves a new editable .mcraft Library asset and never modifies the source package.\nFails when: invalid_input if steps fail hygiene checks, exceed 8 steps, id equals assetId, or source is not a .mcraft/.sbs package; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 MaterialCraft jobs are active; unavailable if MaterialCraft is unavailable or removed.\nExample requests: "add a graph comment to this MaterialCraft package"; "run MaterialCraft commands to edit nodes in my material".',
      keywords: ['run materialcraft command', 'edit material graph', 'modify pbr nodes', 'material catalog steps'],
      run: ({ id, assetId, stripMetadata, steps }, context) => runtime.queue(plan('material.run_command', { id, assetId, stripMetadata }, { kind: 'edit', steps }), context),
    }),
  ];
}

function plan(operation: string, target: { id: string; assetId: string | null; stripMetadata?: boolean }, input: MaterialEdit): DocumentPlan<MaterialEdit> {
  const format = input.kind === 'bake' ? input.settings.format : 'mcraft';
  const steps = input.kind === 'edit' ? input.steps : [];
  const request = 'settings' in input ? input.settings : {};
  return { ...target, input, operation, request, steps, format, suffix: 'material' };
}

export function materialSource(asset: ModuleAsset) {
  if (asset.mime !== 'application/x-craft-project' || !/\.(?:mcraft|sbs)$/i.test(asset.name)) throw new Refusal('invalid_input', 'Choose a MaterialCraft package from the Library.');
}
