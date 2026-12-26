import { defineTool, exampleId, Refusal, type ModuleAsset } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import catalog from '../catalog/0.27.0.json' with { type: 'json' };
import unavailable from '../catalog/0.27.0.unavailable.json' with { type: 'json' };
import { convertInput, exportInput, inspectInput, runCommandInput, type VectorEdit, type VectorInspect } from '../contracts.js';

export const vectorCatalog = createCatalogs('vectorcraft-cli', [catalog], [unavailable]).listingFor(catalog.version);
const target = { id: '00000000-0000-4000-8000-000000000002', assetId: exampleId };
type Work = DocumentRuntime<VectorEdit, VectorInspect, { text: string }>;
const editNotes = 'Files a new Library asset. Follow the returned job with vector.job.get.';

export function vectorTools(runtime: Work) {
  const tools = [
    ...runtime.jobTools(),
    ...runtime.catalogTools(),
    defineTool({
      id: 'vector.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId, depth: 1 },
      keywords: ['inspect vector', 'svg artboards', 'vector layers'],
      description: 'Inspect the artboards and object tree of a Library SVG, PDF, or raster asset through VectorCraft.\n'
        + 'Use when: Listing artboards, node IDs, or object hierarchy in a vector or graphic asset before converting, exporting, or editing it.\n'
        + "Don't use when: Discovering VectorCraft command IDs — use vector.list_commands instead; or modifying the artwork — use vector.run_command instead.\n"
        + 'Arguments: assetId (Library UUID of an SVG, PDF, PNG, JPEG, or WebP asset), optional depth, childLimit, ids (up to 10,000 non-negative integers), kind (node kind string without paths/URLs), limit, and offset.\n'
        + 'Returns: Object with text (untrusted engine output describing artboards and objects).\n'
        + 'Side effects: None; read-only inspection in temporary staging.\n'
        + 'Fails when: invalid_input if assetId is not a supported SVG/PDF/PNG/JPEG/WebP or fields fail validation; not_found if assetId does not exist; busy if 2 VectorCraft inspections are already running; unavailable if the module was removed or VectorCraft is not ready.\n'
        + 'Example requests: "list the artboards and shapes in this SVG"; "inspect the objects inside this vector file".',
      run: ({ assetId, ...scope }, context) => runtime.inspect({ assetIds: [assetId], input: scope }, context),
    }),
    ...writes(runtime),
  ];
  return { tools, derived: toolRisks(tools) };
}

