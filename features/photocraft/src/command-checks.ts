import { Refusal } from '@sanaa/contracts';
import { anyCommandInput, maxStepBytes, maxStepsBytes, typedCommandInput, type AnyCommandStep } from '../contracts.js';
import { z } from 'zod';

/** One reason a step is refused; `path` is relative to `steps`. */
export type StepIssue = { path: (string | number)[]; message: string };

const maxDepth = 8;
/** Numbers under a key with one of these words are sizes in pixels. */
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
/** Numbers under a key with one of these words are scales in percent or factors. */
const scaleWords = new Set(['scale', 'percent', 'zoom']);
/**
 * The size ceiling. It does not make a command unavailable: it stops one parameter from asking for a multi-GB buffer in
 * a few milliseconds, faster than the memory watchdog can stop the engine.
 */
export const limits = { size: 16_384, scale: 2000 } as const;
/** Characters that would let the approval card show other text than what runs, in parameter names. */
const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
/**
 * The same in values, apart from tab and line feed, plus invisible fillers and variation selectors. The `u` flag reads a
 * lone surrogate as its own code point, so `\p{Cs}` catches it; paired surrogates read as one astral character.
 */
export const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\u034F\u115F\u1160\u17B4\u17B5\u180E\u3164\uFFA0\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u;
/** An absolute path at the start of a value: `/…`, `~`, `~/…`, `~user/…`, `\\server\…` or a drive such as `C:\…` or `C:/…`. */
const absolute = /^\s*(?:\/|\\\\|[A-Za-z]:[\\/]|~[^\s/\\]*(?:[/\\]|$))/;
/**
 * Keys whose values are plainly free text, such as a type layer's words or a layer's name. Hygiene skips them, so text
 * like "see https://…" or "../" can be typed; hidden characters are still refused. Any key ending in `Text` counts too.
 */
const freeTextKeys = new Set(['text', 'contents', 'string', 'name', 'label', 'title', 'caption', 'comment', 'description']);
/** `..` as a whole path segment anywhere in a value. */
const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
/** A link anywhere in a value: any `scheme://`, or a scheme that needs no slashes, followed by more than a space. */
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;

/**
 * The checks that need no engine: sizes, depth, characters, and light hygiene that keeps paths and links out of
 * parameter values other than free text. The OS sandbox is the real boundary; hygiene is a second layer. They run in the tool's input schema, so a bad call is refused before any approval card appears.
 * Every command ID is allowed; the engine refuses IDs it does not know, and the OS sandbox around it confines the rest.
 */
export function stepIssues(steps: readonly AnyCommandStep[]): StepIssue[] {
  const issues = steps.flatMap((step, index) => {
    const problem = stepProblem(step);
    return problem ? [{ path: [index, ...problem.path], message: where(step, index) + ' ' + problem.message }] : [];
  });
  if (bytes(steps) > maxStepsBytes) issues.push({ path: [], message: 'The steps have more than 32 KB of parameters together.' });
  return issues;
}

/** `photo.run_command`'s input: catalog steps carry the stateless checks as a refinement. */
export const runCommandRequest = z.union([typedCommandInput, anyCommandInput.superRefine((input, context) => {
  for (const issue of stepIssues(input.steps)) context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
})]);

/** Run the stateless checks again before anything is queued, so this is safe on its own. */
export function checkSteps(steps: readonly AnyCommandStep[]) {
  const [issue] = stepIssues(steps);
  if (issue) throw new Refusal('invalid_input', issue.message);
}

function where(step: AnyCommandStep, index: number) { return 'Step ' + (index + 1) + ' (' + step.command + ')'; }
function bytes(value: unknown) { return new TextEncoder().encode(JSON.stringify(value)).length; }

function stepProblem(step: AnyCommandStep): StepIssue | undefined {
  if (hiddenInKeys.test(step.command)) return { path: ['command'], message: 'has hidden or control characters in its ID.' };
  if (bytes(step.params) > maxStepBytes) return { path: ['params'], message: 'has more than 16 KB of parameters.' };
  return findProblem(step.params, { depth: 1, path: ['params'], key: '', command: step.command });
}

type Place = { depth: number; path: (string | number)[]; key: string; command: string };

/** The first reason a parameter value is refused, searching depth-first; `undefined` when it is acceptable. */
function findProblem(value: unknown, place: Place): StepIssue | undefined {
  if (value === null || typeof value !== 'object') return leafProblem(value, place);
  if (place.depth > maxDepth) return { path: place.path, message: 'nests parameters more than 8 levels deep.' };
  for (const [key, item] of children(value)) {
    // An array's items keep the key they sit under, so `"size": [w, h]` is still a size.
    const next = { depth: place.depth + 1, path: [...place.path, key], key: typeof key === 'string' ? key : place.key, command: place.command };
    const problem = (typeof key === 'string' && hiddenInKeys.test(key)
      ? { path: next.path, message: 'has hidden or control characters in a parameter name.' }
      : undefined) ?? findProblem(item, next);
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

function valueProblem(value: string, place: Place): StepIssue | undefined {
  const problem = (message: string) => ({ path: place.path, message });
  if (hiddenInValues.test(value)) return problem('has hidden or control characters in a parameter.');
  if (nonPath(place)) return undefined;
  if (absolute.test(value)) return problem('passes an absolute path in "' + place.key + '". Sanaa stages the only file a job reads.');
  if (parent.test(value)) return problem('passes a ".." path segment in "' + place.key + '".');
  if (link.test(value)) return problem('passes a link in "' + place.key + '". PhotoCraft jobs have no network.');
  return undefined;
}

/**
 * Documented non-filesystem parameters: inline bytes (`data`), font family names, colours, and the free-text keys.
 * Every other string is a possible path, because the catalog shows files under keys that also take names:
 * `edit.profileInfo`'s `profile` may be an .icc file, `actions.replace`'s `path` an .atn, contour load an .shc,
 * quick PNG export and measurement-log export a destination file.
 */
const nonPathKeys = new Set([
  'data', 'family', 'font_family', 'color', 'colors', 'tintcolor', 'highlightcolor', 'shadowcolor', 'foreground', 'background', 'fillrule',
]);
/** Commands whose `path` parameter names a path inside the document, where a saved path name may start with `/`. */
const documentPathCommands = new Set(['edit.defineCustomShape', 'filter.render.flame', 'layer.vectorMask.add', 'shape.presets.new']);
const documentPathPrefixes = ['layer.newAdjustmentLayer.', 'layer.newFillLayer.'];

function nonPath(place: Place) {
  if (freeText(place.key) || nonPathKeys.has(place.key.toLowerCase())) return true;
  if (place.key.toLowerCase() !== 'path') return false;
  return documentPathCommands.has(place.command) || documentPathPrefixes.some(prefix => place.command.startsWith(prefix));
}

/** Whether `key` holds free text: a key in `freeTextKeys`, or one ending in `Text` such as `altText`. */
export function freeText(key: string) {
  return freeTextKeys.has(key.toLowerCase()) || key.endsWith('Text');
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
