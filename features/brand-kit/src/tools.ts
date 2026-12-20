import { studioLimits } from '@sanaa/contracts';
import { brandFields, defineTool, exampleId as sample, id, label, pagination } from '@sanaa/contracts';
import { z } from 'zod';
import type { createBrands } from './service.js';

const revision = z.number().int().nonnegative();
const version = z.strictObject({ id, revision });
export function brandTools(service: ReturnType<typeof createBrands>) {
  return [
    defineTool({ id: 'brand.list', usageNotes: "Use the returned next as after. activeId identifies the current workspace brand.", risk: 'read', description: 'List brand kits and identify the workspace’s active brand.', input: z.strictObject(pagination), example: {}, run: service.list }),
    defineTool({ id: 'brand.get', usageNotes: "Resolve named brands with brand.list or omit id to read the active brand.", risk: 'read', keywords: ['active brand', 'voice', 'tone', 'logo', 'palette', 'typography'],
      description: 'Read the active brand kit by omitting the ID, or get one brand by ID. Includes its logos, named colors, font IDs and voice guidance.',
      input: z.strictObject({ id: id.optional() }), example: {}, run: service.get }),
    defineTool({ id: 'brand.create', usageNotes: "Choose a new brand ID. Resolve logo IDs from Library images and font IDs from fonts.list.", risk: 'write', description: 'Create a brand kit. Link logos by library image ID and fonts by font library ID.',
      input: brandFields.extend({ id }), example: { id: sample, name: 'Field Notes', logos: [], palette: [], fonts: [], voice: 'Warm and precise.' }, run: service.create }),
    defineTool({ id: 'brand.update', usageNotes: "Use the current revision from brand.get. Send at least one change and resolve any new logo or font IDs first.", risk: 'write', description: 'Update the supplied brand fields. Lists replace their previous contents. Read the current brand revision first.',
      input: version.extend({ changes: brandFields.partial().refine(input => Object.keys(input).length > 0) }),
      example: { id: sample, revision: 0, changes: { voice: 'Warm, precise and plainspoken.' } }, run: service.update }),
    defineTool({ id: 'brand.delete', usageNotes: "Use the target brand ID and its current revision from brand.get.", risk: 'irreversible', approval: 'always', description: 'Delete this brand after owner review. Logos and fonts stay in their libraries.',
      input: version, example: { id: sample, revision: 1 }, run: service.remove }),
    defineTool({ id: 'brand.set_active', usageNotes: "Use a brand ID from brand.list or null to clear the active brand.", risk: 'write', description: 'Set the active brand for this workspace, or send null to clear it.',
      input: z.strictObject({ id: id.nullable() }), example: { id: sample }, run: service.setActive }),
    defineTool({ id: 'brand.apply_to_canvas', usageNotes: "Read the current Canvas revision and target layer IDs. Use the active brand or a real brand ID. Use a color name and font ID from that kit if overriding defaults.", risk: 'write', description: 'Apply a brand color and font to selected canvas layers as one undoable edit. Defaults to the active brand, current selection, first color and first font. Send null to leave color or font unchanged. Images and groups are not styled.',
      input: z.strictObject({ brandId: id.optional(), documentId: id, artboardId: id, revision, layerIds: z.array(id).min(1).max(studioLimits.canvasLayers).optional(),
        colorName: label.nullable().optional(), fontId: id.nullable().optional() }), example: { documentId: sample, artboardId: sample, revision: 0 }, run: service.apply }),
  ];
}