function writes(runtime: Work) {
  return [
    defineTool({
      id: 'vector.convert', risk: 'write', input: convertInput, example: { ...target, format: 'svg' },
      usageNotes: editNotes + ' SVG conversion of a raster embeds the raster.',
      keywords: ['convert vector', 'svg to png', 'convert artwork format'],
      description: 'Queue a VectorCraft job to convert a Library SVG, PDF, or raster image into SVG, PNG, or PDF.\n'
        + 'Use when: Converting an artwork or artboard to SVG, PNG, or PDF with default format settings.\n'
        + "Don't use when: Setting format-specific options like PNG scale/background, SVG decimals/outlineText, or includeArtboardFill — use vector.export instead; or editing vector shapes — use vector.run_command instead.\n"
        + 'Arguments: id (fresh job UUID distinct from assetId), assetId (Library SVG, PDF, PNG, JPEG, or WebP UUID), format ("svg", "png", or "pdf"), optional artboard (zero-based index), and optional stripMetadata.\n'
        + 'Returns: DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll vector.job.get until succeeded.\n'
        + 'Side effects: Queues a VectorCraft job that files a new converted Library asset; leaves the source asset unchanged.\n'
        + 'Fails when: invalid_input if id matches assetId or source MIME/arguments are invalid; not_found if assetId does not exist; conflict if id was used for another edit; busy if 8 active jobs are queued; unavailable if VectorCraft is not ready or removed; approval_required if an agent lacks owner approval.\n'
        + 'Example requests: "convert this SVG logo to a PDF"; "turn this vector artwork into a PNG".',
      run: ({ id, assetId, stripMetadata, ...options }, context) => runtime.queue(plan('vector.convert', { id, assetId, stripMetadata }, { options, steps: [] }), context),
    }),
    defineTool({
      id: 'vector.export', risk: 'write', input: exportInput, example: { ...target, format: 'png', scale: 2 },
      usageNotes: editNotes,
      keywords: ['export vector', 'render svg to png', 'export artboard'],
      description: 'Queue a VectorCraft job to export a Library artwork to SVG, PNG, or PDF with format-specific export options.\n'
        + 'Use when: Exporting an SVG, PNG, or PDF with explicit settings such as PNG scale/background, SVG outlineText/decimals, or includeArtboardFill.\n'
        + "Don't use when: Doing a simple format conversion without extra export options — use vector.convert instead; or running drawing/editing steps first — use vector.run_command instead.\n"
        + 'Arguments: id (fresh job UUID distinct from assetId), assetId (Library SVG, PDF, PNG, JPEG, or WebP UUID), format ("svg"|"png"|"pdf"), optional artboard, includeArtboardFill, stripMetadata; plus outlineText/decimals (1–7) for svg, or scale (0.01–64)/background ("transparent"|"white"|"black"|#RRGGBB) for png.\n'
        + 'Returns: DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll vector.job.get for resultAssetIds.\n'
        + 'Side effects: Queues a VectorCraft job that publishes a new exported Library asset; does not alter the source file.\n'
        + 'Fails when: invalid_input if id matches assetId, options mismatch format, or source MIME is unsupported; not_found if assetId is missing; conflict if id was reused for another edit; busy if 8 active jobs are queued; unavailable if VectorCraft is not ready or removed; approval_required if an agent lacks owner approval.\n'
        + 'Example requests: "export this SVG as a 2x transparent PNG"; "save artboard 0 as SVG with outlined text".',
      run: ({ id, assetId, stripMetadata, ...options }, context) => runtime.queue(plan('vector.export', { id, assetId, stripMetadata }, { options, steps: [] }), context),
    }),
    defineTool({
      id: 'vector.run_command', risk: 'write', input: runCommandInput,
      example: { ...target, steps: [{ command: 'shape.rectangle', params: { x: 0, y: 0, width: 100, height: 60 } }] },
      usageNotes: editNotes + ' Use vector.list_commands to find IDs and parameters. The default result is SVG.',
      keywords: ['edit vector', 'run vectorcraft command', 'modify svg shapes'],
      description: 'Queue a VectorCraft job to run 1 to 8 catalog commands on a Library artwork and export the result.\n'
        + 'Use when: Creating or editing vector shapes, paths, styles, or artboards using VectorCraft catalog commands and saving the output to the Library.\n'
        + "Don't use when: Only inspecting an existing vector asset — use vector.inspect instead; converting/exporting without edits — use vector.convert or vector.export instead; or finding command IDs — use vector.list_commands and vector.describe_command instead.\n"
        + 'Arguments: id (fresh job UUID distinct from assetId), assetId (Library SVG, PDF, PNG, JPEG, or WebP UUID), steps (1–8 objects of { command, params } passing hygiene checks), optional format ("svg" default, "png", or "pdf"), and optional stripMetadata.\n'
        + 'Returns: DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll vector.job.get for results.\n'
        + 'Side effects: Queues a VectorCraft job that files a new Library asset; leaves the original asset unmodified.\n'
        + 'Fails when: invalid_input if id matches assetId, steps fail count/hygiene checks, or source MIME is unsupported; not_found if assetId does not exist; conflict if id was used for another edit; busy if 8 active jobs are queued; unavailable if VectorCraft is not ready or removed; approval_required if an agent lacks owner approval.\n'
        + 'Example requests: "add a rectangle shape to this SVG file"; "run VectorCraft path edits and save a new SVG".',
      run: ({ id, assetId, stripMetadata, format = 'svg', steps }, context) => runtime.queue(plan('vector.run_command', { id, assetId, stripMetadata }, { options: { format }, steps }), context),
    }),
  ];
}

function plan(operation: string, target: { id: string; assetId: string; stripMetadata?: boolean }, input: VectorEdit): DocumentPlan<VectorEdit> {
  return { ...target, operation, input, suffix: 'artwork', request: input.options, steps: input.steps, format: input.options.format };
}

export function vectorSource(asset: ModuleAsset) {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf'].includes(asset.mime)) {
    throw new Refusal('invalid_input', 'Choose a Library SVG, PDF, PNG, JPEG or WebP asset.');
  }
}
