import { Refusal } from '@sanaa/contracts';
import { anyCommandInput, maxStepBytes, maxStepsBytes, typedCommandInput, type AnyCommandStep } from '../contracts.js';
import type { Catalog } from './catalog.js';
import { classifyCommand } from './command-policy.js';
import { z } from 'zod';

/** One reason a step is refused; `path` is relative to `steps`. */
export type StepIssue = { path: (string | number)[]; message: string };

const maxDepth = 8;
/** Steps that can copy every selected layer; two of them at most can grow memory four times. */
const copying = /^(layer|channel)\.duplicate$/;
const maxCopies = 2;
/** Key words that hand PhotoCraft a file, folder or link. Sanaa stages the only file a job may read. */
const pathWords = new Set([
  'path', 'paths', 'file', 'files', 'filename', 'filenames', 'filepath', 'filepaths', 'folder', 'folders', 'dir', 'dirs',
  'directory', 'directories', 'url', 'urls', 'uri', 'uris', 'src', 'href',
]);
/**
 * PhotoCraft's built-in profile names, from its parameter docs for `edit.assignProfile`, `edit.convertToProfile`,
 * `image.mode.*` and `filter.lensCorrection`. Any other value could be a path to a profile file.
 */
const profiles = new Set([
  'working', 'srgb', 'display-p3', 'adobe-rgb-compat', 'prophoto-compat', 'linear-srgb', 'rec2020', 'gray-gamma-2.2', 'sgray',
  'dot-gain-20-compat', 'lab-d50', 'coated-cmyk', 'none', 'auto', 'generic',
]);
/** Numbers under a key with one of these words are sizes in pixels, at most Sanaa's largest side. */
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
/** Numbers under a key with one of these words are scales in percent or factors. */
const scaleWords = new Set(['scale', 'percent', 'zoom']);
const limits = { size: 8192, scale: 1000 } as const;
/** Characters that would let the approval card show other text than what runs, in parameter names. */
const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
/**
 * The same in values, apart from tab and line feed, plus invisible fillers and variation selectors. The `u` flag reads a
 * lone surrogate as its own code point, so `\p{Cs}` catches it; paired surrogates read as one astral character.
 */
const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}͏ᅟᅠ឴឵᠎ㅤﾠ︀-️\u{E0100}-\u{E01EF}]/u;

/**
 * The checks that need no engine: the policy, sizes, depth, key names and characters. They run in the tool's input
 * schema, so a bad call is refused before any approval card appears. The running engine's catalog is checked later.
 */
export function stepIssues(steps: readonly AnyCommandStep[]): StepIssue[] {
  const issues = steps.flatMap((step, index) => {
    const problem = stepProblem(step);
    return problem ? [{ path: [index, ...problem.path], message: where(step, index) + ' ' + problem.message }] : [];
  });
  if (bytes(steps) > maxStepsBytes) issues.push({ path: [], message: 'The steps have more than 32 KB of parameters together.' });
  if (steps.filter(step => copying.test(step.command)).length > maxCopies) {
    issues.push({ path: [], message: 'At most ' + maxCopies + ' steps may duplicate layers or channels.' });
  }
  return issues;
}

/** `photo.run_command`'s input: catalog steps carry the stateless checks as a refinement. */
export const runCommandRequest = z.union([typedCommandInput, anyCommandInput.superRefine((input, context) => {
  for (const issue of stepIssues(input.steps)) context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
})]);

/**
 * Check every step against the running engine's catalog before anything is queued: the command must be in that
 * version's catalog and allowed there. The stateless checks run again, so this is safe on its own.
 */
export function checkSteps(steps: readonly AnyCommandStep[], catalog: Catalog) {
  steps.forEach((step, index) => {
    const entry = catalog.byId.get(step.command);
    const text = where(step, index);
    if (!entry) throw new Refusal('invalid_input', text + ' is not a PhotoCraft ' + catalog.version + ' command. Find IDs with photo.list_commands.');
    if (!entry.allowed) throw new Refusal('invalid_input', text + ' is blocked: ' + (entry.reason ?? 'unreviewed'));
  });
  const [issue] = stepIssues(steps);
  if (issue) throw new Refusal('invalid_input', issue.message);
}

