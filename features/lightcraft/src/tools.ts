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
      description: 'Read the oriented pixel dimensions of a Library photo in LightCraft.',
      run: ({ assetId }, context) => runtime.inspect({ assetIds: [assetId], input: assetId }, context) }),
    ...writeTools(runtime),
    ...runtime.jobTools(),
    ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function writeTools(runtime: Runtime) {
  return [
    defineTool({ id: 'light.apply', risk: 'write', approval: 'agent', approvalLabel: 'Apply photo adjustments',
      input: applyInput, example: { ...target, values }, description: 'Develop a Library photo with LightCraft controls.',
      usageNotes: jobNotes, run: ({ id, assetId, values: controls, stripMetadata }, context) => runtime.queue({
        id, assetId, operation: 'light.apply', suffix: 'developed', format: 'png', input: null, stripMetadata,
        steps: [{ command: 'develop.set', params: { values: controls } }], request: { values: controls },
      }, context) }),
    defineTool({ id: 'light.export', risk: 'write', approval: 'agent', approvalLabel: 'Export a photo',
      input: exportInput, example: { ...target, format: 'png', longEdge: 800 }, description: 'Export a Library photo as PNG, JPEG or WebP.',
      usageNotes: jobNotes, run: (input, context) => runtime.queue(exportPlan(input), context) }),
    defineTool({ id: 'light.run_command', risk: 'write', approval: 'agent', approvalLabel: 'Run a LightCraft command',
      input: anyCommandInput, example: { ...target, steps: [{ command: 'develop.set', params: { values } }] },
      description: 'Run LightCraft catalog commands in order and render a new Library image.',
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
