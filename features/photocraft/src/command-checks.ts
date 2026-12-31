import { checkSteps as checkCraftSteps, stepIssues as craftStepIssues } from '@sanaa/craft/hygiene';
import { z } from 'zod';
import { anyCommandInput, typedCommandInput, type AnyCommandStep } from '../contracts.js';

// Type and layer commands take free text or labels, inline bytes, font families, colors and a fill rule here.
const nonPathKeys = new Set([
  'contents', 'string', 'name', 'label', 'title', 'caption', 'comment', 'description',
  'data', 'family', 'font_family', 'color', 'colors', 'tintcolor', 'highlightcolor', 'shadowcolor', 'foreground', 'background', 'fillrule',
]);
// These commands take a path name from the current document, such as "/Subject", in the path parameter.
const documentPathCommands = new Set(['edit.defineCustomShape', 'filter.render.flame', 'layer.vectorMask.add', 'shape.presets.new']);
const documentPathPrefixes = ['layer.newAdjustmentLayer.', 'layer.newFillLayer.'];
export const photoHygiene = {
  label: 'PhotoCraft', revertTool: 'photo.document.revert', nonPathKeys, isText: (key: string) => key.endsWith('Text'),
  documentPath: (key: string, command: string) => key === 'path'
    && (documentPathCommands.has(command) || documentPathPrefixes.some(prefix => command.startsWith(prefix))),
};

// The catalog has no effect flag. Unknown commands and mixed batches must still go through the edit path.
const queries = new Set(['type.fonts', 'layer.list', 'document.pixel']);
export const onlyQueries = (steps: readonly AnyCommandStep[]) => steps.every(step => queries.has(step.command));

const stepIssues = (steps: readonly AnyCommandStep[]) => craftStepIssues(steps, photoHygiene);
export const checkSteps = (steps: readonly AnyCommandStep[]) => checkCraftSteps(steps, photoHygiene);

/** Catalog steps carry the stateless checks before the engine launches. */
export const runCommandRequest = z.union([typedCommandInput, anyCommandInput.superRefine((input, context) => {
  for (const issue of stepIssues(input.steps)) context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
})]);