function where(step: AnyCommandStep, index: number) { return 'Step ' + (index + 1) + ' (' + step.command + ')'; }
function bytes(value: unknown) { return new TextEncoder().encode(JSON.stringify(value)).length; }

function stepProblem(step: AnyCommandStep): StepIssue | undefined {
  if (hiddenInKeys.test(step.command)) return { path: ['command'], message: 'has hidden or control characters in its ID.' };
  const verdict = classifyCommand(step.command);
  if (!verdict.allowed) return { path: ['command'], message: blocked(verdict.reason) };
  if (bytes(step.params) > maxStepBytes) return { path: ['params'], message: 'has more than 16 KB of parameters.' };
  return findProblem(step.params, { depth: 1, path: ['params'], key: '' });
}

function blocked(reason: string) {
  return reason === 'unreviewed'
    ? 'is not a command Sanaa has reviewed. Find allowed IDs with photo.list_commands.'
    : 'is blocked: ' + reason;
}

type Place = { depth: number; path: (string | number)[]; key: string };

/** The first reason a parameter value is refused, searching depth-first; `undefined` when it is acceptable. */
function findProblem(value: unknown, place: Place): StepIssue | undefined {
  if (value === null || typeof value !== 'object') return leafProblem(value, place);
  if (place.depth > maxDepth) return { path: place.path, message: 'nests parameters more than 8 levels deep.' };
  for (const [key, item] of children(value)) {
    // An array's items keep the key they sit under, so `"size": [w, h]` is still a size.
    const next = { depth: place.depth + 1, path: [...place.path, key], key: typeof key === 'string' ? key : place.key };
    const problem = (typeof key === 'string' ? keyProblem(key, next) : undefined) ?? findProblem(item, next);
    if (problem) return problem;
  }
  return undefined;
}

function children(value: object): [string | number, unknown][] {
  return Array.isArray(value) ? value.map((item: unknown, index) => [index, item]) : Object.entries(value);
}

function leafProblem(value: unknown, place: Place) {
  if (typeof value === 'string') return valueProblem(value, place);
  return typeof value === 'number' ? numberProblem(value, place) : undefined;
}

function keyProblem(key: string, place: Place): StepIssue | undefined {
  if (hiddenInKeys.test(key)) return { path: place.path, message: 'has hidden or control characters in a parameter name.' };
  if (words(key).some(word => pathWords.has(word))) {
    return { path: place.path, message: 'uses the parameter "' + key + '", which names a file, folder or link. Sanaa never passes paths to PhotoCraft.' };
  }
  return undefined;
}

function valueProblem(value: string, place: Place): StepIssue | undefined {
  if (hiddenInValues.test(value)) return { path: place.path, message: 'has hidden or control characters in a parameter.' };
  if (place.key.toLowerCase() === 'profile' && !profiles.has(value)) {
    return { path: place.path, message: 'uses a profile that is not one of PhotoCraft\'s built-in profiles: ' + [...profiles].join(', ') + '.' };
  }
  return undefined;
}

function numberProblem(value: number, place: Place): StepIssue | undefined {
  const keyWords = words(place.key);
  const limit = keyWords.some(word => sizeWords.has(word)) ? limits.size : keyWords.some(word => scaleWords.has(word)) ? limits.scale : undefined;
  if (limit === undefined || Math.abs(value) <= limit) return undefined;
  return { path: place.path, message: 'sets "' + place.key + '" to ' + value + '; Sanaa allows at most ' + limit + ' there.' };
}

/** A key's lowercase words, split at camelCase humps and at `_`, `.`, `-` and spaces: `mapPath` → map, path. */
export function words(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.-]+/).filter(Boolean).map(word => word.toLowerCase());
}
