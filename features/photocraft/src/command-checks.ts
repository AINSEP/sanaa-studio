import { Refusal } from '@sanaa/contracts';
import { maxStepBytes, type AnyCommandStep } from '../contracts.js';
import type { Catalog } from './catalog.js';
import { classifyCommand } from './command-policy.js';

const maxDepth = 8;
/**
 * Parameter names that would hand PhotoCraft a file, folder or link; Sanaa stages the only file a job may read. A word
 * suffix counts in camelCase (`mapPath`, `sourceFILE`) or after `_`, `-` or `.`, so `profile`, a built-in profile name
 * whose path form PhotoCraft's guard already refuses, stays usable.
 */
const pathKeys: readonly RegExp[] = [
  /^(path|file|files|folder|dir|directory|url|uri)$/i, /[A-Za-z0-9](Path|PATH|File|FILE|Folder|FOLDER|Url|URL|Uri|URI)$/, /[_.-](path|file|folder|url|uri)$/i,
];
/** Code point ranges that would let the approval card show other text than what runs: controls, zero-width and bidi marks. */
const hidden: readonly (readonly [number, number])[] = [
  [0x00, 0x08], [0x0b, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff],
];

/**
 * Check every step before anything is queued: the command must be in the running engine's catalog, allowed there and by
 * Sanaa's policy, and its parameters must be small, shallow, free of file-like keys and of hidden characters.
 * PhotoCraft validates each parameter's meaning itself and refuses unknown ones.
 */
export function checkSteps(steps: readonly AnyCommandStep[], catalog: Catalog) {
  steps.forEach((step, index) => {
    const where = 'Step ' + (index + 1) + ' (' + step.command + ')';
    const entry = catalog.byId.get(step.command);
    if (!entry) throw new Refusal('invalid_input', where + ' is not a PhotoCraft ' + catalog.version + ' command. Find IDs with photo.list_commands.');
    const verdict = classifyCommand(entry.id);
    if (!entry.allowed || !verdict.allowed) throw new Refusal('invalid_input', where + ' is blocked: ' + (entry.reason ?? blockedReason(verdict)));
    checkParams(step.params, where);
  });
}

function blockedReason(verdict: ReturnType<typeof classifyCommand>) {
  return verdict.allowed ? 'unreviewed' : verdict.reason;
}

function checkParams(params: Readonly<Record<string, unknown>>, where: string) {
  const text = JSON.stringify(params);
  if (new TextEncoder().encode(text).length > maxStepBytes) throw new Refusal('invalid_input', where + ' has more than 16 KB of parameters.');
  const problem = findProblem(params, 1);
  if (problem) throw new Refusal('invalid_input', where + ' ' + problem);
}

/** The first reason a parameter value is refused, searching depth-first; `undefined` when it is acceptable. */
function findProblem(value: unknown, depth: number): string | undefined {
  if (typeof value === 'string') return hiddenText(value) ? 'has hidden or control characters in a parameter.' : undefined;
  if (value === null || typeof value !== 'object') return undefined;
  if (depth > maxDepth) return 'nests parameters more than 8 levels deep.';
  const entries = Array.isArray(value) ? value.map(item => ['', item] as const) : Object.entries(value);
  for (const [key, item] of entries) {
    const problem = keyProblem(key) ?? findProblem(item, depth + 1);
    if (problem) return problem;
  }
  return undefined;
}

function keyProblem(key: string) {
  if (pathKeys.some(pattern => pattern.test(key))) return 'uses the parameter "' + key + '", which names a file, folder or link. Sanaa never passes paths to PhotoCraft.';
  if (hiddenText(key)) return 'has hidden or control characters in a parameter name.';
  return undefined;
}

/** Whether `text` holds a control character other than tab and line feed, or an invisible formatting mark. */
function hiddenText(text: string) {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (hidden.some(([low, high]) => code >= low && code <= high)) return true;
  }
  return false;
}
