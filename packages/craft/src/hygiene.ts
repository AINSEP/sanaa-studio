import { studioLimits } from '@sanaa/contracts';
import { Refusal } from '@sanaa/contracts';
import type { CraftStep } from './ports.js';

export const maxStepBytes = studioLimits.craftStepParameterBytes;
export const maxStepsBytes = studioLimits.craftParameterBytes;
export type HygienePolicy = { label?: string; strictStrings?: boolean; caseSensitiveText?: boolean; additionalSizeKeys?: ReadonlySet<string>; nonPathKeys?: ReadonlySet<string>; isText?(key: string): boolean; documentPath?(key: string, command: string): boolean;
  /** The tool that takes an AI edit back. Set it where steps run on a copy, which has no history for them to move through. */
  revertTool?: string };

/** Commands that move through an editor's history, or go back to the saved file, under the IDs the engines give them. */
export const historyCommands: ReadonlySet<string> = new Set([
  'edit.undo', 'edit.redo', 'edit.history.go', 'edit.history.delete', 'file.revert',
  'history.undo', 'history.redo', 'history.stepBackward', 'history.stepForward', 'history.selectState', 'history.deleteState',
]);

/** Why a history command cannot run on a copy, and what does its job instead. */
export const historyReason = (revertTool: string) => 'Each edit runs on a fresh copy with no history, so steps cannot undo or redo. Call '
  + revertTool + ' to take back the last AI edit to the open document, and call it again to go further back. To redo, send those steps again.';

/** One reason a step is refused; `path` is relative to `steps`. */
export type StepIssue = { path: (string | number)[]; message: string };

const maxDepth = 80;
/** Numbers under a key with one of these words are sizes in pixels. */
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
/** Numbers under a key with one of these words are scales in percent or factors. */
const scaleWords = new Set(['scale', 'percent', 'zoom']);
/**
 * Far past what an engine can hold, so a slip such as a size in the millions is named before anything runs. Below it the
 * memory watch is the guard: PhotoCraft needed 3 GB for 16384 px square, grew to 12 GB over 45 s for 32768, and failed
 * at once for 65536.
 */
export const limits = { size: 163_840, scale: 20_000 } as const;
/** Characters that would let the approval card show other text than what runs, in parameter names. */
const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
/**
 * The same in values, apart from tab and line feed, plus invisible fillers and variation selectors. The `u` flag reads a
 * lone surrogate as its own code point, so `\p{Cs}` catches it; paired surrogates read as one astral character.
 */
export const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\u115f\u1160\u180e\u3164\uffa0]|\u034f|\u17b4|\u17b5|[\ufe00-\ufe0f]|[\u{E0100}-\u{E01EF}]/u;
/** An absolute path at the start of a value: `/…`, `~`, `~/…`, `~user/…`, `\\server\…` or a drive such as `C:\…` or `C:/…`. */
const absolute = /^\s*(?:[/\\]|[A-Za-z]:(?:\S|$)|~[^\s/\\]*(?:[/\\]|$))/;
/** `..` as a whole path segment anywhere in a value. */
const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
/** A link anywhere in a value: any `scheme://`, or a scheme that needs no slashes, followed by more than a space. */
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;

/**
 * The checks that need no engine: sizes, depth, characters, and light hygiene that keeps paths and links out of
 * parameter values other than free text. The OS sandbox is the real boundary; hygiene is a second layer. They run in the tool's input schema, so a bad call is refused before any approval card appears.
 * Every command ID is allowed; the engine refuses IDs it does not know, and the OS sandbox around it confines the rest.
 */
export function stepIssues(steps: readonly CraftStep[], policy: HygienePolicy = {}): StepIssue[] {
  const issues = steps.flatMap((step, index) => {
    const problem = stepProblem(step, policy);
    return problem ? [{ path: [index, ...problem.path], message: where(step, index) + ' ' + problem.message }] : [];
  });
  if (issues.length === 0 && bytes(steps) > maxStepsBytes) issues.push({ path: [], message: 'The steps have more than ' + maxStepsBytes / 1024 + ' KB of parameters together.' });
  return issues;
}

/** The same check for callers preparing a plan outside tool input validation. */
export function checkSteps(steps: readonly CraftStep[], policy?: HygienePolicy) {
  const [issue] = stepIssues(steps, policy);
  if (issue) throw new Refusal('invalid_input', issue.message);
}

function hiddenKey(value: string) {
  return hiddenInKeys.test(value) || /\p{Default_Ignorable_Code_Point}/u.test(value);
}

export function fieldProblem(value: string): string | undefined {
  if (hiddenKey(value)) return 'Contains hidden or control characters.';
  if (pathLike(value)) return 'Contains a path or URL.';
}

function pathLike(value: string) {
  return absolute.test(value) || parent.test(value) || link.test(value);
}

export function parameterIssues(params: Record<string, unknown>, policy?: HygienePolicy): StepIssue[] {
  return stepIssues([{ command: 'parameters', params }], policy).map(issue => ({ ...issue, path: issue.path.slice(2) }));
}

