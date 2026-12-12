import { defineTool, exampleId, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { anyCommandInput, exportInput, inspectInput, type AnimationFormat, type AnimationInput, type AnimationInspection } from '../contracts.js';

type AnimationPlan = DocumentPlan<AnimationInput, AnimationFormat>;
type Runtime = DocumentRuntime<AnimationInput, undefined, AnimationInspection, AnimationFormat>;
const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const edit = { risk: 'write', approval: 'agent', usageNotes: 'Creates a new Library item. Follow the job with anim.job.get.' } as const;

export function animationTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'anim.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Inspect an AniCraft document from the Library.',
      run: (input, context) => runtime.inspect({ assetIds: [input.assetId], input: undefined }, context) }),
    defineTool({ ...edit, id: 'anim.export', approvalLabel: 'Export an AniCraft animation', input: exportInput,
      example: { ...target, format: 'png', frame: 0 }, description: 'Export a PNG frame or an animated GIF, PNG or WebP from an AniCraft document.',
      run: (input, context) => runtime.queue(exportPlan(input), context) }),
    defineTool({ ...edit, id: 'anim.run_command', approvalLabel: 'Run AniCraft commands', input: anyCommandInput,
      example: { ...target, steps: [{ command: 'doc.info', params: {} }] },
      description: 'Run up to eight catalog commands and save a new editable AniCraft document.',
      run: ({ id, assetId, steps, stripMetadata }, context) => runtime.queue({ id, assetId, sourceIds: [assetId], operation: 'anim.run_command',
        suffix: 'edit', format: 'anicraft', input: { kind: 'project', extension: 'anicraft' }, steps, stripMetadata, request: {} }, context) }),
    ...runtime.jobTools(), ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function exportPlan({ id, assetId, format, stripMetadata, ...request }: z.output<typeof exportInput>): AnimationPlan {
  return { id, assetId, sourceIds: [assetId], operation: 'anim.export', suffix: 'export', format,
    input: { kind: 'project', extension: format === 'apng' ? 'png' : format }, steps: [], stripMetadata, request };
}
