import { id, type Tool } from '@sanaa/contracts';
import { fieldProblem, stepIssues } from '@sanaa/craft/hygiene';
import { z } from 'zod';

const resolutions = z.literal([128, 256, 512, 1024, 2048, 4096, 8192]);
const rasterFormat = z.enum(['png', 'jpeg', 'webp']);
export type TextureFormat = 'tcraft' | z.output<typeof rasterFormat>;
const stripMetadata = z.boolean().optional();
const target = { id, assetId: id, stripMetadata };

export const textureHygiene = {
  label: 'TextureCraft', strictStrings: true, caseSensitiveText: true, additionalSizeKeys: new Set(['resolution']),
};
const plainName = z.string().min(1).max(128).superRefine((value, context) => {
  const message = fieldProblem(value);
  if (message) context.addIssue({ code: 'custom', message });
});

export const inspectInput = z.strictObject({ assetId: id });

/** A fresh job and the project.new parameters Sanaa exposes for a built-in mesh. */
export const generateInput = z.strictObject({
  id, stripMetadata,
  mesh: z.enum(['material_ball', 'sphere', 'cube', 'rounded_cube', 'cylinder', 'torus', 'plane', 'crate', 'udim_plane']).optional(),
  resolution: resolutions.optional(),
  name: plainName.optional(),
  uvTiles: z.boolean().optional(),
  template: plainName.optional(),
});

/** The adapter supplies the staging directory. Sanaa exposes raster options from file.exportTextures. */
export const exportInput = z.strictObject({
  ...target,
  ts: z.union([z.number().int().nonnegative(), z.literal('all')]).optional(),
  preset: plainName.optional(),
  format: rasterFormat,
  size: resolutions.optional(),
});

export const maxSteps = 8;
export const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The engine validates command IDs and parameter meaning. The contract checks all steps before launch. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
  format: rasterFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, textureHygiene)) {
    context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
  }
});
export type AnyCommandInput = z.output<typeof anyCommandInput>;

export const textureToolContracts = {
  'texture.inspect': { risk: 'read', input: inspectInput, command: 'project.inspect' },
  'texture.generate': { risk: 'write', input: generateInput, command: 'project.new' },
  'texture.export': { risk: 'write', input: exportInput, command: 'file.exportTextures' },
  'texture.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<string, Pick<Tool, 'risk' | 'input'> & { command?: string }>;

/** `preview`: a rendered picture of the mesh, which only the editor page's tools ask for. */
export type TextureEdit = { exportParams?: Record<string, unknown>; preview?: boolean };