function where(step: CraftStep, index: number) { return 'Step ' + (index + 1) + ' (' + step.command + ')'; }
function bytes(value: unknown) { return new TextEncoder().encode(JSON.stringify(value)).length; }

function stepProblem(step: CraftStep, policy: HygienePolicy): StepIssue | undefined {
  if (hiddenKey(step.command)) return { path: ['command'], message: 'has hidden or control characters in its ID.' };
  if (pathLike(step.command)) return { path: ['command'], message: 'passes a path or URL in its ID.' };
  if (policy.revertTool && historyCommands.has(step.command)) return { path: ['command'], message: 'cannot run here. ' + historyReason(policy.revertTool) };
  const issue = findProblem(step.params, { depth: 1, path: ['params'], key: '', command: step.command }, policy);
  if (issue) return issue;
  return bytes(step.params) > maxStepBytes ? { path: ['params'], message: 'has more than ' + maxStepBytes / 1024 + ' KB of parameters.' } : undefined;
}

type Place = { depth: number; path: (string | number)[]; key: string; command: string };

/** The first reason a parameter value is refused, searching depth-first; `undefined` when it is acceptable. */
function findProblem(value: unknown, place: Place, policy: HygienePolicy): StepIssue | undefined {
  if (value === null || typeof value !== 'object') return leafProblem(value, place, policy);
  if (place.depth > maxDepth) return { path: place.path, message: 'nests parameters more than ' + maxDepth + ' levels deep.' };
  const entries = children(value);
  if (!entries) return invalidJson(place);
  for (const [key, item] of entries) {
    const problem = childProblem({ key, item, place }, policy);
    if (problem) return problem;
  }
  return undefined;
}

function childProblem({ key, item, place }: { key: string | number; item: unknown; place: Place }, policy: HygienePolicy) {
  const path = [...place.path, key];
  if (typeof key === 'string' && hiddenKey(key)) return { path, message: 'has hidden or control characters in a parameter name.' };
  // Array items keep the key they sit under, so `"size": [w, h]` is still a size.
  return findProblem(item, { ...place, path, key: typeof key === 'string' ? key : place.key, depth: place.depth + 1 }, policy);
}

function children(value: object): Iterable<[string | number, unknown]> | undefined {
  if (Array.isArray(value)) return value.entries();
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return Object.entries(value);
}

function leafProblem(value: unknown, place: Place, policy: HygienePolicy) {
  if (typeof value === 'string') return valueProblem(value, place, policy);
  if (typeof value === 'number' && Number.isFinite(value)) return numberProblem(value, place, policy);
  if (value !== null && typeof value !== 'boolean') return invalidJson(place);
}

function invalidJson(place: Place) { return { path: place.path, message: 'has a parameter that is not a JSON value.' }; }

function valueProblem(value: string, place: Place, policy: HygienePolicy): StepIssue | undefined {
  const problem = (message: string) => ({ path: place.path, message });
  if (hiddenInValues.test(value) || (policy.strictStrings && /\p{Default_Ignorable_Code_Point}/u.test(value))) return problem('has hidden or control characters in a parameter.');
  if (nonPath(place, policy)) return undefined;
  const reason = pathProblem(value, place.key, policy);
  return reason ? problem(reason) : undefined;
}

function pathProblem(value: string, key: string, policy: HygienePolicy): string | undefined {
  if (policy.strictStrings && /[\t\n]/u.test(value)) return 'has control characters in a parameter.';
  if (absolute.test(value)) return 'passes an absolute path in "' + key + '". Use a staged relative path.';
  if (parent.test(value)) return 'passes a ".." path segment in "' + key + '".';
  if (link.test(value)) return 'passes a link in "' + key + '". ' + (policy.label ?? 'Craft') + ' jobs have no network.';
}

function nonPath({ key, command }: Place, policy: HygienePolicy) {
  const name = key.toLowerCase();
  const textKey = policy.caseSensitiveText ? key : name;
  return textKey === 'text' || policy.nonPathKeys?.has(textKey) || policy.isText?.(key) || policy.documentPath?.(name, command);
}

function numberProblem(value: number, place: Place, policy: HygienePolicy): StepIssue | undefined {
  const keyWords = words(place.key);
  const limit = keyWords.some(word => sizeWords.has(word) || policy.additionalSizeKeys?.has(word)) ? limits.size : keyWords.some(word => scaleWords.has(word)) ? limits.scale : undefined;
  if (limit === undefined || Math.abs(value) <= limit) return undefined;
  return { path: place.path, message: 'sets "' + place.key + '" to ' + value + '; Sanaa allows at most ' + limit + ' there.' };
}

/** A key's lowercase words, split at camelCase humps and at `_`, `.`, `-` and spaces: `mapPath` → map, path. */
export function words(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.-]+/).filter(Boolean).map(word => word.toLowerCase());
}
